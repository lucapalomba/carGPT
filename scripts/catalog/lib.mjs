/**
 * Pure helpers for the world car catalog pipeline.
 *
 * Everything here is side-effect free so the matching rules and the statistics
 * can be unit tested without touching the network or the filesystem.
 */

/** Trailing powertrain/gearbox tokens stripped before matching a listing model. */
export const POWERTRAIN_TOKENS = [
  'hybrid',
  'phev',
  'pluginhybrid',
  'plugin',
  'electric',
  'etron',
  'mildhybrid',
  'mhev',
  '4xe',
  'ev',
  'diesel',
  'petrol',
  'tfsi',
  'tdi',
  'tsi',
  'gdi',
  'mpi',
  'awd',
  '4wd',
  '2wd',
  'rwd',
  'fwd',
  '4matic',
  '4maticplus',
  'xdrive',
  'sdrive',
  'quattro',
  '4motion',
  'automatic',
  'auto',
  'manual',
  'dct',
  'cvt',
  'dsg',
  'pdk',
  'edc',
];

/** Remainder words accepted after a model-name prefix ("Golf Plus", "A3 Sportback", "A4 Avant"). */
export const TRIM_WORDS = new Set([
  ...POWERTRAIN_TOKENS,
  'class',
  'avant',
  'sportback',
  'sedan',
  'saloon',
  'estate',
  'touring',
  'combi',
  'wagon',
  'hatch',
  'hatchback',
  'coupe',
  'cabrio',
  'cabriolet',
  'convertible',
  'roadster',
  'spyder',
  'gt',
  'gts',
  'rs',
  'amg',
  'line',
  'van',
  'cargo',
  'crew',
  'cab',
  'pickup',
  'double',
  'single',
  'maxi',
  'tourer',
  'grand',
  'plus',
  'xl',
  'esv',
  'lwb',
  'swb',
  'suv',
  '4x4',
  'sport',
  'long',
  'short',
  'premium',
  'st',
  'allroad',
  'cross',
  'xline',
  'sline',
  'rline',
  'msport',
]);

/** Numeric suffix accepted after a model-name prefix ("GLE 300 d", "Silverado 1500", "RZ550e"). */
const NUMERIC_SUFFIX = /^\d{1,4}[a-z]{0,2}$/;

/** Marketplace make spellings folded onto the VehiclesDB make slug. */
const MAKE_ALIASES = {
  vw: 'volkswagen',
  volks: 'volkswagen',
  chevy: 'chevrolet',
  merc: 'mercedesbenz',
  mercedes: 'mercedesbenz',
  mercedesamg: 'mercedesbenz',
  fordusa: 'ford',
  kgmssangyong: 'ssangyong',
  ssangyongkgm: 'ssangyong',
  citroen2: 'citroen',
};

/**
 * Fold a marketplace make label to the taxonomy make slug.
 *
 * @param {unknown} makeRaw
 * @returns {string}
 */
export function canonicalMake(makeRaw) {
  const key = normalize(makeRaw);
  return MAKE_ALIASES[key] ?? key;
}

/**
 * Fold a fuel label from any marketplace language onto a small English set.
 * Falls back to title-cased input when nothing matches.
 *
 * @param {unknown} raw
 * @returns {string|null}
 */
export function canonicalFuel(raw) {
  const value = String(raw ?? '').trim();
  if (!value || value.toLowerCase() === 'null' || value.toLowerCase() === 'unlisted') return null;
  const k = value.toLowerCase();
  const map = { 'plug-in hybrid': 'Plug-in Hybrid', 'plug in hybrid': 'Plug-in Hybrid', phev: 'Plug-in Hybrid' };

  if (k.includes('plug') || k.includes('phev') || k.includes('4xe')) return 'Plug-in Hybrid';
  if (k.includes('mild')) return 'Mild Hybrid';
  if (k.includes('hydrogen') || k.includes('brennstoffzelle') || k.includes('fuel cell')) return 'Hydrogen';
  const electric = /electric|elektro|strom|eletric|electro|\bel\b|elbil|elbil|sähkö/.test(k);
  const combustion = /benzin|petrol|gasolina|benzina|gasoline|diesel|gas\b/.test(k);
  if (electric) return combustion ? 'Hybrid' : 'Electric';
  if (k.includes('hybrid')) return 'Hybrid';
  if (k.includes('diesel')) return 'Diesel';
  if (k.includes('cng') || k.includes('natural gas') || k.includes('erdgas') || k.includes('biomethane')) return 'CNG';
  if (k.includes('lpg') || k.includes('autogas') || /gpl\b/.test(k)) return 'LPG';
  if (k.includes('e85') || k.includes('flex') || k.includes('ethanol')) return 'E85';
  if (/benzin|petrol|gasoline|benzina|gasolina|bensin|\bsuper\b|\bnormal\b/.test(k) || k === 'gas') return 'Petrol';
  if (k.includes('bi fuel') || k.includes('bifuel')) return 'Bi-fuel';
  if (map[k]) return map[k];
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/**
 * Fold a gearbox label onto Automatic / Manual / Semi-automatic.
 *
 * @param {unknown} raw
 * @returns {string|null}
 */
export function canonicalTransmission(raw) {
  const value = String(raw ?? '').trim();
  if (!value || value.toLowerCase() === 'unlisted') return null;
  const k = value.toLowerCase();
  if (k.includes('semi') || k.includes('halb')) return 'Semi-automatic';
  if (/manual|schalt|manuell|manuale/.test(k)) return 'Manual';
  if (/auto|cvt|dct|dsg|pdk|variable|single-speed|fixed|steptronic|tiptronic/.test(k)) return 'Automatic';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/**
 * Fold a body label from any marketplace language onto English body types.
 *
 * @param {unknown} raw
 * @returns {string|null}
 */
export function canonicalBody(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  const k = value.toLowerCase();
  const exact = {
    limousine: 'Sedan',
    sedan: 'Sedan',
    saloon: 'Sedan',
    kombi: 'Wagon',
    estate: 'Wagon',
    estatecar: 'Wagon',
    wagon: 'Wagon',
    'suv/fuoristrada/pick-up': 'SUV',
    suv: 'SUV',
    monovolume: 'MPV',
    minivan: 'MPV',
    mpv: 'MPV',
    'furgoni/van': 'Van',
    van: 'Van',
    'passenger van': 'Van',
    offroad: 'Off-road',
    othercar: 'Other',
    'city car': 'City car',
    hatchback: 'Hatchback',
    coupe: 'Coupe',
    'coupé': 'Coupe',
    cabriolet: 'Convertible',
    cabrio: 'Convertible',
    convertible: 'Convertible',
    pickup: 'Pickup',
    truck: 'Pickup',
    'pick-up': 'Pickup',
    'station wagon': 'Wagon',
  };
  return exact[k] ?? value.charAt(0).toUpperCase() + value.slice(1);
}

/** Characters NFD does not decompose but that appear in brand names. */
const SPECIAL_FOLDS = {
  ß: 'ss',
  ø: 'o',
  æ: 'ae',
  œ: 'oe',
  ł: 'l',
  đ: 'd',
  ð: 'd',
  þ: 'th',
};

/**
 * Fold a string to a bare lowercase ASCII key used for matching:
 * "Škoda" → "skoda", "Mercedes-Benz C 220 d" → "mercedesbenzc220d".
 *
 * @param {unknown} value
 * @returns {string}
 */
export function normalize(value) {
  if (value === null || value === undefined) return '';
  let s = String(value).toLowerCase();
  s = s.replace(/[ßøæœłđðþ]/g, (c) => SPECIAL_FOLDS[c] ?? c);
  s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return s.replace(/[^a-z0-9]+/g, '');
}

/**
 * Readable identifier: "Mercedes-Benz" → "mercedes-benz", "C-Class" → "c-class".
 *
 * @param {unknown} value
 * @returns {string}
 */
export function slugify(value) {
  if (value === null || value === undefined) return '';
  const folded = String(value)
    .toLowerCase()
    .replace(/[ßøæœłđðþ]/g, (c) => SPECIAL_FOLDS[c] ?? c)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return folded.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/**
 * Coerce parquet/CSV cells (BigInt, string, number, null) to a finite number.
 *
 * @param {unknown} value
 * @returns {number|null}
 */
export function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'bigint') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isFinite(n) ? n : null;
}

/**
 * Minimal RFC-4180 CSV parser (quoted fields, escaped quotes, CRLF/LF).
 *
 * @param {string} text
 * @returns {string[][]}
 */
export function parseCsvRows(text) {
  /** @type {string[][]} */
  const rows = [];
  /** @type {string[]} */
  let row = [];
  let field = '';
  let inQuotes = false;
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}

/**
 * Parse CSV text into objects keyed by the header row.
 *
 * @param {string} text
 * @returns {Record<string, string>[]}
 */
export function parseCsv(text) {
  const rows = parseCsvRows(text);
  if (rows.length === 0) return [];
  const header = rows[0];
  return rows.slice(1).map((cells) => {
    /** @type {Record<string, string>} */
    const out = {};
    for (let i = 0; i < header.length; i += 1) out[header[i]] = cells[i] ?? '';
    return out;
  });
}

/**
 * Linear-interpolated quantile on an ascending array.
 *
 * @param {number[]} sorted
 * @param {number} q 0..1
 * @returns {number}
 */
export function quantile(sorted, q) {
  if (sorted.length === 0) return Number.NaN;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Round a finite number to a fixed number of significant-ish digits.
 *
 * @param {number|null|undefined} value
 * @param {number} [digits]
 * @returns {number|null}
 */
export function round(value, digits = 0) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Summarise a numeric sample. Returns null for an empty sample.
 *
 * @param {number[]} values
 * @returns {{min: number, p25: number, median: number, p75: number, max: number}|null}
 */
export function summarize(values) {
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length === 0) return null;
  const sorted = [...clean].sort((a, b) => a - b);
  return {
    min: round(sorted[0], 2),
    p25: round(quantile(sorted, 0.25), 2),
    median: round(quantile(sorted, 0.5), 2),
    p75: round(quantile(sorted, 0.75), 2),
    max: round(sorted[sorted.length - 1], 2),
  };
}

/**
 * Strip a trailing powertrain token and parentheticals from a listing model:
 * "Golf 1.6 TDI (EU)" → "Golf 1.6".
 *
 * @param {unknown} raw
 * @returns {string}
 */
export function stripTrailingPowertrain(raw) {
  const withoutParens = String(raw ?? '').replace(/\(.*?\)/g, ' ');
  const tokens = withoutParens.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  while (tokens.length > 0 && POWERTRAIN_TOKENS.includes(tokens[tokens.length - 1])) tokens.pop();
  const joined = tokens.join(' ');
  return joined || String(raw ?? '');
}

/**
 * Remove a leading make name from a model label: ("MG", "MG HS") → "HS".
 *
 * @param {unknown} makeName
 * @param {unknown} modelRaw
 * @returns {string|null}
 */
export function stripLeadingMake(makeName, modelRaw) {
  const mk = String(makeName ?? '').trim().toLowerCase();
  const md = String(modelRaw ?? '').trim().toLowerCase();
  if (mk && md.startsWith(mk) && md.length > mk.length) return md.slice(mk.length);
  return null;
}

/**
 * @param {string} key
 * @returns {boolean}
 */
function validRemainder(key) {
  return TRIM_WORDS.has(key) || NUMERIC_SUFFIX.test(key);
}

/**
 * Build the matching index for canonical models.
 *
 * @param {{id: string, make: string, model: string, aliases?: string[]}[]} models
 * @returns {{byMake: Map<string, Map<string, Set<string>>>, makeSlugs: Set<string>}}
 */
export function buildTaxonomyIndex(models) {
  /** @type {Map<string, Map<string, Set<string>>>} */
  const byMake = new Map();

  for (const model of models) {
    const makeSlug = normalize(model.make);
    if (!makeSlug) continue;
    if (!byMake.has(makeSlug)) byMake.set(makeSlug, new Map());
    const keys = byMake.get(makeSlug);

    /** @type {Set<string>} */
    const modelKeys = new Set();
    const variants = [model.model, ...(model.aliases ?? [])];
    for (const variant of variants) {
      const k = normalize(variant);
      if (k) modelKeys.add(k);
      const stripped = stripLeadingMake(model.make, variant);
      const ks = normalize(stripped ?? '');
      if (ks) modelKeys.add(ks);
    }
    for (const key of modelKeys) {
      if (!keys.has(key)) keys.set(key, new Set());
      keys.get(key).add(model.id);
    }
  }

  return { byMake, makeSlugs: new Set(byMake.keys()) };
}

/**
 * @param {Set<string>} ids
 * @returns {string}
 */
function onlyId(ids) {
  return [...ids][0];
}

/**
 * Match a listing (or spec-sheet) make + model to a canonical catalog model.
 *
 * Cascade: exact key → alias key (both already folded into the index) →
 * BMW numeric series → prefix/suffix containment with a whitelisted or numeric
 * remainder → Mercedes-Benz letter codes. Returns null when nothing is safe.
 *
 * @param {{byMake: Map<string, Map<string, Set<string>>>}} index
 * @param {unknown} makeName
 * @param {unknown} modelRaw
 * @returns {{id: string, rule: string}|null}
 */
export function matchListingModel(index, makeName, modelRaw) {
  const makeSlug = canonicalMake(makeName);
  const keys = index.byMake.get(makeSlug);
  if (!keys) return null;
  if (modelRaw === null || modelRaw === undefined || String(modelRaw).trim() === '') return null;

  /** @type {Set<string>} */
  const pieces = new Set();
  const rawModel = String(modelRaw);
  pieces.add(rawModel);
  // Multi-name labels: "Jetta / Vento / Bora", "ix35 | Tucson".
  for (const piece of rawModel.split(/[/|]/)) {
    const trimmed = piece.trim();
    if (trimmed) pieces.add(trimmed);
  }
  const makeKey = normalize(makeName);
  for (const piece of [...pieces]) {
    const folded = normalize(piece);
    if (makeKey && folded.startsWith(makeKey) && folded.length > makeKey.length) pieces.add(folded.slice(makeKey.length));
    const stripped = stripTrailingPowertrain(piece);
    if (stripped && stripped !== piece) pieces.add(stripped);
  }
  const strippedLeading = stripLeadingMake(makeName, rawModel);
  if (strippedLeading) pieces.add(strippedLeading);

  /** @type {string[]} */
  const candidates = [];
  const push = (raw) => {
    const k = normalize(raw);
    if (k && !candidates.includes(k)) candidates.push(k);
  };
  for (const piece of pieces) push(piece);
  for (const key of [...candidates]) {
    // autoevolution style labels: "E-Klasse", "T-Modell", "... and predecessors", "Trucks 1500"
    let variant = key.replace(/klasse/g, 'class').replace(/tmodell/g, 'estate').replace(/andpredecessors?$/, '');
    variant = variant.replace(/^trucks?/, '');
    if (variant && variant !== key) push(variant);
    if (key.endsWith('us') && key.length > 4) push(key.slice(0, -2));
  }

  for (const key of candidates) {
    const hit = keys.get(key);
    if (hit && hit.size === 1) return { id: onlyId(hit), rule: 'exact' };
  }

  if (makeSlug === 'bmw') {
    for (const key of candidates) {
      const m = /^([1-8])(?:\d{2}|series|sarja)/.exec(key);
      if (m) {
        const hit = keys.get(`${m[1]}series`);
        if (hit && hit.size >= 1) return { id: [...hit].sort()[0], rule: 'bmw_series' };
      }
    }
  }

  for (const key of candidates) {
    if (key.length < 2) continue;
    /** @type {Map<string, {keys: string[], length: number}>} */
    const hits = new Map();
    for (const [canonKey, ids] of keys) {
      if (canonKey.length < 2) continue;
      let remainder = null;
      if (key.startsWith(canonKey) && key.length > canonKey.length) {
        remainder = key.slice(canonKey.length);
      } else if (canonKey.startsWith(key) && canonKey.length > key.length) {
        remainder = canonKey.slice(key.length);
      }
      if (remainder === null || !validRemainder(remainder)) continue;
      for (const id of ids) {
        const prev = hits.get(id);
        if (!prev || canonKey.length > prev.length) {
          hits.set(id, { keys: [...(prev?.keys ?? []), canonKey], length: canonKey.length });
        }
      }
    }
    if (hits.size > 0) {
      const best = [...hits.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0];
      return { id: best[0], rule: hits.size === 1 ? 'prefix' : 'prefix_best' };
    }
  }

  if (makeSlug === 'mercedesbenz') {
    for (const key of candidates) {
      const trimmed = key.startsWith('amg') ? key.slice(3) : key;
      const m = /^([a-z]{1,3})\d{2,3}/.exec(trimmed);
      if (!m) continue;
      for (const probe of [`${m[1]}class`, m[1]]) {
        const hit = keys.get(probe);
        if (hit && hit.size >= 1) return { id: [...hit].sort()[0], rule: 'mb_letters' };
      }
    }
  }

  return null;
}

/**
 * Top-N values of a count map as `[{value, share}]`, share rounded to 2 decimals.
 *
 * @param {Map<string, number>} counts
 * @param {number} [n]
 * @returns {{value: string, share: number}[]}
 */
export function topShares(counts, n = 3) {
  let total = 0;
  for (const c of counts.values()) total += c;
  if (total === 0) return [];
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([value, c]) => ({ value, share: round(c / total, 2) }));
}
