import { SearchResponse } from '../services/ai/types.js';

/**
 * Pure helpers for the model A/B harness (`scripts/ab-models.ts`).
 * They turn raw pipeline runs into comparable metrics and a Markdown report,
 * so the comparison logic can be unit-tested without Ollama.
 */

export interface AbJudgeVerdict {
  verdict: string;
  vote: number;
}

export interface AbRunResult {
  model: string;
  queryId: string;
  language: string;
  requirements: string;
  latencyMs: number;
  result: SearchResponse | null;
  error?: string;
  judge: AbJudgeVerdict | null;
}

export interface AbRunSummary {
  model: string;
  queryId: string;
  latencyMs: number;
  carCount: number;
  cars: string[];
  analysisPresent: boolean;
  structureComplete: boolean;
  missingFields: string[];
  budgetOk: boolean;
  budgetUnknown: number;
  judgeVote: number | null;
  judgeVerdict: string | null;
  error: string | null;
}

const REQUIRED_STRING_FIELDS = ['make', 'model', 'price', 'reason'] as const;

/**
 * Summarizes one A/B run: structural completeness, budget flags, judge verdict
 * and latency. The pipeline already excludes over-budget cars, so a car flagged
 * `unknown` (no parseable price) or a missing field marks the run as degraded.
 */
export function summarizeRun(run: AbRunResult): AbRunSummary {
  const result = run.result;
  const cars = result?.cars ?? [];
  const analysisPresent = typeof result?.analysis === 'string' && result.analysis.trim().length > 0;
  const missingFields: string[] = [];

  cars.forEach((car, index) => {
    for (const field of REQUIRED_STRING_FIELDS) {
      const value = car[field];
      if (typeof value !== 'string' || value.trim().length === 0) {
        missingFields.push(`cars[${index}].${field}`);
      }
    }
    if (car.year === undefined || car.year === null || String(car.year).trim().length === 0) {
      missingFields.push(`cars[${index}].year`);
    }
    if (!Array.isArray(car.strengths)) missingFields.push(`cars[${index}].strengths`);
    if (!Array.isArray(car.weaknesses)) missingFields.push(`cars[${index}].weaknesses`);
  });

  const budgetUnknown = cars.filter((car) => car.budgetCheck === 'unknown').length;
  const budgetOk = cars.length > 0 && cars.every((car) => car.budgetCheck === 'within');
  const structureComplete = analysisPresent && cars.length > 0 && missingFields.length === 0;

  return {
    model: run.model,
    queryId: run.queryId,
    latencyMs: Math.round(run.latencyMs),
    carCount: cars.length,
    cars: cars.map((car) => `${car.make} ${car.model} ${car.year ?? ''}`.trim()),
    analysisPresent,
    structureComplete,
    missingFields,
    budgetOk,
    budgetUnknown,
    judgeVote: run.judge?.vote ?? null,
    judgeVerdict: run.judge?.verdict ?? null,
    error: run.error ?? null
  };
}

function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength).trimEnd()}…`;
}

/** Escapes a value for a Markdown table cell (backslashes first, then pipes). */
function escapeTableCell(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
}

/**
 * Renders the Markdown comparison report: one summary table row per run, then
 * a detail block per run with cars, analysis excerpt and any missing fields.
 */
export function renderAbReport(runs: AbRunResult[], options: { generatedAt?: string } = {}): string {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const summaries = runs.map(summarizeRun);
  const lines: string[] = [];

  lines.push('# Model A/B comparison');
  lines.push('');
  lines.push(`Generated at: ${generatedAt}`);
  lines.push('');
  lines.push('| Model | Query | Latency | Cars | Budget | Structure | Judge | Verdict |');
  lines.push('| :--- | :--- | ---: | ---: | :--- | :--- | :--- | :--- |');
  for (const s of summaries) {
    const latency = `${(s.latencyMs / 1000).toFixed(1)} s`;
    const budget = s.error ? 'n/a' : s.budgetOk ? 'within' : `degraded (${s.budgetUnknown} unknown)`;
    const structure = s.structureComplete ? 'ok' : `missing: ${s.missingFields.join(', ') || 'analysis/cars'}`;
    const judge = s.judgeVote == null ? 'n/a' : `${s.judgeVote}/100`;
    const verdictCell = escapeTableCell(s.error ? `ERROR: ${s.error}` : (s.judgeVerdict ?? 'n/a'));
    lines.push(`| ${escapeTableCell(s.model)} | ${escapeTableCell(s.queryId)} | ${latency} | ${s.carCount} | ${budget} | ${escapeTableCell(structure)} | ${judge} | ${verdictCell} |`);
  }
  lines.push('');

  for (const run of runs) {
    const summary = summarizeRun(run);
    lines.push(`## ${run.model} — ${run.queryId}`);
    lines.push('');
    lines.push(`- Language: ${run.language}`);
    lines.push(`- Requirements: ${run.requirements}`);
    lines.push(`- Latency: ${(summary.latencyMs / 1000).toFixed(1)} s`);
    if (summary.error) {
      lines.push(`- Error: ${summary.error}`);
    } else {
      lines.push(`- Cars: ${summary.cars.length ? summary.cars.join('; ') : 'none'}`);
      if (!summary.budgetOk) {
        lines.push(`- Budget: ${summary.budgetUnknown} car(s) without a parseable price`);
      }
      if (!summary.structureComplete) {
        lines.push(`- Missing fields: ${summary.missingFields.join(', ') || 'analysis or cars'}`);
      }
      if (summary.judgeVote != null) {
        lines.push(`- Judge: ${summary.judgeVote}/100 — ${summary.judgeVerdict}`);
      }
    }
    const analysis = run.result?.analysis;
    if (typeof analysis === 'string' && analysis.trim()) {
      lines.push('');
      lines.push('> ' + truncate(analysis.trim().replace(/\s+/g, ' '), 400).replace(/\n/g, ' '));
    }
    lines.push('');
  }

  return lines.join('\n');
}
