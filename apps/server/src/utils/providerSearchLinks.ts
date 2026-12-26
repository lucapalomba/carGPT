/**
 * Deterministic "verify this car on the marketplace" deep links.
 *
 * CarGPT does not own a car database: prices and model availability come from
 * the LLM and go stale. Instead of asserting a price, the suggestion card links
 * the user to the live listing search of a marketplace, prefilled with the
 * car's make/model, the user's budget and the suggested registration years.
 *
 * Two constraints drive the design:
 *  - the price filter is always the USER's budget (never the model's own price
 *    estimate), so a wrong estimate cannot open an irrelevant/empty search;
 *  - URL grammars are marketplace-specific and change without notice, so they
 *    live here, in one pure module, covered by unit tests.
 *
 * Grammars verified against the live Italian sites (December 2026):
 *  - AutoScout24: `https://www.autoscout24.<tld>/lst/<make>/<model>?atype=C&cy=<C>&priceto=..&fregfrom=..&fregto=..`
 *    Make/model slugs live in the path; `make=`/`model=` query params are
 *    ignored. There is no slug per generation (`volkswagen/golf-2` → 404): a
 *    generation is isolated with the parent model plus `fregfrom`/`fregto`.
 *  - automobile.it: `https://www.automobile.it/<make>-<model>-<priceMax>?immatricolazione=<yearFrom>`
 *    Price ceiling is part of the path (`vw-golf-20000`); the make slug is
 *    site-specific (`vw`, `alfa_romeo` with an underscore). The long
 *    `-max_20000_euro` form that the site itself redirects to returns 404, so
 *    only the `-<price>` form is generated. Only the from-year filter is
 *    exposed (`immatricolazione`); no to-year parameter is generated.
 */

export type MarketplaceProviderId = 'autoscout24' | 'automobile-it';

export interface MarketplaceLink {
  provider: MarketplaceProviderId;
  label: string;
  url: string;
}

export interface CarSearchQuery {
  make: string;
  model: string;
  /** First registration year to filter from (the suggested car's earliest year). */
  yearFrom?: number;
  /** Last registration year to filter to (AutoScout24 only). */
  yearTo?: number;
  /** User's budget ceiling in EUR. Never the model's own price estimate. */
  priceMax?: number | null;
  /** ISO-3166-1 alpha-2 country code of the user (e.g. 'IT'). */
  country?: string;
}

/** AutoScout24 country sites: ISO code → host and `cy` query value. */
const AUTOSCOUT24_COUNTRIES: Record<string, { host: string; cy: string }> = {
  IT: { host: 'https://www.autoscout24.it', cy: 'I' },
  DE: { host: 'https://www.autoscout24.de', cy: 'D' },
  AT: { host: 'https://www.autoscout24.at', cy: 'A' },
  CH: { host: 'https://www.autoscout24.ch', cy: 'CH' },
  FR: { host: 'https://www.autoscout24.fr', cy: 'F' },
  ES: { host: 'https://www.autoscout24.es', cy: 'E' },
  NL: { host: 'https://www.autoscout24.nl', cy: 'NL' },
  BE: { host: 'https://www.autoscout24.be', cy: 'B' }
};

/** Make slugs that differ from the plain slug of the brand name. */
const AUTOSCOUT24_MAKE_OVERRIDES: Record<string, string> = {
  vw: 'volkswagen'
};

/** automobile.it make slugs that differ from the underscored brand name. */
const AUTOMOBILE_IT_MAKE_OVERRIDES: Record<string, string> = {
  volkswagen: 'vw',
  vw: 'vw'
};

/**
 * Model slugs that do not follow from the model name (keyed by `<make>|<model>`,
 * lower case). Filled only with values observed on the live sites.
 */
const AUTOSCOUT24_MODEL_OVERRIDES: Record<string, string> = {
  'bmw|3 series': '3er'
};

const MIN_PRICE_FILTER = 500;

/** Lower-case, accent-stripped, non-alphanumerics collapsed into single dashes. */
function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Normalises the country code; defaults to Italy (the home market). */
function normaliseCountry(country: string | undefined): string {
  return (country ?? 'IT').trim().toUpperCase();
}

/**
 * Removes a trailing generation/trim token from a model name so that the slug
 * points at the parent model page that actually exists: AutoScout24 has no
 * per-generation slug ("Golf II" → `golf`), and the generation is then pinned
 * with `fregfrom` / `fregto` instead.
 */
export function stripGenerationToken(model: string): string {
  // "Golf 2 serie" → "Golf": the Italian ordinal suffix is two tokens long.
  const cleaned = model.replace(/\s+[ivx\d]+\s+serie\s*$/i, '').trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) return tokens[0] ?? model.trim();
  const generation = /^(?:mk\.?\s*\d+|m\s*\d+|gen\w*|[ivx]{1,4}|\d{1,2})$/i;
  while (tokens.length > 1 && generation.test(tokens[tokens.length - 1])) {
    tokens.pop();
  }
  return tokens.join(' ');
}

/** AutoScout24 model slug: parent model name (generation tokens dropped). */
export function buildAutoscout24ModelSlug(make: string, model: string): string {
  const override = AUTOSCOUT24_MODEL_OVERRIDES[`${make.trim().toLowerCase()}|${model.trim().toLowerCase()}`];
  if (override) return override;
  return slugify(stripGenerationToken(model));
}

/** AutoScout24 make slug (plain slug of the brand, with observed overrides). */
export function buildAutoscout24MakeSlug(make: string): string {
  const key = slugify(make);
  return AUTOSCOUT24_MAKE_OVERRIDES[key] ?? key;
}

/** automobile.it make slug: words joined with `_` (e.g. `alfa_romeo`), `vw` for Volkswagen. */
export function buildAutomobileItMakeSlug(make: string): string {
  const key = slugify(make);
  const override = AUTOMOBILE_IT_MAKE_OVERRIDES[key];
  if (override) return override;
  return key.replace(/-/g, '_');
}

/** automobile.it model slug (plain slug, generation tokens dropped). */
export function buildAutomobileItModelSlug(make: string, model: string): string {
  return slugify(stripGenerationToken(model)) || slugify(model);
}

/** Returns the usable price ceiling (integer euros), or null when the budget is absent/too small. */
function normalisePriceMax(priceMax: number | null | undefined): number | null {
  if (typeof priceMax !== 'number' || !Number.isFinite(priceMax)) return null;
  const rounded = Math.round(priceMax);
  return rounded >= MIN_PRICE_FILTER ? rounded : null;
}

/** Keeps only plausible 4-digit years and returns the usable from/to pair. */
function normaliseYears(yearFrom: number | undefined, yearTo: number | undefined): [number | null, number | null] {
  const valid = (y: number | undefined): y is number => typeof y === 'number' && Number.isInteger(y) && y >= 1950 && y <= 2100;
  return [valid(yearFrom) ? yearFrom : null, valid(yearTo) ? yearTo : null];
}

/** Joins `[name, value]` pairs into a query string without depending on global URL APIs. */
function toQueryString(pairs: Array<[string, string]>): string {
  return pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}

/**
 * Builds an AutoScout24 listing search URL for one car.
 * Returns null when the country has no AutoScout24 site or make/model are empty.
 */
export function buildAutoscout24SearchUrl(query: CarSearchQuery): string | null {
  const country = AUTOSCOUT24_COUNTRIES[normaliseCountry(query.country)];
  if (!country) return null;
  const makeSlug = buildAutoscout24MakeSlug(query.make ?? '');
  const modelSlug = buildAutoscout24ModelSlug(query.make ?? '', query.model ?? '');
  if (!makeSlug || !modelSlug) return null;

  const params: Array<[string, string]> = [['atype', 'C'], ['cy', country.cy]];
  const priceMax = normalisePriceMax(query.priceMax);
  if (priceMax != null) params.push(['priceto', String(priceMax)]);
  const [yearFrom, yearTo] = normaliseYears(query.yearFrom, query.yearTo);
  if (yearFrom != null) params.push(['fregfrom', String(yearFrom)]);
  if (yearTo != null) params.push(['fregto', String(yearTo)]);
  params.push(['sort', 'price'], ['desc', '0']);

  return `${country.host}/lst/${makeSlug}/${modelSlug}?${toQueryString(params)}`;
}

/** AutoScout24 "browse everything within the budget" URL (no make/model). */
export function buildAutoscout24BrowseUrl(options: { country?: string; priceMax?: number | null }): string | null {
  const country = AUTOSCOUT24_COUNTRIES[normaliseCountry(options.country)];
  if (!country) return null;
  const params: Array<[string, string]> = [['atype', 'C'], ['cy', country.cy]];
  const priceMax = normalisePriceMax(options.priceMax);
  if (priceMax != null) params.push(['priceto', String(priceMax)]);
  params.push(['sort', 'price'], ['desc', '0']);
  return `${country.host}/lst?${toQueryString(params)}`;
}

/**
 * Builds an automobile.it listing search URL for one car (Italy only).
 * Returns null outside Italy or when make/model are empty.
 */
export function buildAutomobileItSearchUrl(query: CarSearchQuery): string | null {
  if (normaliseCountry(query.country) !== 'IT') return null;
  const makeSlug = buildAutomobileItMakeSlug(query.make ?? '');
  const modelSlug = buildAutomobileItModelSlug(query.make ?? '', query.model ?? '');
  if (!makeSlug || !modelSlug) return null;

  const priceMax = normalisePriceMax(query.priceMax);
  const path = priceMax != null ? `${makeSlug}-${modelSlug}-${priceMax}` : `${makeSlug}-${modelSlug}`;
  const [yearFrom] = normaliseYears(query.yearFrom, query.yearTo);
  const search = yearFrom != null ? `?${toQueryString([['immatricolazione', String(yearFrom)]])}` : '';
  return `https://www.automobile.it/${path}${search}`;
}

/**
 * All marketplace links for one car, in display order. Providers that cannot
 * serve the user's country are simply left out.
 */
export function buildMarketplaceLinks(query: CarSearchQuery): MarketplaceLink[] {
  const links: MarketplaceLink[] = [];
  const as24 = buildAutoscout24SearchUrl(query);
  if (as24) links.push({ provider: 'autoscout24', label: 'Vedi su AutoScout24', url: as24 });
  const automobileIt = buildAutomobileItSearchUrl(query);
  if (automobileIt) links.push({ provider: 'automobile-it', label: 'Vedi su automobile.it', url: automobileIt });
  return links;
}

export interface SearchLinksContext {
  /** User's budget ceiling in EUR (parsed from the search intent). */
  priceMax?: number | null;
  /** User's country (ISO-3166 alpha-2, e.g. 'IT'). */
  country?: string;
}

/**
 * Attaches `search_links` to every car of a response (make/model from the car,
 * year as the from-year filter, budget and country from the search intent).
 * Runs after translation and re-attaches by the car objects themselves, so the
 * links never depend on the LLM output and are never translated.
 */
export function attachSearchLinksToCars<T extends { make: string; model: string; year?: unknown }>(
  cars: T[],
  context: SearchLinksContext
): Array<T & { search_links: MarketplaceLink[] }> {
  return cars.map((car) => {
    const year = typeof car.year === 'number' ? car.year : Number(car.year);
    const query: CarSearchQuery = {
      make: car.make,
      model: car.model,
      yearFrom: Number.isInteger(year) ? year : undefined,
      priceMax: context.priceMax,
      country: context.country
    };
    return { ...car, search_links: buildMarketplaceLinks(query) };
  });
}
