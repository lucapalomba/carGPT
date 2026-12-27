import type { Car } from '../services/ai/types.js';
import { constraintsFromText } from './catalogFilters.js';
import { parsePriceMax } from './priceBudget.js';

/**
 * Accuracy metrics for the catalog A/B harness: how close a suggested car is to
 * the catalog evidence (price band, requested fuel/body type, plausible year).
 * Pure and deterministic so they can be unit tested and re-used by future
 * post-validation code.
 */

/** Indicative EUR conversion used for suggestions quoted in a foreign currency. */
const CURRENCY_PATTERNS: Array<[RegExp, number]> = [
  [/£|\bgbp\b/i, 1.17],
  [/\$|\busd\b/i, 0.92],
  [/\bchf\b/i, 1.06],
  [/¥|\bjpy\b/i, 0.0062],
  [/€|\beur\b/i, 1],
];

export type AccuracyFlag = 'plausible' | 'mismatch' | 'unknown';

/** A model counts as current when it has new-car listings from this year onward. */
export const RECENCY_YEAR = 2025;
export type MatchFlag = 'match' | 'mismatch' | 'unknown';

/**
 * Parses a free-form price ("€ 15.000", "13,495 GBP", "$12,990") into EUR.
 * Currency symbols win; a bare number is treated as EUR.
 */
export function parsePriceToEur(priceText: string | null | undefined): number | null {
  if (typeof priceText !== 'string' || !priceText.trim()) return null;
  const amount = parsePriceMax(priceText);
  if (amount == null) return null;
  let rate = 1;
  for (const [pattern, value] of CURRENCY_PATTERNS) {
    if (pattern.test(priceText)) {
      rate = value;
      break;
    }
  }
  return Math.round(amount * rate);
}

/** A suggested price is plausible when it is within ~35-55% of the market median. */
export function classifyPriceMatch(
  suggestedEur: number | null | undefined,
  catalogEur: number | null | undefined
): { accuracy: AccuracyFlag; ratio: number | null } {
  if (!suggestedEur || !catalogEur || catalogEur <= 0) return { accuracy: 'unknown', ratio: null };
  const ratio = Number((suggestedEur / catalogEur).toFixed(2));
  return { accuracy: ratio >= 0.65 && ratio <= 1.55 ? 'plausible' : 'mismatch', ratio };
}

const BODY_ALIASES: Record<string, string[]> = {
  suv: ['suv', 'crossover', '4x4', 'off-road', 'offroad', 'fuoristrada'],
  wagon: ['wagon', 'station wagon', 'estate', 'kombi', 'combi'],
  sedan: ['sedan', 'saloon', 'limousine', 'berlina'],
  hatchback: ['hatchback', 'hatch', 'city car', 'compact', 'compatta', 'utilitaria'],
  'city car': ['city car', 'citycar', 'microcar', 'utilitaria'],
  mpv: ['mpv', 'minivan', 'monospace', 'monovolume'],
  van: ['van', 'furgone', 'minibus'],
  pickup: ['pickup', 'pick-up', 'pick up'],
  coupe: ['coupe', 'coupé'],
  convertible: ['convertible', 'cabrio', 'cabriolet', 'roadster', 'spider', 'spyder'],
};

/**
 * Checks a requested body type against the elaborated car type and the catalog
 * body types. Returns 'unknown' when the request asked for no body type.
 */
export function computeBodyMatch(
  carType: string | undefined,
  requestedBody: string[],
  catalogBody: string[]
): MatchFlag {
  if (requestedBody.length === 0) return 'unknown';
  const haystack = `${carType ?? ''} ${catalogBody.join(' ')}`.toLowerCase();
  const hit = requestedBody.some((requested) => {
    const tokens = BODY_ALIASES[requested.toLowerCase()] ?? [requested.toLowerCase()];
    return tokens.some((token) => haystack.includes(token));
  });
  return hit ? 'match' : 'mismatch';
}

const FUEL_ALIASES: Record<string, string[]> = {
  Electric: ['electric', 'elettric', 'ev', 'battery', 'elektro'],
  Hybrid: ['hybrid', 'ibrid', 'mild hybrid'],
  'Plug-in Hybrid': ['plug-in', 'plug in', 'phev'],
  Petrol: ['petrol', 'benzina', 'gasoline', 'benzin'],
  Diesel: ['diesel'],
};

/**
 * Checks a requested fuel against the car text (configuration, precise model,
 * vehicle properties) and the catalog fuel mix/specs. 'unknown' when the
 * request asked for no fuel.
 */
export function computeFuelMatch(
  car: Partial<Car>,
  requestedFuel: string[],
  catalogFuel: string[]
): MatchFlag {
  if (requestedFuel.length === 0) return 'unknown';
  const properties = JSON.stringify(car.vehicle_properties ?? {});
  const haystack = `${car.configuration ?? ''} ${car.precise_model ?? ''} ${car.model ?? ''} ${properties} ${catalogFuel.join(' ')}`.toLowerCase();
  const hit = requestedFuel.some((requested) => {
    const tokens = FUEL_ALIASES[requested] ?? [requested.toLowerCase()];
    return tokens.some((token) => haystack.includes(token));
  });
  return hit ? 'match' : 'mismatch';
}

/**
 * Year plausibility: a 4-digit year not in the future and not before the
 * model's production start (1 year of tolerance for pre-launch registrations).
 */
export function computeYearPlausible(year: unknown, productionStart: number | null | undefined): boolean | null {
  const parsed = Number(String(year ?? '').trim().slice(0, 4));
  if (!Number.isFinite(parsed) || parsed < 1950) return null;
  if (parsed > 2027) return false;
  if (typeof productionStart === 'number' && productionStart > 1900 && parsed < productionStart - 1) return false;
  return true;
}

export interface CarAccuracy {
  suggestedPriceEur: number | null;
  priceRatio: number | null;
  priceAccuracy: AccuracyFlag;
  bodyMatch: MatchFlag;
  fuelMatch: MatchFlag;
  yearPlausible: boolean | null;
  /** True when the catalog evidences the model as a current (2025+) lineup; null when unverifiable. */
  currentModel: boolean | null;
}

/**
 * Computes every accuracy flag for one suggested car given the catalog evidence
 * (verification result body/fuel/price) and the original user request text.
 */
export function computeCarAccuracy(
  car: Partial<Car>,
  catalog: {
    found?: boolean;
    bodyTypes?: string[];
    fuelTypes?: string[];
    priceEurEstimated?: number | null;
    productionStart?: number | null;
    latestNewYear?: number | null;
  },
  requestText: string
): CarAccuracy {
  const requested = constraintsFromText(requestText);
  const suggestedPriceEur = parsePriceToEur(car.price);
  const { accuracy, ratio } = classifyPriceMatch(suggestedPriceEur, catalog.priceEurEstimated ?? null);
  const suggestedYear = Number(String(car.year ?? '').trim().slice(0, 4));
  // With catalog evidence, recency comes from the market's new-car listings;
  // without it (unknown model) fall back to the year suggested by the model.
  let currentModel: boolean | null;
  if (catalog.found) {
    currentModel = (catalog.latestNewYear ?? 0) >= RECENCY_YEAR;
  } else if (Number.isFinite(suggestedYear) && suggestedYear >= 1950) {
    currentModel = suggestedYear >= RECENCY_YEAR;
  } else {
    currentModel = null;
  }
  return {
    suggestedPriceEur,
    priceRatio: ratio,
    priceAccuracy: accuracy,
    bodyMatch: computeBodyMatch(car.type, requested.bodyTypes, catalog.bodyTypes ?? []),
    fuelMatch: computeFuelMatch(car, requested.fuelTypes, catalog.fuelTypes ?? []),
    yearPlausible: computeYearPlausible(car.year, catalog.productionStart ?? null),
    currentModel
  };
}
