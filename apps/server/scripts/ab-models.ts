import 'reflect-metadata';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { config } from '../src/config/index.js';
import { container, registerDependencies } from '../src/container/index.js';
import { IAIService, IJudgeService, IOllamaService, SERVICE_IDENTIFIERS } from '../src/container/interfaces.js';
import { SearchResponse } from '../src/services/ai/types.js';
import { AbRunResult, renderAbReport } from '../src/utils/abEvaluation.js';

/**
 * Local A/B harness for the generative model used by the pipeline.
 *
 * Runs the real `AIService.findCarsWithImages` pipeline once per model × query,
 * switching `config.ollama.model` between models (all generative steps read it
 * at call time), scores every result with the decision-model judge and writes a
 * Markdown report plus the raw JSON responses.
 *
 * Cloud models (`:cloud` suffix, routed by a signed-in local Ollama server) are
 * accepted without a local download and are useful for a quick qualitative
 * pre-check — Ollama Cloud does not officially support structured outputs, so
 * use them to pick families, then download the local variants for A/B timings.
 *
 * Usage (from apps/server):
 *   npm run ab:models -- --models ministral-3:3b,qwen3.5:4b \
 *     --query family-budget-it --judge-model tev1:0.8b
 *   npm run ab:models -- --models glm-5.3-flash:cloud,mistral-large-4:cloud \
 *     --query family-budget-it --judge-model tev1:0.8b
 */

interface AbQuery {
  id: string;
  language: string;
  requirements: string;
}

function parseArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      i++;
    } else {
      args[key] = 'true';
    }
  }
  return args;
}

async function getInstalledModels(): Promise<string[]> {
  const baseUrl = config.ollama.cloudEnabled ? config.ollama.cloudUrl : config.ollama.url;
  const headers: Record<string, string> = {};
  if (config.ollama.cloudEnabled && config.ollama.cloudApiKey) {
    headers.Authorization = `Bearer ${config.ollama.cloudApiKey}`;
  }
  const response = await fetch(`${baseUrl}/api/tags`, { headers });
  if (!response.ok) throw new Error(`Ollama /api/tags returned ${response.status}`);
  const data = (await response.json()) as { models?: Array<{ name?: string; model?: string }> };
  return (data.models ?? []).map((m) => m.name ?? m.model ?? '').filter(Boolean);
}

/** Cloud models (e.g. `glm-5.3-flash:cloud`) run on ollama.com and are never in `/api/tags`. */
function isCloudModelName(model: string): boolean {
  return model.endsWith(':cloud') || model.endsWith('-cloud');
}

function findMissingModels(requested: string[], installed: string[]): string[] {
  return requested.filter((model) => {
    if (isCloudModelName(model)) return false;
    if (installed.includes(model)) return false;
    if (!model.includes(':') && installed.includes(`${model}:latest`)) return false;
    return true;
  });
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const models = (args.models ?? 'ministral-3:3b')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const queriesPath = args['queries-file'] ?? path.join(import.meta.dirname, 'ab-queries.json');
  const allQueries = JSON.parse(readFileSync(queriesPath, 'utf8')) as AbQuery[];
  const selectedIds = args.query ? args.query.split(',').map((s) => s.trim()) : null;
  const queries = selectedIds ? allQueries.filter((q) => selectedIds.includes(q.id)) : allQueries;
  if (queries.length === 0) throw new Error(`No queries selected from ${queriesPath}`);

  const judgeModel = args['judge-model'] ?? config.ollama.decisionModels.judge;
  const generatedAt = new Date().toISOString();
  const outDir = path.resolve(
    args.out ?? path.join(import.meta.dirname, '../../../docs/ab-models', generatedAt.replace(/[:.]/g, '-'))
  );

  const installed = await getInstalledModels();
  const missing = findMissingModels([...models, judgeModel], installed);
  if (missing.length > 0) {
    console.error(`Missing Ollama models: ${missing.join(', ')}`);
    for (const model of missing) console.error(`  ollama pull ${model}`);
    process.exitCode = 1;
    return;
  }

  // The judge verdict in the report uses the requested decision model.
  config.ollama.decisionModels.judge = judgeModel;

  registerDependencies();
  const aiService = container.get<IAIService>(SERVICE_IDENTIFIERS.AI_SERVICE);
  const judgeService = container.get<IJudgeService>(SERVICE_IDENTIFIERS.JUDGE_SERVICE);
  const ollamaService = container.get<IOllamaService>(SERVICE_IDENTIFIERS.OLLAMA_SERVICE);

  console.info(
    `A/B harness: models=[${models.join(', ')}] queries=[${queries.map((q) => q.id).join(', ')}] judge=${judgeModel}`
  );

  const runs: AbRunResult[] = [];
  try {
    for (const model of models) {
      for (const query of queries) {
        // All generative steps resolve their model through config.ollama.model.
        config.ollama.model = model;
        console.info(`- running ${model} on ${query.id} ...`);

        const started = performance.now();
        let result: SearchResponse | null = null;
        let error: string | undefined;
        try {
          result = await aiService.findCarsWithImages(
            query.requirements,
            query.language,
            `ab-${model}-${query.id}`
          );
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
        }
        const latencyMs = performance.now() - started;

        let judge: AbRunResult['judge'] = null;
        if (result) {
          try {
            const verdict = await judgeService.evaluateResponse(query.requirements, result, query.language);
            judge = verdict ? { verdict: verdict.verdict, vote: verdict.vote } : null;
          } catch (err) {
            console.warn(
              `  judge failed for ${model}/${query.id}: ${err instanceof Error ? err.message : String(err)}`
            );
          }
        }

        runs.push({
          model,
          queryId: query.id,
          language: query.language,
          requirements: query.requirements,
          latencyMs,
          result,
          error,
          judge
        });
        console.info(
          `  done ${model}/${query.id}: ${
            error
              ? `ERROR ${error}`
              : `${result?.cars?.length ?? 0} cars, ${(latencyMs / 1000).toFixed(1)} s, judge ${
                  judge ? `${judge.vote}/100` : 'n/a'
                }`
          }`
        );
      }
    }
  } finally {
    ollamaService.closeConnections();
  }

  const report = renderAbReport(runs, { generatedAt });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    path.join(outDir, 'results.json'),
    JSON.stringify({ generatedAt, models, queries, runs }, null, 2)
  );
  writeFileSync(path.join(outDir, 'report.md'), report);
  console.info(`\n${report}`);
  console.info(`Saved: ${path.join(outDir, 'results.json')}`);
  console.info(`Saved: ${path.join(outDir, 'report.md')}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
