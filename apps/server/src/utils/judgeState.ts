import type { SearchResponse } from '../services/ai/types.js';

/**
 * Builds the state sent to the judge decision model (System One API).
 *
 * The local decision model (d3:2b) has a ~4K token context: a full search
 * response with 3 cars, discursive `vehicle_properties` and long
 * analysis/reasons overflows it and the judge fails with
 * "Context size has been exceeded". This helper deterministically compacts
 * the state (truncated strings, capped property/list counts, progressive
 * fallback on a total character budget) while keeping the fields the judge
 * rubric needs: make, model, year, type, price, strengths, weaknesses, reason,
 * analysis and the budget flags.
 */

export interface JudgeStateLimits {
  /** Hard cap on the serialized response size (characters, ~4 chars/token). */
  maxChars: number;
  analysisChars: number;
  reasonChars: number;
  strengthChars: number;
  propertyLabelChars: number;
  propertyValueChars: number;
  maxProperties: number;
  maxListItems: number;
}

export const DEFAULT_JUDGE_STATE_LIMITS: JudgeStateLimits = {
  maxChars: 7000,
  analysisChars: 600,
  reasonChars: 180,
  strengthChars: 80,
  propertyLabelChars: 60,
  propertyValueChars: 100,
  maxProperties: 8,
  maxListItems: 3
};

export interface JudgeStateBudget {
  /** Maximum budget parsed from the intent, or null when absent. */
  budgetMax: number | null;
  /** Cars without a parseable price (only sent when budgetMax is set). */
  carsWithoutPrice: number;
}

export interface JudgeState {
  user_requirements: string;
  language: string;
  response: {
    analysis: string;
    cars: Array<Record<string, unknown>>;
    userBudgetMax?: number;
    carsWithoutParseablePrice?: number;
  };
}

function truncate(value: unknown, max: number): string {
  const text = typeof value === 'string' ? value : String(value ?? '');
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function compactProperties(props: unknown, limits: JudgeStateLimits): Record<string, { translatedLabel: string; value: string }> | undefined {
  if (!props || typeof props !== 'object' || Array.isArray(props)) return undefined;
  const entries = Object.entries(props as Record<string, unknown>)
    .filter(([, v]) => v && typeof v === 'object')
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, limits.maxProperties);
  if (entries.length === 0) return undefined;
  const out: Record<string, { translatedLabel: string; value: string }> = {};
  for (const [key, raw] of entries) {
    const value = raw as { translatedLabel?: unknown; value?: unknown };
    out[key] = {
      translatedLabel: truncate(value.translatedLabel ?? key, limits.propertyLabelChars),
      value: truncate(value.value ?? '', limits.propertyValueChars)
    };
  }
  return out;
}

function compactList(list: unknown, maxItems: number, maxChars: number): string[] | undefined {
  if (!Array.isArray(list)) return undefined;
  return list.slice(0, maxItems).map((item) => truncate(item, maxChars));
}

function compactCar(car: Record<string, unknown>, limits: JudgeStateLimits, variant: 'full' | 'trimmed' | 'minimal'): Record<string, unknown> {
  const { images: _images, ...rest } = car;
  const out: Record<string, unknown> = { ...rest };
  if (variant === 'minimal') {
    delete out.configuration;
    delete out.precise_model;
    delete out.vehicle_properties;
    delete out.constraints_satisfaction;
    out.strengths = compactList(rest.strengths, 1, 60);
    out.weaknesses = compactList(rest.weaknesses, 1, 60);
    out.reason = truncate(rest.reason, 100);
    return out;
  }
  out.reason = truncate(rest.reason, variant === 'trimmed' ? 100 : limits.reasonChars);
  out.strengths = compactList(rest.strengths, variant === 'trimmed' ? 2 : limits.maxListItems, limits.strengthChars);
  out.weaknesses = compactList(rest.weaknesses, variant === 'trimmed' ? 2 : limits.maxListItems, limits.strengthChars);
  if (rest.vehicle_properties !== undefined) {
    const props = compactProperties(rest.vehicle_properties, limits);
    if (props) out.vehicle_properties = props;
    else delete out.vehicle_properties;
  }
  if (rest.constraints_satisfaction && typeof rest.constraints_satisfaction === 'object') {
    const entries = Object.entries(rest.constraints_satisfaction as Record<string, unknown>)
      .slice(0, variant === 'trimmed' ? 4 : 10)
      .map(([k, v]) => [k, truncate(v, 60)]);
    out.constraints_satisfaction = Object.fromEntries(entries);
  }
  return out;
}

/**
 * Compacts a search response into the judge state, guaranteeing the serialized
 * `response` block stays within `limits.maxChars` characters.
 */
export function buildJudgeState(
  requirements: string,
  language: string,
  fullResponse: SearchResponse,
  budget: JudgeStateBudget,
  limits: JudgeStateLimits = DEFAULT_JUDGE_STATE_LIMITS
): JudgeState {
  const baseFields: Record<string, unknown> = budget.budgetMax != null
    ? { userBudgetMax: budget.budgetMax, carsWithoutParseablePrice: budget.carsWithoutPrice }
    : {};
  const rawCars = (fullResponse.cars ?? []) as unknown as Array<Record<string, unknown>>;

  const build = (variant: 'full' | 'trimmed' | 'minimal', analysisChars: number) => ({
    analysis: truncate(fullResponse.analysis, analysisChars),
    cars: rawCars.map((car) => compactCar(car, limits, variant)),
    ...baseFields
  });

  let response = build('full', limits.analysisChars);
  if (JSON.stringify(response).length > limits.maxChars) {
    response = build('trimmed', Math.min(400, limits.analysisChars));
  }
  if (JSON.stringify(response).length > limits.maxChars) {
    response = build('minimal', 250);
  }
  if (JSON.stringify(response).length > limits.maxChars) {
    // Extreme fallback: keep only the fields the rubric cannot work without.
    response = {
      analysis: truncate(fullResponse.analysis, 180),
      cars: rawCars.map((car) => ({
        make: car.make,
        model: car.model,
        year: car.year,
        type: car.type,
        price: car.price,
        reason: truncate(car.reason, 80)
      })),
      ...baseFields
    };
  }

  return { user_requirements: requirements, language, response };
}
