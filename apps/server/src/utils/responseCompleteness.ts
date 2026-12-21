import type { SearchResponse } from '@cargpt/shared';
import { parsePriceMax } from './priceBudget.js';

export interface CompletenessResult {
  /** Percentage (0-100) of expected fields that are present and valid. */
  score: number;
  /** Human-readable list of missing/invalid fields. */
  problems: string[];
}

const nonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

/**
 * Deterministic completeness score for a search response (issue #106).
 * Counts the expected top-level fields (analysis, at least one car) and the
 * expected fields of every suggested car (make, model, year, type, parseable
 * price, strengths, weaknesses, reason). The score is the percentage of checks
 * that passed; missing/invalid fields are listed in `problems`.
 */
export function evaluateCompleteness(
  response: Pick<SearchResponse, 'analysis' | 'cars'>
): CompletenessResult {
  const problems: string[] = [];
  let checks = 0;
  let passed = 0;

  const check = (ok: boolean, problem: string) => {
    checks++;
    if (ok) {
      passed++;
    } else {
      problems.push(problem);
    }
  };

  check(nonEmptyString(response.analysis), 'Analysis is missing or empty');
  const cars = Array.isArray(response.cars) ? response.cars : [];
  check(cars.length > 0, 'No cars were suggested');

  cars.forEach((car, index) => {
    const label = `${car.make ?? 'Unknown'} ${car.model ?? 'Unknown'}`.trim();
    const prefix = `Car #${index + 1} (${label})`;
    check(nonEmptyString(car.make), `${prefix}: missing make`);
    check(nonEmptyString(car.model), `${prefix}: missing model`);
    check(car.year !== undefined && car.year !== null && String(car.year).trim() !== '', `${prefix}: missing year`);
    check(nonEmptyString(car.type), `${prefix}: missing type`);
    check(
      nonEmptyString(car.price) && parsePriceMax(car.price) != null,
      `${prefix}: missing or unparseable price`
    );
    check(Array.isArray(car.strengths) && car.strengths.length > 0, `${prefix}: missing strengths`);
    check(Array.isArray(car.weaknesses) && car.weaknesses.length > 0, `${prefix}: missing weaknesses`);
    check(nonEmptyString(car.reason), `${prefix}: missing reason`);
  });

  return {
    score: Math.round((passed / checks) * 100),
    problems
  };
}
