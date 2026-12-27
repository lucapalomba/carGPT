import { z } from 'zod';
import { parseBudgetMax } from './priceBudget.js';
import type { SearchIntent } from './schemas.js';
import type { CatalogCandidate, CatalogFilters, CatalogSearchResult } from '../services/catalogService.js';

/**
 * Pure helpers that connect the LLM pipeline to the SQLite car catalog:
 * intent → catalog filters, the `search_catalog` tool contract, and the text
 * block injected into the suggestion prompt. No I/O here so they are unit
 * testable and the prompt content is reproducible.
 */

/** Name of the catalog tool exposed to the suggestion model. */
export const CATALOG_TOOL_NAME = 'search_catalog';

/** Market ids present in the catalog build (see scripts/catalog/sources.mjs). */
export const CATALOG_MARKETS = ['us', 'uk', 'jp', 'nordic', 'ch', 'eu', 'de', 'kr'] as const;

/** Body types the catalog can filter on (VehiclesDB taxonomy + listing labels). */
export const CATALOG_BODY_TYPES = [
  'hatchback', 'suv', 'sedan', 'wagon', 'van', 'pickup', 'coupe', 'convertible', 'mpv', 'city car',
] as const;

/** Fuel labels as folded by the catalog build. */
export const CATALOG_FUEL_TYPES = [
  'Petrol', 'Diesel', 'Electric', 'Hybrid', 'Plug-in Hybrid', 'Mild Hybrid', 'CNG', 'LPG', 'E85', 'Hydrogen',
] as const;

/**
 * Fold a label for catalog lookups: lowercase, strip diacritics, keep [a-z0-9].
 * Mirrors scripts/catalog/lib.mjs `normalize` so LLM names match build keys.
 */
export function normalizeCatalogText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .toLowerCase()
    .replace(/[ßøæœłđðþ]/g, (c) => ({ ß: 'ss', ø: 'o', æ: 'ae', œ: 'oe', ł: 'l', đ: 'd', ð: 'd', þ: 'th' })[c] ?? c)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

/**
 * Make name → VehiclesDB make slug ("Alfa Romeo" → "alfa-romeo", "Škoda" → "skoda").
 */
export function slugifyCatalogMake(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .toLowerCase()
    .replace(/[ßøæœłđðþ]/g, (c) => ({ ß: 'ss', ø: 'o', æ: 'ae', œ: 'oe', ł: 'l', đ: 'd', ð: 'd', þ: 'th' })[c] ?? c)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Deterministic keyword scan of free text into catalog filter values. */
export interface TextConstraints {
  bodyTypes: string[];
  fuelTypes: string[];
  transmission?: string;
  minPowerHp?: number;
  condition?: 'used' | 'new';
}

/**
 * Scans free text (an intent's free-text constraints or a raw user request)
 * for bilingual keywords and maps them onto catalog filter values.
 */
export function constraintsFromText(text: string): TextConstraints {
  const lower = (text ?? '').toLowerCase();
  const out: TextConstraints = { bodyTypes: [], fuelTypes: [] };

  const bodies = new Set<string>();
  const directBodies: Array<[RegExp, string]> = [
    [/\bsuv\b/, 'suv'],
    [/hatchback|\bhatch\b/, 'hatchback'],
    [/sedan|saloon/, 'sedan'],
    [/wagon|station wagon|\bestate\b/, 'wagon'],
    [/\bvan\b/, 'van'],
    [/pickup|pick-up/, 'pickup'],
    [/coupe|coupé/, 'coupe'],
    [/convertible|cabrio/, 'convertible'],
    [/\bmpv\b|minivan/, 'mpv'],
    [/city car/, 'city car'],
  ];
  for (const [pattern, body] of directBodies) {
    if (pattern.test(lower)) bodies.add(body);
  }
  if (/family|famigli|famille|familia|children|bambini|\bkids?\b/.test(lower)) {
    ['suv', 'wagon', 'mpv', 'van'].forEach((b) => bodies.add(b));
  }
  if (/city|urban|compact|compatt|first car|prima auto|neopatentat/.test(lower)) {
    bodies.add('hatchback');
    bodies.add('city car');
  }
  if (/sport|sportiv|weekend|fun car/.test(lower)) {
    bodies.add('coupe');
    bodies.add('convertible');
  }
  out.bodyTypes = [...bodies];

  const fuels = new Set<string>();
  if (/electric|elettric|\bev\b|zero emission/.test(lower)) {
    fuels.add('Electric');
  } else if (/hybrid|ibrid/.test(lower)) {
    fuels.add('Hybrid');
    fuels.add('Plug-in Hybrid');
  }
  if (/diesel/.test(lower)) fuels.add('Diesel');
  if (/petrol|benzina|gasoline/.test(lower)) fuels.add('Petrol');
  out.fuelTypes = [...fuels];

  if (/automatic|automatica|automatik|auto gearbox/.test(lower)) out.transmission = 'Automatic';

  const hp = /(\d{2,4})\s*(?:hp|cv)\b/.exec(lower);
  if (hp) {
    const value = Number(hp[1]);
    if (value >= 30 && value <= 1500) out.minPowerHp = value;
  }

  if (/\bused\b|second hand|usat[ao]|di seconda mano|occasion/.test(lower)) out.condition = 'used';
  else if (/brand new|new car|auto nuova|vettura nuova|\bnuov[oa]\b|appena uscit|\blatest\b/.test(lower)) out.condition = 'new';

  return out;
}

/**
 * Derive catalog filters from the structured search intent.
 *
 * Only what the intent states explicitly is mapped: budget (deterministic
 * parser), country, and a small bilingual keyword scan of the free-text
 * constraints for body/fuel/gearbox/power hints. Anything unrecognised is left
 * empty — the catalog fallback ladder handles an empty filter set.
 */
export function filtersFromIntent(intent: Partial<SearchIntent> | null | undefined): CatalogFilters {
  const filters: CatalogFilters = {};
  if (!intent) return filters;

  if (typeof intent.user_country === 'string' && intent.user_country.trim()) {
    filters.country = intent.user_country.trim();
  }
  const budget = parseBudgetMax(intent.constraints?.budget);
  if (budget) filters.priceMax = Math.round(budget);

  const text = [
    intent.primary_focus ?? '',
    ...(intent.constraints?.must_have ?? []),
    ...(intent.constraints?.preferred ?? []),
  ].join(' ');
  const parsed = constraintsFromText(text);
  if (parsed.bodyTypes.length > 0) filters.bodyTypes = parsed.bodyTypes;
  if (parsed.fuelTypes.length > 0) filters.fuelTypes = parsed.fuelTypes;
  if (parsed.transmission) filters.transmission = parsed.transmission;
  if (parsed.minPowerHp) filters.minPowerHp = parsed.minPowerHp;
  if (parsed.condition) filters.condition = parsed.condition;

  return filters;
}

/** Body-type synonyms folded onto the catalog vocabulary (models.body_types / body_top). */
const BODY_SYNONYMS: Record<string, string> = {
  suv: 'suv',
  crossover: 'suv',
  'cross-over': 'suv',
  '4x4': 'suv',
  offroad: 'suv',
  'off-road': 'suv',
  'station wagon': 'wagon',
  estate: 'wagon',
  wagon: 'wagon',
  touring: 'wagon',
  combi: 'wagon',
  sedan: 'sedan',
  saloon: 'sedan',
  limousine: 'sedan',
  berline: 'sedan',
  hatchback: 'hatchback',
  hatch: 'hatchback',
  compact: 'hatchback',
  subcompact: 'hatchback',
  mpv: 'mpv',
  minivan: 'mpv',
  monospace: 'mpv',
  monovolume: 'mpv',
  van: 'van',
  minibus: 'van',
  'panel van': 'van',
  pickup: 'pickup',
  'pick-up': 'pickup',
  coupe: 'coupe',
  convertible: 'convertible',
  cabriolet: 'convertible',
  cabrio: 'convertible',
  roadster: 'convertible',
  spyder: 'convertible',
  'city car': 'city car',
  citycar: 'city car',
  microcar: 'city car',
};

/** Fuel synonyms folded onto the catalog vocabulary. */
const FUEL_SYNONYMS: Record<string, string> = {
  gasoline: 'Petrol',
  petrol: 'Petrol',
  benzina: 'Petrol',
  benzin: 'Petrol',
  diesel: 'Diesel',
  electric: 'Electric',
  elettrica: 'Electric',
  ev: 'Electric',
  hybrid: 'Hybrid',
  ibrido: 'Hybrid',
  'hybrid gasoline': 'Hybrid',
  'petrol hybrid': 'Hybrid',
  'plug-in hybrid': 'Plug-in Hybrid',
  'plug in hybrid': 'Plug-in Hybrid',
  phev: 'Plug-in Hybrid',
  'mild hybrid': 'Mild Hybrid',
  cng: 'CNG',
  'natural gas': 'CNG',
  lpg: 'LPG',
  autogas: 'LPG',
  e85: 'E85',
  hydrogen: 'Hydrogen',
};

/**
 * Normalizes body-type labels from free text ("Station Wagon", "Crossover") to
 * the catalog vocabulary tokens so the LIKE filters match stored values.
 */
export function canonicalBodyTypes(values: string[] | undefined): string[] | undefined {
  const cleaned = (values ?? [])
    .map((v) => String(v).trim().toLowerCase())
    .filter(Boolean)
    .map((v) => BODY_SYNONYMS[v] ?? v);
  const unique = [...new Set(cleaned)];
  return unique.length > 0 ? unique : undefined;
}

/**
 * Normalizes fuel labels ("Gasoline", "EV", "phev") to the catalog vocabulary.
 */
export function canonicalFuelValues(values: string[] | undefined): string[] | undefined {
  const cleaned = (values ?? [])
    .map((v) => String(v).trim())
    .filter(Boolean)
    .map((v) => FUEL_SYNONYMS[v.toLowerCase()] ?? v);
  const unique = [...new Set(cleaned)];
  return unique.length > 0 ? unique : undefined;
}

/**
 * Strips the noise models put in optional tool arguments: null values, empty
 * strings, empty arrays — and turns numeric strings into numbers. Unknown keys
 * are dropped later by the Zod schema.
 */
export function sanitizeToolArgs(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw ?? {})) {
    if (value === null || value === undefined) continue;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) continue;
      out[key] = /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : trimmed;
      continue;
    }
    if (Array.isArray(value)) {
      const list = value.filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
      if (list.length > 0) out[key] = list;
      continue;
    }
    out[key] = value;
  }
  return out;
}

/** Schema used to sanitize tool-call arguments coming from the LLM. */
export const CatalogToolArgsSchema = z.object({
  country: z.string().optional(),
  market: z.string().optional(),
  condition: z.enum(['used', 'new']).optional(),
  priceMax: z.number().optional(),
  priceMin: z.number().optional(),
  bodyTypes: z.array(z.string()).optional(),
  fuelTypes: z.array(z.string()).optional(),
  transmission: z.string().optional(),
  minYear: z.number().optional(),
  maxMileageKm: z.number().optional(),
  minPowerHp: z.number().optional(),
  maxPowerHp: z.number().optional(),
  makes: z.array(z.string()).optional(),
  excludeMakes: z.array(z.string()).optional(),
  models: z.array(z.string()).optional(),
  limit: z.number().optional(),
});

/** JSON-schema description of the catalog search tool for Ollama `tools`. */
export const CATALOG_TOOL = {
  type: 'function' as const,
  function: {
    name: CATALOG_TOOL_NAME,
    description:
      'Search the CarGPT car catalog (models, technical specs, used/new median prices per market). ' +
      'Call this before choosing cars so suggestions are grounded in real models and prices. ' +
      'Pass only the filters you are confident about; omit the rest.',
    parameters: {
      type: 'object',
      properties: {
        country: { type: 'string', description: 'User country ISO-3166 alpha-3 (e.g. ITA) or alpha-2 (IT)' },
        market: { type: 'string', enum: [...CATALOG_MARKETS], description: 'Explicit market id, overrides country' },
        condition: { type: 'string', enum: ['used', 'new'] },
        priceMax: { type: 'number', description: 'Maximum budget in EUR' },
        priceMin: { type: 'number', description: 'Minimum price in EUR' },
        bodyTypes: { type: 'array', items: { type: 'string', enum: [...CATALOG_BODY_TYPES] } },
        fuelTypes: { type: 'array', items: { type: 'string', enum: [...CATALOG_FUEL_TYPES] } },
        transmission: { type: 'string', enum: ['Automatic', 'Manual', 'Semi-automatic'] },
        minYear: { type: 'integer', description: 'Minimum model year (median of listings)' },
        maxMileageKm: { type: 'integer' },
        minPowerHp: { type: 'integer' },
        maxPowerHp: { type: 'integer' },
        makes: { type: 'array', items: { type: 'string' } },
        excludeMakes: { type: 'array', items: { type: 'string' } },
        models: { type: 'array', items: { type: 'string' } },
        limit: { type: 'integer', description: 'Max candidates (default 40)' },
      },
    },
  },
};

/**
 * Compact candidate shape returned by the tool (keeps the context small).
 */
export function compactCandidate(candidate: CatalogCandidate): Record<string, unknown> {
  return {
    id: candidate.id,
    make: candidate.make,
    model: candidate.model,
    condition: candidate.condition,
    body: candidate.bodyTypes,
    ...(candidate.bodyShares && candidate.bodyShares.length > 0 ? { bodyMix: candidate.bodyShares } : {}),
    fuel: candidate.fuelShares && candidate.fuelShares.length > 0
      ? candidate.fuelShares
      : candidate.fuelTop.length > 0 ? candidate.fuelTop : undefined,
    powerHp: candidate.powerHpMedian ?? undefined,
    year: candidate.yearMedian ?? undefined,
    price: candidate.priceMedian,
    priceEur: candidate.priceEurMedian ?? undefined,
    currency: candidate.currency,
    listings: candidate.listings,
  };
}

/**
 * Compact tool result: market, applied/relaxed filters and candidates.
 */
export function toolResultPayload(result: CatalogSearchResult, maxRows = 40): Record<string, unknown> {
  return {
    market: result.market,
    condition: result.condition,
    applied: result.applied,
    relaxed: result.relaxed,
    ...(result.note ? { note: result.note } : {}),
    candidates: result.candidates.slice(0, maxRows).map(compactCandidate),
  };
}

/**
 * Text block injected into the suggestion prompt (pre-retrieval arm) with the
 * candidates retrieved from the catalog and the grounding rules.
 */
export function formatCatalogContext(result: CatalogSearchResult, maxRows = 40): string {
  const lines: string[] = [];
  lines.push('## REFERENCE CATALOG (authoritative data from our database)');
  lines.push(
    `Market: ${result.market ?? 'n/a'} · condition: ${result.condition}` +
      (result.applied.length ? ` · filters applied: ${result.applied.join(', ')}` : '') +
      (result.relaxed.length ? ` · relaxed: ${result.relaxed.join(', ')}` : '') +
      (result.note ? ` · note: ${result.note}` : ''),
  );
  if (result.candidates.length === 0) {
    lines.push('No catalog candidates matched. You may suggest cars from your own knowledge and say that local price data is unavailable.');
    return lines.join('\n');
  }
  lines.push('id | make model | condition | body | fuel | hp | median year | median price | listings');
  for (const c of result.candidates.slice(0, maxRows)) {
    const price =
      c.priceMedian == null
        ? 'n/a'
        : `${Math.round(c.priceMedian)} ${c.currency}` + (c.priceEurMedian != null ? ` (~${Math.round(c.priceEurMedian)} EUR)` : '');
    lines.push(
      `${c.id} | ${c.make} ${c.model} | ${c.condition} | ${c.bodyTypes.join('/') || 'n/a'} | ${c.fuelTop.join('/') || 'n/a'} | ${
        c.powerHpMedian != null ? Math.round(c.powerHpMedian) : 'n/a'
      } | ${c.yearMedian != null ? Math.round(c.yearMedian) : 'n/a'} | ${price} | ${c.listings}`,
    );
  }
  lines.push('Rules: prefer models listed above (the list is a filtered sample, not exhaustive). Copy make and model exactly as written;');
  lines.push('use the median price as reference for the price field and mention that it is a local market median. If nothing fits, say so and answer from general knowledge.');
  return lines.join('\n');
}
