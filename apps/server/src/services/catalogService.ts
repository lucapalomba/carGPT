import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { injectable } from 'inversify';
import { config } from '../config/index.js';
import logger from '../utils/logger.js';
import { canonicalBodyTypes, canonicalFuelValues, normalizeCatalogText, slugifyCatalogMake } from '../utils/catalogFilters.js';

/** Used/new flag of marketplace listings. */
export type CatalogCondition = 'used' | 'new';

/**
 * Filter contract for the catalog search. Mirrors the SQLite columns one-to-one
 * so an LLM can fill it through a tool call or the intent can be mapped onto it
 * deterministically. Every field is optional: missing fields mean "no filter".
 */
export interface CatalogFilters {
  /** User country, ISO-3166 alpha-3 (e.g. ITA) or alpha-2 (IT). */
  country?: string;
  /** Explicit market id (us, uk, jp, nordic, ch, eu, de, kr) overrides `country`. */
  market?: string;
  condition?: CatalogCondition;
  /** Budget bounds in EUR; converted with indicative rates when the market has no EUR price. */
  priceMax?: number;
  priceMin?: number;
  bodyTypes?: string[];
  fuelTypes?: string[];
  transmission?: string;
  minYear?: number;
  maxMileageKm?: number;
  minPowerHp?: number;
  maxPowerHp?: number;
  makes?: string[];
  excludeMakes?: string[];
  models?: string[];
  limit?: number;
}

export interface CatalogCandidate {
  id: string;
  make: string;
  model: string;
  taxonomy: string;
  kind: string | null;
  bodyTypes: string[];
  condition: CatalogCondition;
  market: string;
  currency: string;
  listings: number;
  priceP25: number | null;
  priceMedian: number | null;
  priceP75: number | null;
  priceEurMedian: number | null;
  yearMedian: number | null;
  mileageKmMedian: number | null;
  powerHpMedian: number | null;
  popularityDecile: number | null;
  fuelTop: string[];
  /** Same values with their listing share, e.g. "Petrol 94%", "Hybrid 6%". */
  fuelShares?: string[];
  transmissionTop: string[];
  bodyTop: string[];
  bodyShares?: string[];
}

export interface CatalogSearchResult {
  market: string | null;
  country: string | null;
  condition: CatalogCondition;
  /** Filter groups still applied in the returned query. */
  applied: string[];
  /** Filter groups dropped by the fallback ladder to keep a usable candidate list. */
  relaxed: string[];
  note?: string;
  candidates: CatalogCandidate[];
}

export interface CatalogModelSpecs {
  variants: number;
  generations: Array<{ name: string; start: number | null; end: number | null }>;
  powerHp: { min: number | null; median: number | null; max: number | null };
  torqueNm: { min: number | null; median: number | null; max: number | null };
  displacementCc: { min: number | null; max: number | null };
  zeroTo100S: { min: number | null };
  topSpeedKmh: { max: number | null };
  fuelEconomyL100: { min: number | null; max: number | null };
  dimensions: { lengthMm: number | null; widthMm: number | null; heightMm: number | null; wheelbaseMm: number | null; curbWeightKg: number | null };
  fuelTypes: string[];
  transmissions: string[];
  drivetrains: string[];
}

export interface CatalogModelDetail {
  id: string;
  taxonomy: string;
  kind: string | null;
  make: string;
  makeSlug: string;
  model: string;
  modelSlug: string;
  bodyTypes: string[];
  countries: string[];
  regions: string[];
  aliases: string[];
  popularityDecile: number | null;
  production: { start: number | null; end: number | null; status: string | null } | null;
  specs: CatalogModelSpecs | null;
  markets: Record<string, Partial<Record<CatalogCondition, Record<string, unknown>>>>;
}

export interface CatalogVerification {
  make: string;
  model: string;
  found: boolean;
  id?: string;
  matchRule?: 'exact' | 'alias' | 'prefix';
  market?: string;
  condition?: CatalogCondition;
  currency?: string;
  listings?: number;
  priceMedian?: number | null;
  priceEurMedian?: number | null;
  /** EUR price from the stored EUR column or an indicative currency conversion. */
  priceEurEstimated?: number | null;
  yearMedian?: number | null;
  /** Body types from the taxonomy (lowercase) and the market body mix (top values). */
  bodyTypes?: string[];
  fuelTop?: string[];
  /** Latest median year among the model's new-car listings (any market); >= 2025 means current lineup. */
  latestNewYear?: number | null;
  /** True/false when a budget was provided and a price exists; null when it cannot be checked. */
  priceWithinBudget?: boolean | null;
}

/** Minimum number of candidates the ladder tries to return before relaxing a filter. */
const MIN_CANDIDATES = 15;
const MIN_LISTINGS = 3;
const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 40;

/** Indicative EUR rates, only used when a market publishes no EUR price column. */
const EUR_PER_CURRENCY: Record<string, number> = {
  EUR: 1,
  GBP: 1.17,
  USD: 0.92,
  CHF: 1.06,
  JPY: 0.0062,
  KRW: 0.00064,
};

/** ISO-3166 alpha-3 → alpha-2 for the countries that appear in intents. */
const ISO3_TO_ISO2: Record<string, string> = {
  ITA: 'it', GBR: 'gb', USA: 'us', DEU: 'de', FRA: 'fr', ESP: 'es', JPN: 'jp', CHE: 'ch',
  NLD: 'nl', BEL: 'be', AUT: 'at', PRT: 'pt', POL: 'pl', SWE: 'se', NOR: 'no', DNK: 'dk',
  FIN: 'fi', KOR: 'kr', CHN: 'cn', IND: 'in', CAN: 'ca', AUS: 'au', BRA: 'br', MEX: 'mx',
  ARG: 'ar', IRL: 'ie', CZE: 'cz', HUN: 'hu', ROU: 'ro', GRC: 'gr', TUR: 'tr', ISR: 'il',
  THA: 'th', MYS: 'my', NZL: 'nz', UKR: 'ua', RUS: 'ru', ZAF: 'za', ARE: 'ae', SAU: 'sa',
  EGY: 'eg', MAR: 'ma', TUN: 'tn', HRV: 'hr', SVN: 'si', SVK: 'sk', BGR: 'bg', SRB: 'rs',
  LTU: 'lt', LVA: 'lv', EST: 'ee', ISL: 'is', LUX: 'lu', TWN: 'tw', HKG: 'hk', SGP: 'sg',
};

/** EU/EEA countries: when the user is here and a pan-European market exists, use it. */
const EU_COUNTRIES = new Set([
  'it', 'fr', 'es', 'de', 'nl', 'be', 'at', 'pt', 'pl', 'se', 'no', 'dk', 'fi', 'ie', 'cz',
  'hu', 'ro', 'gr', 'hr', 'si', 'sk', 'bg', 'rs', 'lt', 'lv', 'ee', 'lu', 'is',
]);

const PRICE_EUR_SQL =
  "COALESCE(mm.price_eur_median, mm.price_median * CASE mm.currency WHEN 'GBP' THEN 1.17 WHEN 'USD' THEN 0.92 " +
  "WHEN 'CHF' THEN 1.06 WHEN 'JPY' THEN 0.0062 WHEN 'KRW' THEN 0.00064 ELSE 1 END)";

/** @internal active filter state mutated by the fallback ladder. */
interface ActiveFilters {
  priceMin?: number;
  priceMax?: number;
  bodyTypes?: string[];
  fuelTypes?: string[];
  transmission?: string;
  minYear?: number;
  maxMileageKm?: number;
  minPowerHp?: number;
  maxPowerHp?: number;
  makes?: string[];
  excludeMakes?: string[];
  models?: string[];
}

interface CandidateRow {
  id: string;
  make_name: string;
  model_name: string;
  taxonomy: string;
  kind: string | null;
  body_types: string;
  popularity_decile: number | null;
  condition: string;
  market: string;
  currency: string;
  listings: number;
  price_p25: number | null;
  price_median: number | null;
  price_p75: number | null;
  price_eur_median: number | null;
  year_median: number | null;
  mileage_km_median: number | null;
  power_hp_median: number | null;
  fuel_top: string | null;
  transmission_top: string | null;
  body_top: string | null;
}

/**
 * Read-only access to the SQLite world car catalog built by `npm run catalog:db`.
 *
 * The database is opened lazily on first use and kept open for the process
 * lifetime; when the file is missing the service degrades gracefully (searches
 * return an empty result with a note) so the app keeps working without it.
 */
@injectable()
export class CatalogService {
  private db: DatabaseSync | null = null;
  private openAttempted = false;
  private searchCount = 0;

  /** Where the SQLite file lives (overridable through CATALOG_DB_PATH). */
  get dbPath(): string {
    return config.catalog.dbPath;
  }

  /** True when the catalog database can be opened right now. */
  isAvailable(): boolean {
    return this.getDb() !== null;
  }

  /** Number of search calls since the last reset (used by the A/B harness). */
  get searchCalls(): number {
    return this.searchCount;
  }

  /** Resets the search counter. */
  resetMetrics(): void {
    this.searchCount = 0;
  }

  /** Counts of the main tables, or null when the database is unavailable. */
  stats(): { models: number; makes: number; specs: number; marketRows: number; markets: string[] } | null {
    const db = this.getDb();
    if (!db) return null;
    try {
      const count = (table: string): number =>
        (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
      const markets = (db.prepare('SELECT id FROM markets ORDER BY id').all() as Array<{ id: string }>).map((r) => r.id);
      return {
        models: count('models'),
        makes: count('makes'),
        specs: count('model_specs'),
        marketRows: count('model_markets'),
        markets,
      };
    } catch (error) {
      logger.warn('Catalog stats query failed', { error: error instanceof Error ? error.message : String(error) });
      return null;
    }
  }

  /** Closes the database handle (no-op when not opened). */
  close(): void {
    if (this.db) {
      try {
        this.db.close();
      } catch (error) {
        logger.warn('Catalog database close failed', { error: error instanceof Error ? error.message : String(error) });
      }
      this.db = null;
      this.openAttempted = false;
    }
  }

  /**
   * Searches the catalog with a deterministic fallback ladder: filters that are
   * not representable are ignored, optional groups are dropped in a fixed order
   * until enough candidates are found, and a popularity-ranked list is the last
   * resort — the result is never silently empty when the market has listings.
   */
  searchModels(filters: CatalogFilters = {}): CatalogSearchResult {
    this.searchCount += 1;
    const db = this.getDb();
    const country = filters.country ? this.toIso2(filters.country) : null;
    const condition: CatalogCondition = filters.condition === 'new' ? 'new' : 'used';
    if (!db) {
      return { market: null, country, condition, applied: [], relaxed: [], note: 'catalog database not available', candidates: [] };
    }

    const resolved = this.resolveMarket(db, country, filters.market);
    if (!resolved.market) {
      return { market: null, country, condition, applied: [], relaxed: [], note: resolved.note, candidates: [] };
    }

    const limit = clamp(Math.trunc(filters.limit ?? DEFAULT_LIMIT), 1, MAX_LIMIT);
    const target = Math.min(limit, MIN_CANDIDATES);
    const active: ActiveFilters = {
      priceMin: positiveOrUndefined(filters.priceMin),
      priceMax: positiveOrUndefined(filters.priceMax),
      bodyTypes: canonicalBodyTypes(filters.bodyTypes),
      fuelTypes: canonicalFuelValues(filters.fuelTypes),
      transmission: cleanString(filters.transmission),
      minYear: positiveOrUndefined(filters.minYear),
      maxMileageKm: positiveOrUndefined(filters.maxMileageKm),
      minPowerHp: positiveOrUndefined(filters.minPowerHp),
      maxPowerHp: positiveOrUndefined(filters.maxPowerHp),
      makes: cleanList(filters.makes),
      excludeMakes: cleanList(filters.excludeMakes),
      models: cleanList(filters.models),
    };
    // A new-car budget usually does not apply to used listings: new listings
    // stay in the "new" condition, used listings use the same window.
    const originalPriceMax = active.priceMax;
    const relaxed: string[] = [];

    let rows = this.runQuery(db, resolved.market, condition, active, limit);
    // Rows that satisfy every requested filter: they stay at the top of the
    // result even when the ladder relaxes a filter to reach the target size.
    const strictRows = rows;

    const steps: Array<{ name: string; relax: () => boolean }> = [
      { name: 'transmission', relax: () => drop(active, 'transmission') },
      {
        name: 'year/mileage/power',
        relax: () =>
          drop(active, 'minYear') || drop(active, 'maxMileageKm') || drop(active, 'minPowerHp') || drop(active, 'maxPowerHp'),
      },
      {
        // Prefer a slightly wider price window over dropping fuel/body: cars
        // just above budget (e.g. a 30,000 EUR cap on a 30,080 EUR hybrid) are
        // closer matches than a car with the wrong powertrain.
        name: 'priceWindow',
        relax: () => {
          if (active.priceMax === undefined && active.priceMin === undefined) return false;
          if (active.priceMax !== undefined) active.priceMax = Math.round(active.priceMax * 1.25);
          if (active.priceMin !== undefined) active.priceMin = Math.round(active.priceMin * 0.8);
          return true;
        },
      },
      { name: 'fuelTypes', relax: () => drop(active, 'fuelTypes') },
      { name: 'bodyTypes', relax: () => drop(active, 'bodyTypes') },
      {
        name: 'budget',
        relax: () => drop(active, 'priceMax') || drop(active, 'priceMin'),
      },
      {
        name: 'makes/models',
        relax: () => drop(active, 'makes') || drop(active, 'models') || drop(active, 'excludeMakes'),
      },
    ];

    for (const step of steps) {
      if (rows.length >= target) break;
      if (!step.relax()) continue;
      relaxed.push(step.name);
      rows = this.runQuery(db, resolved.market, condition, active, limit);
    }

    // Keep the strict matches first, then the relaxed matches by popularity.
    if (strictRows.length > 0 && rows.length > strictRows.length) {
      const strictIds = new Set(strictRows.map((row) => row.id));
      rows = [...strictRows, ...rows.filter((row) => !strictIds.has(row.id))].slice(0, limit);
    }

    // Last resort: popularity-ranked list in the market/condition (query above
    // already ranks by popularity, so an empty filter set yields exactly that).
    let note = resolved.note;
    if (rows.length === 0) {
      // The market may have listings only under the other condition (e.g. used-only markets).
      const fallback = this.runQuery(db, resolved.market, condition === 'used' ? 'new' : 'used', {}, limit);
      if (fallback.length > 0) {
        relaxed.push('condition');
        rows = fallback;
        note = [note, `no ${condition} listings in ${resolved.market}; showing the other condition`].filter(Boolean).join('; ');
      }
    }
    if (originalPriceMax !== undefined && active.priceMax === undefined && rows.length === 0) {
      note = [note, 'no listings within budget in this market'].filter(Boolean).join('; ');
    }

    return {
      market: resolved.market,
      country,
      condition,
      applied: describeActive(active),
      relaxed,
      ...(note ? { note } : {}),
      candidates: rows.map(toCandidate),
    };
  }

  /** Full record (specs + per-market aggregates) for one model id. */
  getModel(id: string): CatalogModelDetail | null {
    const db = this.getDb();
    if (!db) return null;
    const row = db.prepare('SELECT * FROM models WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!row) return null;

    const specsRow = db.prepare('SELECT * FROM model_specs WHERE model_id = ?').get(id) as Record<string, any> | undefined;
    const marketRows = db.prepare('SELECT * FROM model_markets WHERE model_id = ?').all(id) as Array<Record<string, any>>;
    const markets: CatalogModelDetail['markets'] = {};
    for (const r of marketRows) {
      const condition = r.condition === 'new' ? 'new' : 'used';
      if (!markets[r.market]) markets[r.market] = {};
      markets[r.market][condition] = {
        listings: r.listings,
        currency: r.currency,
        price: { p25: r.price_p25, median: r.price_median, p75: r.price_p75 },
        priceEur: r.price_eur_median == null ? null : { median: r.price_eur_median },
        yearMedian: r.year_median,
        mileageKmMedian: r.mileage_km_median,
        powerHpMedian: r.power_hp_median,
        fuelTop: parseJsonArray(r.fuel_top),
        transmissionTop: parseJsonArray(r.transmission_top),
        bodyTop: parseJsonArray(r.body_top),
      };
    }

    const production =
      row.production_start != null || row.production_end != null || row.production_status != null
        ? {
            start: (row.production_start as number | null) ?? null,
            end: (row.production_end as number | null) ?? null,
            status: (row.production_status as string | null) ?? null,
          }
        : null;

    return {
      id: row.id as string,
      taxonomy: row.taxonomy as string,
      kind: (row.kind as string | null) ?? null,
      make: row.make_name as string,
      makeSlug: row.make_slug as string,
      model: row.model_name as string,
      modelSlug: row.model_slug as string,
      bodyTypes: parseJsonArray(row.body_types),
      countries: parseJsonArray(row.countries),
      regions: parseJsonArray(row.regions),
      aliases: parseJsonArray(row.aliases),
      popularityDecile: (row.popularity_decile as number | null) ?? null,
      production,
      specs: specsRow ? toSpecs(specsRow) : null,
      markets,
    };
  }

  /**
   * Looks up a (make, model) suggestion returned by the LLM and returns the
   * catalog evidence for it: existence, market price band and year. Used to
   * separate grounded suggestions from world-knowledge ones.
   */
  verifyCar(
    make: string,
    model: string,
    options: { country?: string; market?: string; condition?: CatalogCondition; budgetMaxEur?: number } = {},
  ): CatalogVerification {
    const base: CatalogVerification = { make, model, found: false };
    const db = this.getDb();
    if (!db || !cleanString(make) || !cleanString(model)) return base;

    const match = this.findModelRow(db, make, model);
    if (!match) return base;

    const country = options.country ? this.toIso2(options.country) : null;
    const resolved = this.resolveMarket(db, country, options.market);
    const condition: CatalogCondition = options.condition === 'new' ? 'new' : 'used';
    const out: CatalogVerification = { ...base, found: true, id: match.id, matchRule: match.rule };
    out.bodyTypes = parseJsonArray(match.bodyTypes);
    const latestNew = db
      .prepare("SELECT MAX(year_median) AS latest FROM model_markets WHERE model_id = ? AND condition = 'new'")
      .get(match.id) as { latest: number | null } | undefined;
    out.latestNewYear = latestNew?.latest != null ? Math.round(latestNew.latest) : null;

    if (resolved.market) {
      out.market = resolved.market;
      out.condition = condition;
      const row = db
        .prepare(
          `SELECT currency, listings, price_median, price_eur_median, year_median, fuel_top FROM model_markets
           WHERE model_id = ? AND market = ? AND condition = ?`,
        )
        .get(match.id, resolved.market, condition) as Record<string, any> | undefined;
      if (row) {
        out.currency = row.currency;
        out.listings = row.listings;
        out.priceMedian = row.price_median ?? null;
        out.priceEurMedian = row.price_eur_median ?? null;
        out.yearMedian = row.year_median ?? null;
        out.fuelTop = parseJsonArray(row.fuel_top).map(topValue);
        const eur = effectiveEur(row.price_median, row.price_eur_median, row.currency);
        out.priceEurEstimated = eur == null ? null : Math.round(eur);
        if (options.budgetMaxEur && options.budgetMaxEur > 0) {
          out.priceWithinBudget = eur == null ? null : eur <= options.budgetMaxEur * 1.1;
        }
      }
    }
    return out;
  }

  /** @internal */
  private getDb(): DatabaseSync | null {
    if (this.db) return this.db;
    if (this.openAttempted) return null;
    this.openAttempted = true;
    const dbPath = this.dbPath;
    if (!existsSync(dbPath)) {
      logger.info('Catalog database not found — catalog features disabled', { dbPath });
      return null;
    }
    try {
      this.db = new DatabaseSync(dbPath, { readOnly: true });
      return this.db;
    } catch (error) {
      logger.warn('Could not open catalog database', {
        dbPath,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /** @internal */
  private toIso2(country: string): string | null {
    const raw = country.trim().toUpperCase();
    if (raw.length === 3) return ISO3_TO_ISO2[raw] ?? null;
    if (raw.length === 2) return raw.toLowerCase();
    return null;
  }

  /** @internal */
  private resolveMarket(
    db: DatabaseSync,
    countryIso2: string | null,
    explicitMarket?: string,
  ): { market: string | null; note?: string } {
    let available: Array<{ id: string; country: string | null }>;
    try {
      available = db.prepare('SELECT id, country FROM markets').all() as Array<{ id: string; country: string | null }>;
    } catch (error) {
      logger.warn('Catalog markets table unreadable', { error: error instanceof Error ? error.message : String(error) });
      return { market: null, note: 'catalog markets table unreadable' };
    }
    const ids = new Set(available.map((m) => m.id));
    if (explicitMarket && ids.has(explicitMarket)) return { market: explicitMarket };

    if (countryIso2) {
      const byCountry = available.find((m) => (m.country ?? '').toLowerCase() === countryIso2);
      if (byCountry) return { market: byCountry.id, note: `market ${byCountry.id} (country ${countryIso2})` };
      if (EU_COUNTRIES.has(countryIso2) && ids.has('eu')) return { market: 'eu', note: `market eu (country ${countryIso2})` };
    }

    // No market for the user's country in this build: use the closest European
    // reference market when available, else the first market of the database.
    const fallback = ['eu', 'uk', 'nordic', 'ch', 'de', 'us', 'jp', 'kr'].find((id) => ids.has(id)) ?? available[0]?.id ?? null;
    if (!fallback) return { market: null, note: 'catalog has no markets' };
    const label = countryIso2
      ? `no listings for country ${countryIso2} in this catalog build; using ${fallback} as reference market`
      : `no country given; using ${fallback} as reference market`;
    return { market: fallback, note: label };
  }

  /** @internal */
  private runQuery(
    db: DatabaseSync,
    market: string,
    condition: CatalogCondition,
    active: ActiveFilters,
    limit: number,
  ): CandidateRow[] {
    const conditions: string[] = ['mm.market = ?', 'mm.condition = ?', 'mm.listings >= ?'];
    const params: Array<string | number> = [market, condition, MIN_LISTINGS];

    if (active.priceMax !== undefined) {
      conditions.push(`${PRICE_EUR_SQL} <= ?`);
      params.push(Math.round(active.priceMax * 1.1));
    }
    if (active.priceMin !== undefined) {
      conditions.push(`${PRICE_EUR_SQL} >= ?`);
      params.push(Math.round(active.priceMin * 0.9));
    }
    if (active.bodyTypes?.length) {
      const clauses = active.bodyTypes.map(() => "(m.body_types LIKE ? OR mm.body_top LIKE ?)");
      conditions.push(`(${clauses.join(' OR ')})`);
      for (const body of active.bodyTypes) {
        params.push(`%"${body}"%`, `%"${body}"%`);
      }
    }
    if (active.fuelTypes?.length) {
      const clauses = active.fuelTypes.map(() => '(s.fuel_types LIKE ? OR mm.fuel_top LIKE ?)');
      conditions.push(`(${clauses.join(' OR ')})`);
      for (const fuel of active.fuelTypes) {
        params.push(`%"${fuel}"%`, `%"${fuel}"%`);
      }
    }
    if (active.transmission) {
      conditions.push('mm.transmission_top LIKE ?');
      params.push(`%"${active.transmission}"%`);
    }
    if (active.minYear !== undefined) {
      conditions.push('mm.year_median >= ?');
      params.push(active.minYear);
    }
    if (active.maxMileageKm !== undefined) {
      conditions.push('mm.mileage_km_median <= ?');
      params.push(active.maxMileageKm);
    }
    if (active.minPowerHp !== undefined) {
      conditions.push('mm.power_hp_median >= ?');
      params.push(active.minPowerHp);
    }
    if (active.maxPowerHp !== undefined) {
      conditions.push('mm.power_hp_median <= ?');
      params.push(active.maxPowerHp);
    }
    if (active.makes?.length) {
      conditions.push(`m.make_slug IN (${active.makes.map(() => '?').join(', ')})`);
      for (const make of active.makes) params.push(slugifyCatalogMake(make));
    }
    if (active.excludeMakes?.length) {
      conditions.push(`m.make_slug NOT IN (${active.excludeMakes.map(() => '?').join(', ')})`);
      for (const make of active.excludeMakes) params.push(slugifyCatalogMake(make));
    }
    if (active.models?.length) {
      const clauses = active.models.map(() => '(m.model_name LIKE ? OR m.aliases LIKE ?)');
      conditions.push(`(${clauses.join(' OR ')})`);
      for (const model of active.models) {
        params.push(`%${model}%`, `%${model}%`);
      }
    }

    const sql = `SELECT m.id, m.make_name, m.model_name, m.taxonomy, m.kind, m.body_types, m.popularity_decile,
        mm.condition, mm.market, mm.currency, mm.listings, mm.price_p25, mm.price_median, mm.price_p75,
        mm.price_eur_median, mm.year_median, mm.mileage_km_median, mm.power_hp_median,
        mm.fuel_top, mm.transmission_top, mm.body_top
      FROM model_markets mm
      JOIN models m ON m.id = mm.model_id
      LEFT JOIN model_specs s ON s.model_id = m.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY COALESCE(m.popularity_decile, 9) ASC, mm.listings DESC
      LIMIT ?`;
    params.push(limit);
    return db.prepare(sql).all(...params) as unknown as CandidateRow[];
  }

  /** @internal */
  private findModelRow(
    db: DatabaseSync,
    make: string,
    model: string,
  ): { id: string; rule: 'exact' | 'alias' | 'prefix'; bodyTypes: string } | null {
    const makeSlug = slugifyCatalogMake(make);
    const select = 'SELECT id, model_name, model_slug, aliases, body_types FROM models WHERE make_slug = ?';
    let rows = db.prepare(select).all(makeSlug) as Array<{
      id: string; model_name: string; model_slug: string; aliases: string; body_types: string;
    }>;
    if (rows.length === 0) {
      // Fall back to a make-name scan (e.g. "Mercedes Benz" vs slug mercedes-benz)
      const wanted = normalizeCatalogText(make);
      const makes = db.prepare('SELECT slug, name FROM makes').all() as Array<{ slug: string; name: string }>;
      const hit = makes.find((m) => normalizeCatalogText(m.name) === wanted || normalizeCatalogText(m.slug) === wanted);
      if (!hit) return null;
      rows = db.prepare(select).all(hit.slug) as Array<{
        id: string; model_name: string; model_slug: string; aliases: string; body_types: string;
      }>;
    }
    if (rows.length === 0) return null;

    const wantedModel = normalizeCatalogText(model);
    if (!wantedModel) return null;
    const bodyTypes = (row: { body_types: string }) => row.body_types ?? '[]';

    for (const row of rows) {
      if (normalizeCatalogText(row.model_name) === wantedModel || normalizeCatalogText(row.model_slug) === wantedModel) {
        return { id: row.id, rule: 'exact', bodyTypes: bodyTypes(row) };
      }
    }
    for (const row of rows) {
      const aliases = parseJsonArray(row.aliases);
      if (aliases.some((a) => normalizeCatalogText(a) === wantedModel)) return { id: row.id, rule: 'alias', bodyTypes: bodyTypes(row) };
    }
    // Prefix containment ("Golf GTI" → "Golf"), longest model name wins.
    const prefix = rows
      .filter((row) => {
        const name = normalizeCatalogText(row.model_name);
        return name.length >= 3 && wantedModel.startsWith(name);
      })
      .sort((a, b) => b.model_name.length - a.model_name.length)[0];
    if (prefix) return { id: prefix.id, rule: 'prefix', bodyTypes: bodyTypes(prefix) };
    return null;
  }
}

/**
 * @param {number|null|undefined} priceMedian
 * @param {number|null|undefined} priceEurMedian
 * @param {string|undefined} currency
 */
function effectiveEur(
  priceMedian: number | null | undefined,
  priceEurMedian: number | null | undefined,
  currency: string | undefined,
): number | null {
  if (typeof priceEurMedian === 'number') return priceEurMedian;
  if (typeof priceMedian === 'number' && currency) {
    const rate = EUR_PER_CURRENCY[currency];
    if (rate) return priceMedian * rate;
  }
  return null;
}

function toCandidate(row: CandidateRow): CatalogCandidate {
  return {
    id: row.id,
    make: row.make_name,
    model: row.model_name,
    taxonomy: row.taxonomy,
    kind: row.kind ?? null,
    bodyTypes: parseJsonArray(row.body_types),
    condition: row.condition === 'new' ? 'new' : 'used',
    market: row.market,
    currency: row.currency,
    listings: row.listings,
    priceP25: row.price_p25 ?? null,
    priceMedian: row.price_median ?? null,
    priceP75: row.price_p75 ?? null,
    priceEurMedian: row.price_eur_median ?? null,
    yearMedian: row.year_median ?? null,
    mileageKmMedian: row.mileage_km_median ?? null,
    powerHpMedian: row.power_hp_median ?? null,
    popularityDecile: row.popularity_decile ?? null,
    fuelTop: parseJsonArray(row.fuel_top).map(topValue),
    fuelShares: shareValues(row.fuel_top),
    transmissionTop: parseJsonArray(row.transmission_top).map(topValue),
    bodyTop: parseJsonArray(row.body_top).map(topValue),
    bodyShares: shareValues(row.body_top),
  };
}

/**
 * Formats a stored `[{value, share}]` mix as readable strings ("Petrol 94%",
 * "Hybrid 6%") so the suggestion model can see minority trims instead of
 * treating any listed fuel as equally represented.
 */
function shareValues(json: string | null | undefined): string[] {
  return parseJsonArray(json)
    .map((entry) => {
      if (typeof entry === 'string') return entry;
      if (entry && typeof entry === 'object' && 'value' in entry) {
        const value = String((entry as { value: unknown }).value);
        const share = (entry as { share?: unknown }).share;
        if (typeof share === 'number' && Number.isFinite(share)) {
          return `${value} ${Math.round(share * 100)}%`;
        }
        return value;
      }
      return '';
    })
    .filter((entry) => entry.length > 0);
}

/** Extracts the `value` from a stored `[{value, share}]` JSON array (tolerates plain strings). */
function topValue(entry: unknown): string {
  if (typeof entry === 'string') return entry;
  if (entry && typeof entry === 'object' && 'value' in entry) return String((entry as { value: unknown }).value);
  return '';
}

function toSpecs(row: Record<string, any>): CatalogModelSpecs {
  return {
    variants: row.variants ?? 0,
    generations: parseJsonArray(row.generations) as CatalogModelSpecs['generations'],
    powerHp: { min: row.power_hp_min ?? null, median: row.power_hp_median ?? null, max: row.power_hp_max ?? null },
    torqueNm: { min: row.torque_nm_min ?? null, median: row.torque_nm_median ?? null, max: row.torque_nm_max ?? null },
    displacementCc: { min: row.displacement_cc_min ?? null, max: row.displacement_cc_max ?? null },
    zeroTo100S: { min: row.zero_to_100_s_min ?? null },
    topSpeedKmh: { max: row.top_speed_kmh_max ?? null },
    fuelEconomyL100: { min: row.fuel_economy_l100_min ?? null, max: row.fuel_economy_l100_max ?? null },
    dimensions: {
      lengthMm: row.length_mm ?? null,
      widthMm: row.width_mm ?? null,
      heightMm: row.height_mm ?? null,
      wheelbaseMm: row.wheelbase_mm ?? null,
      curbWeightKg: row.curb_weight_kg ?? null,
    },
    fuelTypes: parseJsonArray(row.fuel_types),
    transmissions: parseJsonArray(row.transmissions),
    drivetrains: parseJsonArray(row.drivetrains),
  };
}

function parseJsonArray(value: unknown): any[] {
  if (typeof value !== 'string' || value.trim() === '') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function cleanList(value: string[] | undefined): string[] | undefined {
  const cleaned = (value ?? []).map((v) => v.trim()).filter(Boolean);
  return cleaned.length > 0 ? cleaned : undefined;
}

function cleanString(value: string | undefined): string | undefined {
  const trimmed = (value ?? '').trim();
  return trimmed ? trimmed : undefined;
}

function positiveOrUndefined(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function drop<K extends keyof ActiveFilters>(active: ActiveFilters, key: K): boolean {
  if (active[key] === undefined) return false;
  delete active[key];
  return true;
}

function describeActive(active: ActiveFilters): string[] {
  const groups: string[] = [];
  if (active.priceMin !== undefined || active.priceMax !== undefined) groups.push('price');
  if (active.bodyTypes) groups.push('bodyTypes');
  if (active.fuelTypes) groups.push('fuelTypes');
  if (active.transmission) groups.push('transmission');
  if (active.minYear !== undefined) groups.push('minYear');
  if (active.maxMileageKm !== undefined) groups.push('maxMileageKm');
  if (active.minPowerHp !== undefined || active.maxPowerHp !== undefined) groups.push('power');
  if (active.makes) groups.push('makes');
  if (active.excludeMakes) groups.push('excludeMakes');
  if (active.models) groups.push('models');
  return groups;
}
