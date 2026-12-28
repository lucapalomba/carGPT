import 'reflect-metadata';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { config } from '../src/config/index.js';
import type { CatalogMode } from '../src/config/index.js';
import { container, registerDependencies } from '../src/container/index.js';
import {
  IAIService,
  ICatalogService,
  IJudgeService,
  IOllamaService,
  SERVICE_IDENTIFIERS
} from '../src/container/interfaces.js';
import { SearchResponse } from '../src/services/ai/types.js';
import {
  CatalogAbRunResult,
  CatalogVerificationRecord,
  renderCatalogAbReport
} from '../src/utils/abEvaluation.js';
import { computeCarAccuracy } from '../src/utils/catalogMetrics.js';
import { constraintsFromText } from '../src/utils/catalogFilters.js';

/**
 * Catalog A/B harness: runs the real `AIService.findCarsWithImages` pipeline
 * once per catalog arm × query and measures whether the catalog actually helps.
 *
 * Arms (config.catalog.mode):
 *   off    — baseline, the model answers from its own knowledge (current production)
 *   prompt — candidates retrieved from catalog.sqlite are injected in the prompt
 *   tool   — the model may call the `search_catalog` tool before answering
 *
 * For every run it records latency, how many catalog searches happened, and
 * whether each suggested car exists in the catalog database (grounding rate),
 * plus the decision-model judge vote. Raw JSON + Markdown report are written
 * under docs/ab-catalog/<timestamp>/.
 *
 * Usage (from apps/server):
 *   npm run ab:catalog -- --arms off,prompt,tool --queries family-budget-it
 *   npm run ab:catalog -- --arms tool --model gpt-oss:120b-cloud --judge-model d3:2b
 */

interface AbQuery {
  id: string;
  language: string;
  requirements: string;
}

const ARMS: CatalogMode[] = ['off', 'prompt', 'tool'];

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

function verifyCars(
  catalogService: ICatalogService,
  result: SearchResponse | null,
  requestText: string
): CatalogVerificationRecord[] {
  const cars = result?.cars ?? [];
  return cars.map((car) => {
    const make = String(car.make ?? '');
    const model = String(car.model ?? '');
    // New-car requests must be priced against the new-listing median, not used.
    const condition = constraintsFromText(requestText).condition === 'new' ? 'new' : 'used';
    const check = catalogService.verifyCar(make, model, { condition });
    const detail = check.found && check.id ? catalogService.getModel(check.id) : null;
    const fuelTypes = [...(check.fuelTop ?? []), ...(detail?.specs?.fuelTypes ?? [])];
    const accuracy = computeCarAccuracy(
      car,
      {
        found: check.found,
        bodyTypes: check.bodyTypes?.length ? check.bodyTypes : detail?.bodyTypes,
        fuelTypes,
        priceEurEstimated: check.priceEurEstimated ?? null,
        productionStart: detail?.production?.start ?? null,
        latestNewYear: check.latestNewYear ?? null
      },
      requestText
    );
    return {
      make,
      model,
      found: check.found,
      ...(check.id ? { id: check.id } : {}),
      ...(check.matchRule ? { matchRule: check.matchRule } : {}),
      priceMedian: check.priceMedian ?? null,
      ...(check.currency ? { currency: check.currency } : {}),
      yearMedian: check.yearMedian ?? null,
      catalogLatestNewYear: check.latestNewYear ?? null,
      ...accuracy
    };
  });
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const arms = (args.arms ?? ARMS.join(','))
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is CatalogMode => ARMS.includes(s as CatalogMode));
  if (arms.length === 0) throw new Error(`No valid arms. Use any of: ${ARMS.join(', ')}`);

  const queriesPath = args['queries-file'] ?? path.join(import.meta.dirname, 'ab-queries.json');
  const allQueries = JSON.parse(readFileSync(queriesPath, 'utf8')) as AbQuery[];
  const queryArg = args.queries ?? args.query;
  const selectedIds = queryArg ? queryArg.split(',').map((s) => s.trim()) : null;
  const queries = selectedIds ? allQueries.filter((q) => selectedIds.includes(q.id)) : allQueries;
  if (queries.length === 0) throw new Error(`No queries selected from ${queriesPath}`);

  const judgeModel = args['judge-model'] ?? config.ollama.decisionModels.judge;
  const generatedAt = new Date().toISOString();
  const outDir = path.resolve(
    args.out ?? path.join(import.meta.dirname, '../../../docs/ab-catalog', generatedAt.replace(/[:.]/g, '-'))
  );

  const installed = await getInstalledModels();
  const missing = findMissingModels([judgeModel], installed);
  if (missing.length > 0) {
    console.error(`Missing Ollama models: ${missing.join(', ')}`);
    for (const model of missing) console.error(`  ollama pull ${model}`);
    process.exitCode = 1;
    return;
  }

  if (args.model) {
    // Per-operation model settings default to OLLAMA_MODEL_* or a fixed cloud
    // model at import time, so overriding only config.ollama.model would leave
    // the steps on the old model: switch every generative step explicitly.
    config.ollama.model = args.model;
    config.ollama.models.intent = args.model;
    config.ollama.models.suggestion = args.model;
    config.ollama.models.elaboration = args.model;
    config.ollama.models.translation = args.model;
    config.ollama.models.vision = args.model;
  }
  config.ollama.decisionModels.judge = judgeModel;

  registerDependencies();
  const aiService = container.get<IAIService>(SERVICE_IDENTIFIERS.AI_SERVICE);
  const judgeService = container.get<IJudgeService>(SERVICE_IDENTIFIERS.JUDGE_SERVICE);
  const catalogService = container.get<ICatalogService>(SERVICE_IDENTIFIERS.CATALOG_SERVICE);
  const ollamaService = container.get<IOllamaService>(SERVICE_IDENTIFIERS.OLLAMA_SERVICE);

  const usesCatalog = arms.some((arm) => arm !== 'off');
  if (usesCatalog && !catalogService.isAvailable()) {
    console.error(`Catalog database not found at ${config.catalog.dbPath} — run "npm run catalog:all" from the repo root first.`);
    process.exitCode = 1;
    return;
  }

  console.info(
    `Catalog A/B: arms=[${arms.join(', ')}] queries=[${queries.map((q) => q.id).join(', ')}] model=${config.ollama.model} judge=${judgeModel}`
  );

  const runs: CatalogAbRunResult[] = [];
  try {
    for (const arm of arms) {
      config.catalog.mode = arm;
      for (const query of queries) {
        catalogService.resetMetrics();
        console.info(`- arm=${arm} on ${query.id} ...`);
        const started = performance.now();
        let result: SearchResponse | null = null;
        let error: string | undefined;
        try {
          result = await aiService.findCarsWithImages(query.requirements, query.language, `ab-${arm}-${query.id}`);
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
        }
        const latencyMs = performance.now() - started;
        const searchCalls = catalogService.searchCalls;
        const verified = verifyCars(catalogService, result, query.requirements);

        let judge: CatalogAbRunResult['judge'] = null;
        if (result) {
          try {
            const verdict = await judgeService.evaluateResponse(query.requirements, result, query.language);
            judge = verdict ? { verdict: verdict.verdict, vote: verdict.vote } : null;
          } catch (err) {
            console.warn(`  judge failed for ${arm}/${query.id}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }

        runs.push({
          model: config.ollama.model,
          arm,
          queryId: query.id,
          language: query.language,
          requirements: query.requirements,
          latencyMs,
          result,
          error,
          judge,
          searchCalls,
          verified
        });
        const found = verified.filter((v) => v.found).length;
        console.info(
          `  done ${arm}/${query.id}: ${
            error
              ? `ERROR ${error}`
              : `${result?.cars?.length ?? 0} cars (${found} in catalog), ${(latencyMs / 1000).toFixed(1)} s, ${
                  searchCalls
                } catalog searches, judge ${judge ? `${judge.vote}/100` : 'n/a'}`
          }`
        );
      }
    }
  } finally {
    ollamaService.closeConnections();
    catalogService.close();
  }

  const report = renderCatalogAbReport(runs, { generatedAt, model: config.ollama.model });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ generatedAt, arms, queries, runs }, null, 2));
  writeFileSync(path.join(outDir, 'report.md'), report);
  console.info(`\n${report}`);
  console.info(`Saved: ${path.join(outDir, 'results.json')}`);
  console.info(`Saved: ${path.join(outDir, 'report.md')}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
