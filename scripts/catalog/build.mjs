#!/usr/bin/env node

/**
 * Build the world car catalog from the raw sources downloaded by fetch.mjs.
 *
 * Inputs (data/catalog/raw):
 *   vehiclesdb.csv  — canonical taxonomy of makes/models + countries + popularity (CC-BY 4.0)
 *   engines.csv     — engine variants and technical specs per model (ODbL 1.0)
 *   <market>.parquet — used/new car marketplace listings per market (see sources.mjs)
 *
 * Outputs (data/catalog):
 *   models.json    — one record per model: taxonomy, specs, market price aggregates
 *   makes.json     — one record per make with coverage + model count
 *   unmatched.json — listing labels that could not be mapped to the taxonomy
 *   manifest.json  — sources, revisions, licences, measured totals and match rates
 *
 * Usage:
 *   node scripts/catalog/build.mjs [--include-nc] [--raw-dir=<path>] [--out-dir=<path>]
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asyncBufferFromFile, parquetMetadataAsync, parquetReadObjects } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import {
  buildTaxonomyIndex,
  canonicalBody,
  canonicalFuel,
  canonicalMake,
  canonicalTransmission,
  matchListingModel,
  parseCsv,
  round,
  slugify,
  summarize,
  toNumber,
  topShares,
} from './lib.mjs';
import { CATALOG_KINDS, MARKET_SOURCES, SPECS_SOURCE, TAXONOMY_SOURCE } from './sources.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHUNK_ROWS = 250_000;
const LATEST_GENERATIONS = 8;

/** Plausibility ranges; engine CSV has placeholder values (0 s, 0.3 L/100km) that poison stats. */
export const SPEC_RANGES = {
  power_hp: [20, 2000],
  torque_nm: [30, 2500],
  displacement_cc: [300, 10000],
  zero_to_100_s: [2, 40],
  top_speed_kmh: [50, 450],
  fuel_economy_combined_l100: [1.2, 40],
  length_mm: [1800, 7000],
  width_mm: [1000, 2600],
  height_mm: [900, 3000],
  wheelbase_mm: [1200, 4500],
  curb_weight_kg: [400, 5000],
};

/**
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const rawDirArg = argv.find((a) => a.startsWith('--raw-dir='));
  const outDirArg = argv.find((a) => a.startsWith('--out-dir='));
  return {
    includeNc: argv.includes('--include-nc'),
    rawDir: resolve(rawDirArg ? rawDirArg.slice('--raw-dir='.length) : join(ROOT, 'apps', 'server', 'data', 'catalog', 'raw')),
    outDir: resolve(outDirArg ? outDirArg.slice('--out-dir='.length) : join(ROOT, 'apps', 'server', 'data', 'catalog')),
  };
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function splitPipe(value) {
  return String(value ?? '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * @param {Map<string, number>} counts
 * @returns {string|null}
 */
function mostFrequent(counts) {
  let best = null;
  let bestCount = -1;
  for (const [value, count] of counts) {
    if (count > bestCount || (count === bestCount && best !== null && value < best)) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

/**
 * @param {Map<string, unknown>|null|undefined} map
 */
function sortedValues(map) {
  return map ? [...map.keys()].sort() : [];
}

/**
 * Load the canonical taxonomy (VehiclesDB CSV) into model records.
 *
 * @param {string} rawDir
 */
export function loadTaxonomy(rawDir) {
  const csvPath = join(rawDir, TAXONOMY_SOURCE.file);
  const rows = parseCsv(readFileSync(csvPath, 'utf8'));
  /** @type {Map<string, any>} */
  const models = new Map();
  let skipped = 0;

  for (const row of rows) {
    const kind = String(row.kind ?? '').trim();
    if (!CATALOG_KINDS.includes(/** @type {any} */ (kind))) {
      skipped += 1;
      continue;
    }
    const makeSlug = String(row.make_slug ?? '').trim() || slugify(row.make_name);
    const modelSlug = String(row.model_slug ?? '').trim() || slugify(row.model_name);
    if (!makeSlug || !modelSlug) {
      skipped += 1;
      continue;
    }
    const id = `${makeSlug}/${modelSlug}`;
    if (models.has(id)) continue;

    const record = {
      id,
      taxonomy: 'register',
      kind,
      make: String(row.make_name ?? '').trim() || makeSlug,
      makeSlug,
      model: String(row.model_name ?? '').trim() || modelSlug,
      modelSlug,
      bodyTypes: splitPipe(row.body_types).map((s) => s.toLowerCase()),
      countries: splitPipe(row.countries).map((s) => s.toLowerCase()),
      regions: splitPipe(row.regions).map((s) => s.toLowerCase()),
      popularityDecile: toNumber(row.global_popularity_decile),
      aliases: splitPipe(row.aliases),
    };
    const start = toNumber(row.year_start);
    const end = toNumber(row.year_end);
    const status = String(row.lifecycle_status ?? '').trim();
    if (start !== null || end !== null || status) {
      record.production = {
        start: start === null ? null : Math.trunc(start),
        end: end === null ? null : Math.trunc(end),
        status: status || null,
      };
    }
    models.set(id, record);
  }

  return { models, totalRows: rows.length, skipped };
}

/**
 * @typedef {object} SpecAccumulator
 * @property {number} variants
 * @property {Map<string, {start: number|null, end: number|null}>} generations
 * @property {number[]} power
 * @property {number[]} torque
 * @property {number[]} displacement
 * @property {number[]} zeroTo100
 * @property {number[]} topSpeed
 * @property {number[]} fuelEconomy
 * @property {number[]} length
 * @property {number[]} width
 * @property {number[]} height
 * @property {number[]} wheelbase
 * @property {number[]} weight
 * @property {Map<string, number>} fuelTypes
 * @property {Map<string, number>} transmissions
 * @property {Map<string, number>} drivetrains
 */

function newSpecAccumulator() {
  return {
    variants: 0,
    generations: new Map(),
    power: [],
    torque: [],
    displacement: [],
    zeroTo100: [],
    topSpeed: [],
    fuelEconomy: [],
    length: [],
    width: [],
    height: [],
    wheelbase: [],
    weight: [],
    fuelTypes: new Map(),
    transmissions: new Map(),
    drivetrains: new Map(),
  };
}

/**
 * @param {Map<string, number>} counts
 * @param {unknown} value
 */
function bump(counts, value) {
  const key = String(value ?? '').trim();
  if (!key) return;
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

/**
 * Normalise the capitalisation of a gearbox label so "5-speed manual" and
 * "5-Speed manual" collapse into one bucket: "5-speed manual".
 *
 * @param {unknown} raw
 * @returns {string}
 */
function canonicalGearboxLabel(raw) {
  const value = String(raw ?? '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!value) return '';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/**
 * Attach technical specs (engine variants, generations, dimensions) to models.
 *
 * @param {string} rawDir
 * @param {ReturnType<typeof buildTaxonomyIndex>} index
 * @param {Map<string, any>} models
 */
export function attachSpecs(rawDir, index, models) {
  const csvPath = join(rawDir, SPECS_SOURCE.file);
  const rows = parseCsv(readFileSync(csvPath, 'utf8'));
  /** @type {Map<string, SpecAccumulator>} */
  const acc = new Map();
  let matched = 0;
  let unmatched = 0;

  for (const row of rows) {
    const hit = matchListingModel(index, row.make, row.model);
    if (!hit) {
      unmatched += 1;
      continue;
    }
    matched += 1;
    if (!acc.has(hit.id)) acc.set(hit.id, newSpecAccumulator());
    const a = acc.get(hit.id);
    a.variants += 1;

    const genName = String(row.generation ?? '').trim();
    const genStart = toNumber(row.gen_year_start);
    const genEnd = toNumber(row.gen_year_end);
    if (genName) {
      const prev = a.generations.get(genName);
      a.generations.set(genName, {
        start: genStart === null ? prev?.start ?? null : Math.trunc(genStart),
        end: genEnd === null ? prev?.end ?? null : Math.trunc(genEnd),
      });
    }

    const pushIf = (arr, col) => {
      const v = toNumber(row[col]);
      if (v === null) return;
      const range = SPEC_RANGES[col];
      if (range && (v < range[0] || v > range[1])) return;
      arr.push(v);
    };
    pushIf(a.power, 'power_hp');
    pushIf(a.torque, 'torque_nm');
    pushIf(a.displacement, 'displacement_cc');
    pushIf(a.zeroTo100, 'zero_to_100_s');
    pushIf(a.topSpeed, 'top_speed_kmh');
    pushIf(a.fuelEconomy, 'fuel_economy_combined_l100');
    pushIf(a.length, 'length_mm');
    pushIf(a.width, 'width_mm');
    pushIf(a.height, 'height_mm');
    pushIf(a.wheelbase, 'wheelbase_mm');
    pushIf(a.weight, 'curb_weight_kg');
    bump(a.fuelTypes, canonicalFuel(row.fuel_type));
    const gearbox = canonicalGearboxLabel(row.transmission);
    if (gearbox) bump(a.transmissions, gearbox);
    const drive = String(row.drivetrain ?? '').trim();
    if (drive) bump(a.drivetrains, drive.charAt(0).toUpperCase() + drive.slice(1).toLowerCase());
  }

  for (const [id, a] of acc) {
    const model = models.get(id);
    if (!model) continue;
    const generations = [...a.generations.entries()]
      .map(([name, g]) => ({ name, start: g.start, end: g.end }))
      .sort((x, y) => (y.start ?? -Infinity) - (x.start ?? -Infinity) || x.name.localeCompare(y.name))
      .slice(0, LATEST_GENERATIONS);

    const power = summarize(a.power);
    const torque = summarize(a.torque);
    const displacement = summarize(a.displacement);
    const length = summarize(a.length);
    const width = summarize(a.width);
    const height = summarize(a.height);
    const wheelbase = summarize(a.wheelbase);
    const weight = summarize(a.weight);
    const fuelEconomy = summarize(a.fuelEconomy);
    const topSpeed = summarize(a.topSpeed);
    const zeroTo100 = summarize(a.zeroTo100);

    /** @type {Record<string, unknown>} */
    const specs = {
      variants: a.variants,
      generations,
      fuelTypes: sortedValues(a.fuelTypes),
      transmissions: [...a.transmissions.entries()]
        .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
        .slice(0, 6)
        .map(([value]) => value),
      drivetrains: [...a.drivetrains.entries()]
        .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
        .slice(0, 5)
        .map(([value]) => value),
    };
    if (power) specs.powerHp = { min: power.min, median: power.median, max: power.max };
    if (torque) specs.torqueNm = { min: torque.min, median: torque.median, max: torque.max };
    if (displacement) specs.displacementCc = { min: displacement.min, max: displacement.max };
    if (zeroTo100) specs.zeroTo100S = { min: zeroTo100.min };
    if (topSpeed) specs.topSpeedKmh = { max: topSpeed.max };
    if (fuelEconomy) specs.fuelEconomyL100 = { min: fuelEconomy.min, max: fuelEconomy.max };
    /** @type {Record<string, number>} */
    const dimensions = {};
    if (length) dimensions.lengthMm = length.median;
    if (width) dimensions.widthMm = width.median;
    if (height) dimensions.heightMm = height.median;
    if (wheelbase) dimensions.wheelbaseMm = wheelbase.median;
    if (weight) dimensions.curbWeightKg = weight.median;
    if (Object.keys(dimensions).length > 0) specs.dimensions = dimensions;

    model.specs = specs;
  }

  return { rows: rows.length, matched, unmatched, models: acc.size };
}

/**
 * @typedef {object} GroupAccumulator
 * @property {number} listings
 * @property {number[]} prices
 * @property {number[]} pricesEur
 * @property {number[]} years
 * @property {number[]} kms
 * @property {number[]} power
 * @property {Map<string, number>} fuels
 * @property {Map<string, number>} transmissions
 * @property {Map<string, number>} bodies
 */

function newMarketAccumulator() {
  return {
    listings: 0,
    prices: [],
    pricesEur: [],
    years: [],
    kms: [],
    power: [],
    fuels: new Map(),
    transmissions: new Map(),
    bodies: new Map(),
  };
}

/**
 * @param {GroupAccumulator} a
 * @param {string} currency
 */
function finalizeMarketStats(a, currency) {
  const price = summarize(a.prices);
  const priceEur = summarize(a.pricesEur);
  const year = summarize(a.years);
  const km = summarize(a.kms);
  const hp = summarize(a.power);
  /** @type {Record<string, unknown>} */
  const out = {
    listings: a.listings,
    price: { currency, p25: round(price?.p25 ?? null, 0), median: round(price?.median ?? null, 0), p75: round(price?.p75 ?? null, 0) },
  };
  if (priceEur) out.priceEur = { p25: round(priceEur.p25, 0), median: round(priceEur.median, 0), p75: round(priceEur.p75, 0) };
  if (year) out.yearMedian = round(year.median, 0);
  if (km) out.mileageKmMedian = round(km.median, 0);
  if (hp) out.powerHpMedian = round(hp.median, 0);
  const fuelTop = topShares(a.fuels);
  if (fuelTop.length > 0) out.fuelTop = fuelTop;
  const transmissionTop = topShares(a.transmissions);
  if (transmissionTop.length > 0) out.transmissionTop = transmissionTop;
  const bodyTop = topShares(a.bodies, 2);
  if (bodyTop.length > 0) out.bodyTop = bodyTop;
  return out;
}

/**
 * Top-level column names of a parquet file.
 *
 * @param {import('hyparquet').FileMetaData} metadata
 * @returns {string[]}
 */
function topLevelColumns(metadata) {
  const root = metadata.schema[0];
  const count = root?.num_children ?? 0;
  return metadata.schema.slice(1, 1 + count).map((el) => el.name);
}

/**
 * Aggregate marketplace listings per model, per market, used vs new.
 *
 * @param {{rawDir: string, includeNc: boolean}} options
 * @param {ReturnType<typeof buildTaxonomyIndex>} index
 * @param {Map<string, any>} models
 */
export async function aggregateMarkets(options, index, models) {
  const markets = MARKET_SOURCES.filter((m) => options.includeNc || m.commercialUse);
  const marketReports = [];
  /** @type {Map<string, any>} */
  const listingOnly = new Map();
  const unmatchedMakes = new Map();

  for (const market of markets) {
    const path = join(options.rawDir, market.file);
    if (!existsSync(path)) {
      console.warn(`! ${market.id}: ${market.file} not found in ${options.rawDir} — skipped`);
      continue;
    }

    const file = await asyncBufferFromFile(path);
    const metadata = await parquetMetadataAsync(file);
    const available = new Set(topLevelColumns(metadata));

    const wanted = new Set([market.make, market.model, market.price]);
    for (const col of [market.priceEur, market.condition, market.year, market.mileageKm, market.mileageMiles, market.powerHp, market.fuel, market.transmission, market.bodyType]) {
      if (col && available.has(col)) wanted.add(col);
    }
    if (!available.has(market.make) || !available.has(market.model) || !available.has(market.price)) {
      console.warn(`! ${market.id}: required columns missing (${[...wanted].join(', ')}) — skipped`);
      continue;
    }
    const columns = [...wanted];

    /** @type {Map<string, GroupAccumulator>} */
    const groups = new Map();
    /** @type {Map<string, {makeCounts: Map<string, number>, modelCounts: Map<string, number>, listings: number}>} */
    const listingOnlyRaw = new Map();
    /** @type {Map<string, {names: Map<string, number>, listings: number}>} */
    const unmatchedMakeRaw = new Map();
    /** @type {Map<string, Map<string, number>>} */
    const unmatchedModelRaw = new Map();
    const matchCache = new Map();

    let rows = 0;
    let priced = 0;
    let matched = 0;
    let unmatched = 0;
    let usedListings = 0;
    let newListings = 0;

    const totalRows = Number(metadata.num_rows);
    for (let rowStart = 0; rowStart < totalRows; rowStart += CHUNK_ROWS) {
      const chunk = await parquetReadObjects({
        file,
        columns,
        rowStart,
        rowEnd: Math.min(rowStart + CHUNK_ROWS, totalRows),
        compressors,
      });

      for (const row of chunk) {
        rows += 1;
        const makeRaw = String(row[market.make] ?? '').trim();
        const modelRaw = String(row[market.model] ?? '').trim();
        if (!makeRaw || !modelRaw) continue;

        const price = toNumber(row[market.price]);
        if (price === null || price < market.priceMin || price > market.priceMax) continue;

        let condition = 'used';
        if (market.condition && market.conditionValues) {
          const flag = String(row[market.condition] ?? '').trim();
          if (flag === market.conditionValues.new) condition = 'new';
          else if (flag !== market.conditionValues.used) continue;
        }
        priced += 1;
        if (condition === 'new') newListings += 1;
        else usedListings += 1;

        const makeSlug = canonicalMake(makeRaw);
        const cacheKey = `${makeSlug}|${modelRaw}`;
        let match = matchCache.get(cacheKey);
        if (match === undefined) {
          if (!index.makeSlugs.has(makeSlug)) {
            match = { kind: 'unknown-make' };
          } else {
            const hit = matchListingModel(index, makeRaw, modelRaw);
            match = hit ? { kind: 'canonical', id: hit.id, rule: hit.rule } : { kind: 'unmatched' };
          }
          matchCache.set(cacheKey, match);
        }

        let groupKey;
        if (match.kind === 'unknown-make') {
          let entry = unmatchedMakeRaw.get(makeSlug);
          if (!entry) {
            entry = { names: new Map(), listings: 0 };
            unmatchedMakeRaw.set(makeSlug, entry);
          }
          entry.listings += 1;
          bump(entry.names, makeRaw);
          const entryModels = unmatchedModelRaw.get(makeSlug) ?? new Map();
          bump(entryModels, modelRaw);
          unmatchedModelRaw.set(makeSlug, entryModels);
          unmatched += 1;
          continue;
        } else if (match.kind === 'canonical') {
          groupKey = `${match.id}|${condition}`;
          matched += 1;
        } else {
          if (market.listingOnly === false) {
            unmatched += 1;
            continue;
          }
          const modelSlug = slugify(modelRaw);
          const id = `${makeSlug}/${modelSlug}`;
          if (models.has(id) || !modelSlug) {
            unmatched += 1;
            continue;
          }
          groupKey = `market:${id}|${condition}`;
          let bucketListings = listingOnlyRaw.get(id);
          if (!bucketListings) {
            bucketListings = { makeCounts: new Map(), modelCounts: new Map(), listings: 0 };
            listingOnlyRaw.set(id, bucketListings);
          }
          bucketListings.listings += 1;
          bump(bucketListings.makeCounts, makeRaw);
          bump(bucketListings.modelCounts, modelRaw);
          unmatched += 1;
        }

        let acc = groups.get(groupKey);
        if (!acc) {
          acc = newMarketAccumulator();
          groups.set(groupKey, acc);
        }
        acc.listings += 1;
        acc.prices.push(price);
        if (market.priceEur && available.has(market.priceEur)) {
          const eur = toNumber(row[market.priceEur]);
          if (eur !== null && eur > 0) acc.pricesEur.push(eur);
        }

        const rawYear = market.year ? toNumber(row[market.year]) : null;
        if (rawYear !== null) {
          const year = rawYear > 3000 ? Math.floor(rawYear / 100) : Math.trunc(rawYear);
          if (year >= 1900 && year <= 2027) acc.years.push(year);
        }

        let km = market.mileageKm ? toNumber(row[market.mileageKm]) : null;
        if (km === null && market.mileageMiles) {
          const miles = toNumber(row[market.mileageMiles]);
          if (miles !== null) km = miles * 1.609344;
        }
        if (km !== null && km >= 0 && km <= 2_000_000) acc.kms.push(km);

        if (market.powerHp) {
          const hp = toNumber(row[market.powerHp]);
          if (hp !== null && hp > 0 && hp <= 2000) acc.power.push(hp);
        }
        const translate = (col, value) => {
          const mapped = market.valueMap?.[col]?.[String(value)] ?? value;
          return String(mapped ?? '').trim();
        };
        if (market.fuel) bump(acc.fuels, canonicalFuel(translate(market.fuel, row[market.fuel])));
        if (market.transmission) bump(acc.transmissions, canonicalTransmission(translate(market.transmission, row[market.transmission])));
        if (market.bodyType) bump(acc.bodies, canonicalBody(translate(market.bodyType, row[market.bodyType])));
      }
    }

    let attached = 0;
    for (const [groupKey, acc] of groups) {
      const [rawId, condition] = groupKey.split('|');
      const isListingOnly = rawId.startsWith('market:');
      const id = isListingOnly ? rawId.slice('market:'.length) : rawId;
      let model = models.get(id);
      if (!model && isListingOnly) {
        const raw = listingOnlyRaw.get(id);
        if (!raw) continue;
        const make = mostFrequent(raw.makeCounts) ?? id.split('/')[0];
        const modelName = mostFrequent(raw.modelCounts) ?? id.split('/')[1];
        model = {
          id,
          taxonomy: 'market',
          kind: null,
          make,
          makeSlug: id.split('/')[0],
          model: modelName,
          modelSlug: id.split('/')[1],
          bodyTypes: [],
          countries: [],
          regions: [],
          popularityDecile: null,
          aliases: [],
        };
        models.set(id, model);
        listingOnly.set(id, model);
      }
      if (!model) continue;
      if (!model.markets) model.markets = {};
      if (!model.markets[market.id]) model.markets[market.id] = {};
      model.markets[market.id][condition] = finalizeMarketStats(acc, market.currency);
      attached += 1;
    }

    for (const [makeSlug, entry] of unmatchedMakeRaw) {
      const name = mostFrequent(entry.names) ?? makeSlug;
      const prev = unmatchedMakes.get(`${market.id}|${makeSlug}`);
      unmatchedMakes.set(`${market.id}|${makeSlug}`, {
        market: market.id,
        make: name,
        listings: (prev?.listings ?? 0) + entry.listings,
        models: [...(unmatchedModelRaw.get(makeSlug) ?? new Map()).entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([model, listings]) => ({ model, listings })),
      });
    }

    marketReports.push({
      id: market.id,
      country: market.country,
      name: market.name,
      url: market.url,
      revision: market.revision,
      licence: market.licence,
      commercialUse: market.commercialUse,
      currency: market.currency,
      rows,
      priced,
      matched,
      unmatched,
      matchRate: priced > 0 ? round(matched / priced, 3) : null,
      usedListings,
      newListings,
      listingOnlyModels: listingOnlyRaw.size,
      priceGroups: attached,
    });
    console.log(
      `✓ ${market.id.padEnd(7)} rows=${rows} priced=${priced} matched=${matched} (${((matched / Math.max(priced, 1)) * 100).toFixed(1)}%) listingOnly=${listingOnlyRaw.size}`,
    );
  }

  return {
    marketReports,
    listingOnlyCount: listingOnly.size,
    unmatchedMakes: [...unmatchedMakes.values()],
  };
}

/**
 * @param {Map<string, any>} models
 */
function buildMakes(models) {
  /** @type {Map<string, any>} */
  const makes = new Map();
  for (const model of models.values()) {
    const slug = model.makeSlug;
    if (!makes.has(slug)) {
      makes.set(slug, {
        slug,
        name: model.make,
        kinds: new Set(),
        countries: new Set(),
        regions: new Set(),
        markets: new Set(),
        modelCount: 0,
        popularityDecile: null,
      });
    }
    const make = makes.get(slug);
    if (model.kind) make.kinds.add(model.kind);
    for (const c of model.countries ?? []) make.countries.add(c);
    for (const r of model.regions ?? []) make.regions.add(r);
    for (const m of Object.keys(model.markets ?? {})) make.markets.add(m);
    make.modelCount += 1;
    if (model.popularityDecile !== null && model.popularityDecile !== undefined) {
      make.popularityDecile = make.popularityDecile === null ? model.popularityDecile : Math.min(make.popularityDecile, model.popularityDecile);
    }
  }
  return [...makes.values()]
    .map((m) => ({
      slug: m.slug,
      name: m.name,
      kinds: [...m.kinds].sort(),
      countries: [...m.countries].sort(),
      regions: [...m.regions].sort(),
      markets: [...m.markets].sort(),
      modelCount: m.modelCount,
      popularityDecile: m.popularityDecile,
    }))
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  mkdirSync(options.outDir, { recursive: true });

  console.log('Loading taxonomy…');
  const tax = loadTaxonomy(options.rawDir);
  const index = buildTaxonomyIndex([...tax.models.values()]);
  console.log(`✓ taxonomy: ${tax.models.size} models (${tax.totalRows} rows, ${tax.skipped} non-catalog kinds skipped)`);

  console.log('Attaching specs…');
  const specs = attachSpecs(options.rawDir, index, tax.models);
  console.log(`✓ specs: ${specs.matched}/${specs.rows} variants matched (${((specs.matched / Math.max(specs.rows, 1)) * 100).toFixed(1)}%), ${specs.models} models with specs`);

  console.log('Aggregating markets…');
  const marketResult = await aggregateMarkets(options, index, tax.models);

  const models = [...tax.models.values()].sort((a, b) => a.id.localeCompare(b.id));
  const makes = buildMakes(tax.models);

  const modelsWithSpecs = models.filter((m) => m.specs).length;
  const modelsWithPrices = models.filter((m) => m.markets).length;
  const manifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    build: { includeNc: options.includeNc, kinds: CATALOG_KINDS },
    totals: {
      models: models.length,
      makes: makes.length,
      registerModels: models.filter((m) => m.taxonomy === 'register').length,
      marketModels: models.filter((m) => m.taxonomy === 'market').length,
      modelsWithSpecs,
      modelsWithMarkets: modelsWithPrices,
      specVariants: specs.rows,
    },
    sources: [
      {
        id: TAXONOMY_SOURCE.id,
        name: TAXONOMY_SOURCE.name,
        homepage: TAXONOMY_SOURCE.homepage,
        url: TAXONOMY_SOURCE.url,
        revision: TAXONOMY_SOURCE.revision,
        version: TAXONOMY_SOURCE.version,
        licence: TAXONOMY_SOURCE.licence,
        commercialUse: TAXONOMY_SOURCE.commercialUse,
        attribution: TAXONOMY_SOURCE.attribution,
        rows: tax.totalRows,
      },
      {
        id: SPECS_SOURCE.id,
        name: SPECS_SOURCE.name,
        homepage: SPECS_SOURCE.homepage,
        url: SPECS_SOURCE.url,
        revision: SPECS_SOURCE.revision,
        licence: SPECS_SOURCE.licence,
        commercialUse: SPECS_SOURCE.commercialUse,
        attribution: SPECS_SOURCE.attribution,
        rows: specs.rows,
        matched: specs.matched,
        matchRate: round(specs.matched / Math.max(specs.rows, 1), 3),
      },
      ...marketResult.marketReports.map((r) => ({
        id: r.id,
        name: r.name,
        url: r.url,
        revision: r.revision,
        licence: r.licence,
        commercialUse: r.commercialUse,
        rows: r.rows,
        listingsPriced: r.priced,
        matched: r.matched,
        matchRate: r.matchRate,
        usedListings: r.usedListings,
        newListings: r.newListings,
        listingOnlyModels: r.listingOnlyModels,
      })),
    ],
    markets: marketResult.marketReports.map((r) => ({
      id: r.id,
      country: r.country,
      currency: r.currency,
      licence: r.licence,
      commercialUse: r.commercialUse,
      rows: r.rows,
      pricedListings: r.priced,
      matchedListings: r.matched,
      matchRate: r.matchRate,
      usedListings: r.usedListings,
      newListings: r.newListings,
      listingOnlyModels: r.listingOnlyModels,
    })),
  };

  const unmatched = {
    makes: marketResult.unmatchedMakes.sort((a, b) => b.listings - a.listings).slice(0, 200),
  };

  writeFileSync(join(options.outDir, 'models.json'), JSON.stringify(models));
  writeFileSync(join(options.outDir, 'makes.json'), JSON.stringify(makes, null, 1));
  writeFileSync(join(options.outDir, 'unmatched.json'), JSON.stringify(unmatched, null, 1));
  writeFileSync(join(options.outDir, 'manifest.json'), JSON.stringify(manifest, null, 1));

  console.log('\nCatalog written to', options.outDir);
  console.log(JSON.stringify(manifest.totals));
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  await main();
}
