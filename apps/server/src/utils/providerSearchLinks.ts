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

/**
 * automobile.it uses its own model taxonomy: the Ioniq family is a single slug
 * (`ioniq`), so `hyundai-ioniq-5-…` returns 404 — the slug is `hyundai-ioniq`.
 */
const AUTOMOBILE_IT_MODEL_OVERRIDES: Record<string, string> = {
  'hyundai|ioniq 5': 'ioniq',
  'hyundai|ioniq 6': 'ioniq'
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

/** Country aliases the intent step really produces (ISO alpha-3, names) → ISO alpha-2 key. */
const COUNTRY_ALIASES: Record<string, string> = {
  ITA: 'IT',
  ITALY: 'IT',
  ITALIA: 'IT',
  DEU: 'DE',
  GERMANY: 'DE',
  DEUTSCHLAND: 'DE',
  AUT: 'AT',
  AUSTRIA: 'AT',
  CHE: 'CH',
  SWITZERLAND: 'CH',
  SVIZZERA: 'CH',
  FRA: 'FR',
  FRANCE: 'FR',
  FRANCIA: 'FR',
  ESP: 'ES',
  SPAIN: 'ES',
  SPAGNA: 'ES',
  NLD: 'NL',
  NETHERLANDS: 'NL',
  'THE NETHERLANDS': 'NL',
  'PAESI BASSI': 'NL',
  BEL: 'BE',
  BELGIUM: 'BE',
  BELGIO: 'BE'
};

/**
 * Normalises the country the search intent reports. The intent prompt returns
 * ISO-3166 alpha-3 codes ("ITA", "DEU") or country names; the marketplace
 * tables are keyed by alpha-2. Unknown values are returned upper-cased.
 */
function normaliseCountry(country: string | undefined): string {
  const raw = (country ?? 'IT').trim().toUpperCase();
  if (AUTOSCOUT24_COUNTRIES[raw]) return raw;
  return COUNTRY_ALIASES[raw] ?? raw;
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
  // Bare numbers are NOT generation tokens: "Ioniq 5", "Mazda 2" and "Series 3"
  // keep their number (only roman numerals / Mk / M / Gen suffixes are dropped).
  const generation = /^(?:mk\.?\s*\d+|m\s*\d+|gen\w*|[ivx]{1,4})$/i;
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

/** automobile.it model slug (plain slug, generation tokens dropped, site overrides applied). */
export function buildAutomobileItModelSlug(make: string, model: string): string {
  const override = AUTOMOBILE_IT_MODEL_OVERRIDES[`${make.trim().toLowerCase()}|${model.trim().toLowerCase()}`];
  if (override) return override;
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
 * These are the PRIMARY (deterministic) links: `resolveMarketplaceLinks` probes
 * them and falls back to broader slugs when a model slug does not exist.
 */
export function buildMarketplaceLinks(query: CarSearchQuery): MarketplaceLink[] {
  const links: MarketplaceLink[] = [];
  const as24 = buildAutoscout24SearchUrl(query);
  if (as24) links.push({ provider: 'autoscout24', label: VEDI_AS24, url: as24 });
  const automobileIt = buildAutomobileItSearchUrl(query);
  if (automobileIt) links.push({ provider: 'automobile-it', label: VEDI_AUTOMOBILE_IT, url: automobileIt });
  return links;
}

const VEDI_AS24 = 'Vedi su AutoScout24';
const VEDI_AUTOMOBILE_IT = 'Vedi su automobile.it';

/** AS24 URL for an explicit model slug (null = make-level listing), sharing the filter logic. */
function as24UrlFor(
  country: { host: string; cy: string },
  makeSlug: string,
  modelSlug: string | null,
  query: CarSearchQuery
): string {
  const params: Array<[string, string]> = [['atype', 'C'], ['cy', country.cy]];
  const priceMax = normalisePriceMax(query.priceMax);
  if (priceMax != null) params.push(['priceto', String(priceMax)]);
  const [yearFrom, yearTo] = normaliseYears(query.yearFrom, query.yearTo);
  if (yearFrom != null) params.push(['fregfrom', String(yearFrom)]);
  if (yearTo != null) params.push(['fregto', String(yearTo)]);
  params.push(['sort', 'price'], ['desc', '0']);
  const path = modelSlug ? `/lst/${makeSlug}/${modelSlug}` : `/lst/${makeSlug}`;
  return `${country.host}${path}?${toQueryString(params)}`;
}

/** automobile.it URL for an explicit model slug (null = make-level page). */
function automobileItUrlFor(makeSlug: string, modelSlug: string | null, query: CarSearchQuery): string {
  const priceMax = normalisePriceMax(query.priceMax);
  const base = modelSlug && priceMax != null ? `${makeSlug}-${modelSlug}-${priceMax}` : modelSlug ? `${makeSlug}-${modelSlug}` : makeSlug;
  const [yearFrom] = normaliseYears(query.yearFrom, query.yearTo);
  const search = yearFrom != null ? `?${toQueryString([['immatricolazione', String(yearFrom)]])}` : '';
  return `https://www.automobile.it/${base}${search}`;
}

/** First word slug of a model, the first broader fallback ("Corolla Touring" → `corolla`). */
function firstWordSlug(make: string, model: string): string {
  const first = stripGenerationToken(model).split(/\s+/)[0] ?? '';
  return slugify(first);
}

/**
 * AutoScout24 candidate URLs from most to least specific: full model slug,
 * first-word slug, make-level listing. The first one that answers 200 wins.
 */
export function buildAutoscout24Candidates(query: CarSearchQuery): string[] {
  const country = AUTOSCOUT24_COUNTRIES[normaliseCountry(query.country)];
  if (!country) return [];
  const makeSlug = buildAutoscout24MakeSlug(query.make ?? '');
  if (!makeSlug) return [];
  const full = buildAutoscout24ModelSlug(query.make ?? '', query.model ?? '');
  const broad = firstWordSlug(query.make ?? '', query.model ?? '');
  const slugs = Array.from(new Set([full, broad].filter(Boolean)));
  const urls = slugs.map((slug) => as24UrlFor(country, makeSlug, slug, query));
  urls.push(as24UrlFor(country, makeSlug, null, query));
  return Array.from(new Set(urls));
}

/**
 * automobile.it candidate URLs from most to least specific: full model slug,
 * first-word slug, first-word slug without the price segment (some slugs reject
 * it), make-level page. The first one that answers 200 wins.
 */
export function buildAutomobileItCandidates(query: CarSearchQuery): string[] {
  if (normaliseCountry(query.country) !== 'IT') return [];
  const makeSlug = buildAutomobileItMakeSlug(query.make ?? '');
  if (!makeSlug) return [];
  const full = buildAutomobileItModelSlug(query.make ?? '', query.model ?? '');
  const broad = firstWordSlug(query.make ?? '', query.model ?? '');
  const urls: string[] = [];
  for (const slug of Array.from(new Set([full, broad].filter(Boolean)))) {
    urls.push(automobileItUrlFor(makeSlug, slug, query));
  }
  if (broad) urls.push(automobileItUrlFor(makeSlug, broad, { ...query, priceMax: null }));
  urls.push(automobileItUrlFor(makeSlug, null, query));
  return Array.from(new Set(urls));
}

export interface ResolvedLinksOptions {
  /** Network probe used to validate a candidate URL; injectable for tests. */
  probe?: (url: string) => Promise<boolean>;
  /** Timeout for the default HEAD probe. */
  timeoutMs?: number;
}

const PROBE_TTL_MS = 6 * 60 * 60 * 1000;
const probeCache = new Map<string, { ok: boolean; at: number }>();

/** Clears the candidate probe cache (used by tests). */
export function clearProviderLinkCache(): void {
  probeCache.clear();
}

/**
 * Default probe: HEAD request on the candidate URL. A non-2xx answer (the sites
 * reply 404 for unknown slugs) means the candidate does not exist. Network
 * errors are treated as "unknown" and leave the primary link in place.
 */
async function defaultProbe(url: string, timeoutMs = 4000): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; CarGPT-link-check)' }
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function probeCached(url: string, probe: (url: string) => Promise<boolean>): Promise<boolean> {
  const now = Date.now();
  const hit = probeCache.get(url);
  if (hit && now - hit.at < PROBE_TTL_MS) return hit.ok;
  const ok = await probe(url);
  if (probeCache.size > 2000) probeCache.clear();
  probeCache.set(url, { ok, at: now });
  return ok;
}

async function pickFirstValid(candidates: string[], probe: (url: string) => Promise<boolean>): Promise<string | null> {
  if (candidates.length === 0) return null;
  const checks = await Promise.all(candidates.map((url) => probeCached(url, probe)));
  const index = checks.findIndex(Boolean);
  // Nothing answered 2xx (network down or site changed): keep the most specific link.
  return candidates[index === -1 ? 0 : index];
}

/**
 * Resolves the final marketplace links for one car by probing the candidate
 * URLs in parallel and picking the most specific one that exists. Cached per
 * URL, so repeated searches for the same model do not hit the networks again.
 */
export async function resolveMarketplaceLinks(
  query: CarSearchQuery,
  options: ResolvedLinksOptions = {}
): Promise<MarketplaceLink[]> {
  const probe = options.probe ?? ((url: string) => defaultProbe(url, options.timeoutMs));
  const [as24, automobileIt] = await Promise.all([
    pickFirstValid(buildAutoscout24Candidates(query), probe),
    pickFirstValid(buildAutomobileItCandidates(query), probe)
  ]);
  const links: MarketplaceLink[] = [];
  if (as24) links.push({ provider: 'autoscout24', label: VEDI_AS24, url: as24 });
  if (automobileIt) links.push({ provider: 'automobile-it', label: VEDI_AUTOMOBILE_IT, url: automobileIt });
  return links;
}

export interface SearchLinksContext {
  /** User's budget ceiling in EUR (parsed from the search intent). */
  priceMax?: number | null;
  /** User's country (ISO-3166 alpha-2 or the alpha-3 the intent returns). */
  country?: string;
}

/**
 * Attaches `search_links` to every car of a response (make/model from the car,
 * year as the from-year filter, budget and country from the search intent).
 * Runs after translation and re-attaches by the car objects themselves, so the
 * links never depend on the LLM output and are never translated.
 */
export async function attachSearchLinksToCars<T extends { make: string; model: string; year?: unknown }>(
  cars: T[],
  context: SearchLinksContext,
  options: ResolvedLinksOptions = {}
): Promise<Array<T & { search_links: MarketplaceLink[] }>> {
  return Promise.all(
    cars.map(async (car) => {
      const year = typeof car.year === 'number' ? car.year : Number(car.year);
      const query: CarSearchQuery = {
        make: car.make,
        model: car.model,
        yearFrom: Number.isInteger(year) ? year : undefined,
        priceMax: context.priceMax,
        country: context.country
      };
      return { ...car, search_links: await resolveMarketplaceLinks(query, options) };
    })
  );
}
