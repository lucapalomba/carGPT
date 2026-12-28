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

/**
 * Catalog A/B harness types (`scripts/ab-catalog.ts`): the same pipeline run
 * with the catalog switched off (baseline), injected in the prompt, or exposed
 * as a tool the suggestion model can call.
 */

export type CatalogAccuracyFlag = 'plausible' | 'mismatch' | 'unknown';
export type CatalogMatchFlag = 'match' | 'mismatch' | 'unknown';

/** Result of checking one suggested car against the catalog database. */
export interface CatalogVerificationRecord {
  make: string;
  model: string;
  found: boolean;
  id?: string;
  matchRule?: string;
  priceMedian?: number | null;
  currency?: string;
  yearMedian?: number | null;
  /** Accuracy metrics (see utils/catalogMetrics.ts). */
  suggestedPriceEur?: number | null;
  priceAccuracy?: CatalogAccuracyFlag;
  priceRatio?: number | null;
  bodyMatch?: CatalogMatchFlag;
  fuelMatch?: CatalogMatchFlag;
  yearPlausible?: boolean | null;
  /** Catalog evidence: model has new-car listings from 2025+ (current lineup). */
  catalogLatestNewYear?: number | null;
  currentModel?: boolean | null;
}

export interface CatalogAbRunResult extends AbRunResult {
  /** Catalog arm: off (baseline), prompt (pre-retrieval injection) or tool (search_catalog). */
  arm: string;
  /** Number of catalog searches triggered during the run. */
  searchCalls: number;
  /** Per-car verification + accuracy against the catalog. */
  verified: CatalogVerificationRecord[];
}

export interface CatalogAbSummary {
  arm: string;
  queryId: string;
  latencyMs: number;
  carCount: number;
  verifiedCount: number;
  notFound: string[];
  /** Cars whose suggested price is plausible vs the catalog median (known total). */
  pricePlausible: number;
  priceKnown: number;
  /** Human-readable constraint issues (wrong fuel/body, implausible year, price far off). */
  constraintViolations: string[];
  /** Cars that are a current (2025+) model per catalog evidence or suggested year. */
  currentModels: number;
  judgeVote: number | null;
  judgeVerdict: string | null;
  searchCalls: number;
  error: string | null;
}

function carIssues(record: CatalogVerificationRecord): string[] {
  const issues: string[] = [];
  if (record.priceAccuracy === 'mismatch') issues.push(`price ${record.priceRatio}x`);
  if (record.fuelMatch === 'mismatch') issues.push('fuel');
  if (record.bodyMatch === 'mismatch') issues.push('body');
  if (record.yearPlausible === false) issues.push('year');
  return issues;
}

function recencyIssue(record: CatalogVerificationRecord): string[] {
  return record.currentModel === false ? ['old'] : [];
}

/** Summarises one catalog-arm run: structure/judge from `summarizeRun` plus grounding and accuracy. */
export function summarizeCatalogRun(run: CatalogAbRunResult): CatalogAbSummary {
  const base = summarizeRun(run);
  const verifiedCount = run.verified.filter((v) => v.found).length;
  const priceKnown = run.verified.filter((v) => v.priceAccuracy && v.priceAccuracy !== 'unknown').length;
  const pricePlausible = run.verified.filter((v) => v.priceAccuracy === 'plausible').length;
  const currentModels = run.verified.filter((v) => v.currentModel === true).length;
  const constraintViolations = run.verified
    .map((v) => {
      const issues = carIssues(v);
      return issues.length > 0 ? `${v.make} ${v.model}: ${issues.join('/')}` : null;
    })
    .filter((v): v is string => v !== null);
  return {
    arm: run.arm,
    queryId: run.queryId,
    latencyMs: base.latencyMs,
    carCount: base.carCount,
    verifiedCount,
    notFound: run.verified.filter((v) => !v.found).map((v) => `${v.make} ${v.model}`),
    pricePlausible,
    priceKnown,
    constraintViolations,
    currentModels,
    judgeVote: base.judgeVote,
    judgeVerdict: base.judgeVerdict,
    searchCalls: run.searchCalls,
    error: base.error
  };
}

interface ArmAggregate {
  arm: string;
  runs: number;
  errors: number;
  cars: number;
  verified: number;
  pricePlausible: number;
  priceKnown: number;
  violations: number;
  currentModels: number;
  avgJudge: number | null;
  avgLatencyMs: number;
  avgSearchCalls: number;
}

function aggregateByArm(runs: CatalogAbRunResult[]): ArmAggregate[] {
  const byArm = new Map<string, CatalogAbRunResult[]>();
  for (const run of runs) {
    if (!byArm.has(run.arm)) byArm.set(run.arm, []);
    byArm.get(run.arm)!.push(run);
  }
  const aggregates: ArmAggregate[] = [];
  for (const [arm, armRuns] of byArm) {
    const summaries = armRuns.map(summarizeCatalogRun);
    const votes = summaries.map((s) => s.judgeVote).filter((v): v is number => v != null);
    aggregates.push({
      arm,
      runs: armRuns.length,
      errors: summaries.filter((s) => s.error !== null).length,
      cars: summaries.reduce((sum, s) => sum + s.carCount, 0),
      verified: summaries.reduce((sum, s) => sum + s.verifiedCount, 0),
      pricePlausible: summaries.reduce((sum, s) => sum + s.pricePlausible, 0),
      priceKnown: summaries.reduce((sum, s) => sum + s.priceKnown, 0),
      violations: summaries.reduce((sum, s) => sum + s.constraintViolations.length, 0),
      currentModels: summaries.reduce((sum, s) => sum + s.currentModels, 0),
      avgJudge: votes.length ? Math.round(votes.reduce((a, b) => a + b, 0) / votes.length) : null,
      avgLatencyMs: Math.round(summaries.reduce((sum, s) => sum + s.latencyMs, 0) / armRuns.length),
      avgSearchCalls: Number((summaries.reduce((sum, s) => sum + s.searchCalls, 0) / armRuns.length).toFixed(2))
    });
  }
  return aggregates;
}

/**
 * Renders the catalog-arm comparison: per-arm aggregates (judge score,
 * percentage of suggested cars found in the catalog, price plausibility,
 * constraint violations, latency, searches) and a per-run table. `off` is the
 * baseline to beat.
 */
export function renderCatalogAbReport(
  runs: CatalogAbRunResult[],
  options: { generatedAt?: string; model?: string } = {}
): string {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const lines: string[] = [];
  lines.push('# Catalog A/B comparison (off vs prompt vs tool)');
  lines.push('');
  lines.push(`Generated at: ${generatedAt}`);
  if (options.model) lines.push(`Model: ${options.model}`);
  lines.push('');
  lines.push('| Arm | Runs | Errors | Cars | In catalog | Price plausible | Current models | Constraint issues | Avg judge | Avg latency | Avg catalog searches |');
  lines.push('| :--- | ---: | ---: | ---: | :--- | :--- | :--- | ---: | ---: | ---: | ---: |');
  for (const agg of aggregateByArm(runs)) {
    const inCatalog = agg.cars > 0 ? `${Math.round((agg.verified / agg.cars) * 100)}% (${agg.verified}/${agg.cars})` : 'n/a';
    const price = agg.priceKnown > 0 ? `${Math.round((agg.pricePlausible / agg.priceKnown) * 100)}% (${agg.pricePlausible}/${agg.priceKnown})` : 'n/a';
    const current = agg.cars > 0 ? `${Math.round((agg.currentModels / agg.cars) * 100)}% (${agg.currentModels}/${agg.cars})` : 'n/a';
    const judge = agg.avgJudge == null ? 'n/a' : `${agg.avgJudge}/100`;
    lines.push(
      `| ${escapeTableCell(agg.arm)} | ${agg.runs} | ${agg.errors} | ${agg.cars} | ${inCatalog} | ${price} | ${current} | ${agg.violations} | ${judge} | ${(
        agg.avgLatencyMs / 1000
      ).toFixed(1)} s | ${agg.avgSearchCalls} |`
    );
  }
  lines.push('');
  lines.push('| Arm | Query | Judge | Cars (catalog ✓/✗ + issues) | Latency | Searches |');
  lines.push('| :--- | :--- | :--- | :--- | ---: | ---: |');
  for (const run of runs) {
    const s = summarizeCatalogRun(run);
    const judge = s.judgeVote == null ? 'n/a' : `${s.judgeVote}/100`;
    const carList = run.verified
      .map((v) => {
        const issues = [...carIssues(v), ...recencyIssue(v)];
        return `${v.found ? '✓' : '✗'} ${v.make} ${v.model}${issues.length > 0 ? ` (${issues.join(', ')})` : ''}`;
      })
      .join('; ') || (s.error ? `ERROR: ${s.error}` : 'none');
    lines.push(
      `| ${escapeTableCell(s.arm)} | ${escapeTableCell(s.queryId)} | ${judge} | ${escapeTableCell(carList)} | ${(
        s.latencyMs / 1000
      ).toFixed(1)} s | ${s.searchCalls} |`
    );
  }
  lines.push('');
  for (const run of runs) {
    const s = summarizeCatalogRun(run);
    lines.push(`## ${run.arm} — ${run.queryId}`);
    lines.push('');
    lines.push(`- Requirements: ${run.requirements}`);
    if (s.error) lines.push(`- Error: ${s.error}`);
    const analysis = run.result?.analysis;
    if (typeof analysis === 'string' && analysis.trim()) {
      lines.push('');
      lines.push('> ' + truncate(analysis.trim().replace(/\s+/g, ' '), 400));
    }
    lines.push('');
  }
  return lines.join('\n');
}
