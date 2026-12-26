#!/usr/bin/env node

/**
 * Load the built world car catalog (models.json / makes.json / manifest.json)
 * into a SQLite database — the queryable form the server can use.
 *
 * Why SQLite: Node 24 ships `node:sqlite` (no native dependency, no extra
 * service), the catalog is read-mostly, and the file is a single local
 * artifact the server can open read-only. The database is generated output:
 * it is git-ignored and rebuilt with `npm run catalog:db`.
 *
 * Usage:
 *   node scripts/catalog/db.mjs [--catalog=<dir>] [--out=<file>]
 */

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SCHEMA_VERSION = '1';

/**
 * @param {string[]} argv
 * @returns {{catalogDir: string, outFile: string}}
 */
export function parseDbArgs(argv) {
  const catalogArg = argv.find((a) => a.startsWith('--catalog='));
  const outArg = argv.find((a) => a.startsWith('--out='));
  const catalogDir = resolve(catalogArg ? catalogArg.slice('--catalog='.length) : join(ROOT, 'apps', 'server', 'data', 'catalog'));
  const outFile = resolve(outArg ? outArg.slice('--out='.length) : join(catalogDir, 'catalog.sqlite'));
  return { catalogDir, outFile };
}

const DDL = `
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  homepage TEXT,
  url TEXT NOT NULL,
  revision TEXT,
  version TEXT,
  licence TEXT,
  commercial_use INTEGER NOT NULL,
  attribution TEXT,
  rows INTEGER,
  matched INTEGER,
  match_rate REAL,
  listings_priced INTEGER,
  used_listings INTEGER,
  new_listings INTEGER,
  listing_only_models INTEGER
);
CREATE TABLE markets (
  id TEXT PRIMARY KEY,
  country TEXT,
  currency TEXT,
  licence TEXT,
  commercial_use INTEGER NOT NULL,
  rows INTEGER,
  priced_listings INTEGER,
  matched_listings INTEGER,
  match_rate REAL,
  used_listings INTEGER,
  new_listings INTEGER,
  listing_only_models INTEGER
);
CREATE TABLE makes (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kinds TEXT NOT NULL,
  countries TEXT NOT NULL,
  regions TEXT NOT NULL,
  markets TEXT NOT NULL,
  model_count INTEGER NOT NULL,
  popularity_decile INTEGER
);
CREATE TABLE models (
  id TEXT PRIMARY KEY,
  taxonomy TEXT NOT NULL,
  kind TEXT,
  make_slug TEXT NOT NULL,
  make_name TEXT NOT NULL,
  model_slug TEXT NOT NULL,
  model_name TEXT NOT NULL,
  body_types TEXT NOT NULL,
  countries TEXT NOT NULL,
  regions TEXT NOT NULL,
  aliases TEXT NOT NULL,
  popularity_decile INTEGER,
  production_start INTEGER,
  production_end INTEGER,
  production_status TEXT
);
CREATE TABLE model_specs (
  model_id TEXT PRIMARY KEY REFERENCES models(id),
  variants INTEGER NOT NULL,
  generations TEXT NOT NULL,
  power_hp_min REAL,
  power_hp_median REAL,
  power_hp_max REAL,
  torque_nm_min REAL,
  torque_nm_median REAL,
  torque_nm_max REAL,
  displacement_cc_min REAL,
  displacement_cc_max REAL,
  zero_to_100_s_min REAL,
  top_speed_kmh_max REAL,
  fuel_economy_l100_min REAL,
  fuel_economy_l100_max REAL,
  length_mm REAL,
  width_mm REAL,
  height_mm REAL,
  wheelbase_mm REAL,
  curb_weight_kg REAL,
  fuel_types TEXT NOT NULL,
  transmissions TEXT NOT NULL,
  drivetrains TEXT NOT NULL
);
CREATE TABLE model_markets (
  model_id TEXT NOT NULL REFERENCES models(id),
  market TEXT NOT NULL,
  condition TEXT NOT NULL,
  listings INTEGER NOT NULL,
  currency TEXT NOT NULL,
  price_p25 REAL,
  price_median REAL,
  price_p75 REAL,
  price_eur_p25 REAL,
  price_eur_median REAL,
  price_eur_p75 REAL,
  year_median REAL,
  mileage_km_median REAL,
  power_hp_median REAL,
  fuel_top TEXT,
  transmission_top TEXT,
  body_top TEXT,
  PRIMARY KEY (model_id, market, condition)
);
CREATE INDEX idx_models_make ON models(make_slug);
CREATE INDEX idx_models_kind ON models(kind);
CREATE INDEX idx_models_popularity ON models(popularity_decile);
CREATE INDEX idx_model_markets_market ON model_markets(market, condition, price_median);
CREATE INDEX idx_model_markets_model ON model_markets(model_id);
`;

/**
 * @param {unknown} value
 * @returns {string}
 */
function toJson(value) {
  return JSON.stringify(value ?? null);
}

/**
 * @param {unknown} value
 * @returns {number|null}
 */
function orNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Populate a fresh SQLite file from the built catalog JSON files.
 * Writes to a temporary sibling file and renames it at the end so a process
 * reading the old database never sees a half-written one.
 *
 * @param {string} catalogDir
 * @param {string} outFile
 * @returns {{models: number, makes: number, specRows: number, marketRows: number, sources: number, bytes: number}}
 */
export function loadCatalogIntoDb(catalogDir, outFile) {
  const modelsPath = join(catalogDir, 'models.json');
  const makesPath = join(catalogDir, 'makes.json');
  const manifestPath = join(catalogDir, 'manifest.json');
  for (const file of [modelsPath, makesPath, manifestPath]) {
    if (!existsSync(file)) {
      throw new Error(`Missing ${file} — run "npm run catalog:build" first`);
    }
  }

  const models = JSON.parse(readFileSync(modelsPath, 'utf8'));
  const makes = JSON.parse(readFileSync(makesPath, 'utf8'));
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

  mkdirSync(dirname(outFile), { recursive: true });
  const tmpFile = `${outFile}.tmp`;
  rmSync(tmpFile, { force: true });

  let specRows = 0;
  let marketRows = 0;
  const db = new DatabaseSync(tmpFile);
  try {
    db.exec('PRAGMA journal_mode = OFF');
    db.exec('PRAGMA synchronous = OFF');
    db.exec(DDL);

    const insertMeta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
    insertMeta.run('schemaVersion', SCHEMA_VERSION);
    insertMeta.run('catalogSchemaVersion', String(manifest.schemaVersion ?? ''));
    insertMeta.run('catalogGeneratedAt', String(manifest.generatedAt ?? ''));
    insertMeta.run('loadedAt', new Date().toISOString());
    insertMeta.run('includeNc', String(Boolean(manifest.build?.includeNc)));

    const insertSource = db.prepare(`INSERT INTO sources (id, name, homepage, url, revision, version, licence, commercial_use,
      attribution, rows, matched, match_rate, listings_priced, used_listings, new_listings, listing_only_models)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

    const insertMarket = db.prepare(`INSERT INTO markets (id, country, currency, licence, commercial_use, rows,
      priced_listings, matched_listings, match_rate, used_listings, new_listings, listing_only_models)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

    const insertMake = db.prepare(`INSERT INTO makes (slug, name, kinds, countries, regions, markets, model_count, popularity_decile)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);

    const insertModel = db.prepare(`INSERT INTO models (id, taxonomy, kind, make_slug, make_name, model_slug, model_name,
      body_types, countries, regions, aliases, popularity_decile, production_start, production_end, production_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

    const insertSpecs = db.prepare(`INSERT INTO model_specs (model_id, variants, generations,
      power_hp_min, power_hp_median, power_hp_max, torque_nm_min, torque_nm_median, torque_nm_max,
      displacement_cc_min, displacement_cc_max, zero_to_100_s_min, top_speed_kmh_max,
      fuel_economy_l100_min, fuel_economy_l100_max, length_mm, width_mm, height_mm, wheelbase_mm, curb_weight_kg,
      fuel_types, transmissions, drivetrains)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

    const insertModelMarket = db.prepare(`INSERT INTO model_markets (model_id, market, condition, listings, currency,
      price_p25, price_median, price_p75, price_eur_p25, price_eur_median, price_eur_p75,
      year_median, mileage_km_median, power_hp_median, fuel_top, transmission_top, body_top)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

    db.exec('BEGIN');

    for (const source of manifest.sources ?? []) {
      insertSource.run(
        source.id,
        source.name,
        source.homepage ?? null,
        source.url,
        source.revision ?? null,
        source.version ?? null,
        source.licence ?? null,
        source.commercialUse ? 1 : 0,
        source.attribution ?? null,
        source.rows ?? null,
        source.matched ?? null,
        orNull(source.matchRate),
        source.listingsPriced ?? null,
        source.usedListings ?? null,
        source.newListings ?? null,
        source.listingOnlyModels ?? null,
      );
    }

    for (const market of manifest.markets ?? []) {
      insertMarket.run(
        market.id,
        market.country ?? null,
        market.currency ?? null,
        market.licence ?? null,
        market.commercialUse ? 1 : 0,
        market.rows ?? null,
        market.pricedListings ?? null,
        market.matchedListings ?? null,
        orNull(market.matchRate),
        market.usedListings ?? null,
        market.newListings ?? null,
        market.listingOnlyModels ?? null,
      );
    }

    for (const make of makes) {
      insertMake.run(
        make.slug,
        make.name,
        toJson(make.kinds),
        toJson(make.countries),
        toJson(make.regions),
        toJson(make.markets),
        make.modelCount ?? 0,
        orNull(make.popularityDecile),
      );
    }

    for (const model of models) {
      insertModel.run(
        model.id,
        model.taxonomy,
        model.kind ?? null,
        model.makeSlug,
        model.make,
        model.modelSlug,
        model.model,
        toJson(model.bodyTypes),
        toJson(model.countries),
        toJson(model.regions),
        toJson(model.aliases),
        orNull(model.popularityDecile),
        orNull(model.production?.start ?? null),
        orNull(model.production?.end ?? null),
        model.production?.status ?? null,
      );

      if (model.specs) {
        const s = model.specs;
        insertSpecs.run(
          model.id,
          s.variants ?? 0,
          toJson(s.generations ?? []),
          orNull(s.powerHp?.min),
          orNull(s.powerHp?.median),
          orNull(s.powerHp?.max),
          orNull(s.torqueNm?.min),
          orNull(s.torqueNm?.median),
          orNull(s.torqueNm?.max),
          orNull(s.displacementCc?.min),
          orNull(s.displacementCc?.max),
          orNull(s.zeroTo100S?.min),
          orNull(s.topSpeedKmh?.max),
          orNull(s.fuelEconomyL100?.min),
          orNull(s.fuelEconomyL100?.max),
          orNull(s.dimensions?.lengthMm),
          orNull(s.dimensions?.widthMm),
          orNull(s.dimensions?.heightMm),
          orNull(s.dimensions?.wheelbaseMm),
          orNull(s.dimensions?.curbWeightKg),
          toJson(s.fuelTypes ?? []),
          toJson(s.transmissions ?? []),
          toJson(s.drivetrains ?? []),
        );
        specRows += 1;
      }

      for (const [market, conditions] of Object.entries(model.markets ?? {})) {
        for (const [condition, stats] of Object.entries(conditions ?? {})) {
          insertModelMarket.run(
            model.id,
            market,
            condition,
            stats.listings ?? 0,
            stats.price?.currency ?? '',
            orNull(stats.price?.p25),
            orNull(stats.price?.median),
            orNull(stats.price?.p75),
            orNull(stats.priceEur?.p25),
            orNull(stats.priceEur?.median),
            orNull(stats.priceEur?.p75),
            orNull(stats.yearMedian),
            orNull(stats.mileageKmMedian),
            orNull(stats.powerHpMedian),
            stats.fuelTop ? toJson(stats.fuelTop) : null,
            stats.transmissionTop ? toJson(stats.transmissionTop) : null,
            stats.bodyTop ? toJson(stats.bodyTop) : null,
          );
          marketRows += 1;
        }
      }
    }

    db.exec('COMMIT');
  } catch (error) {
    db.close();
    rmSync(tmpFile, { force: true });
    throw error;
  }
  db.close();

  renameSync(tmpFile, outFile);

  return {
    models: models.length,
    makes: makes.length,
    specRows,
    marketRows,
    sources: (manifest.sources ?? []).length,
    bytes: statSync(outFile).size,
  };
}

async function main() {
  const options = parseDbArgs(process.argv.slice(2));
  try {
    const stats = loadCatalogIntoDb(options.catalogDir, options.outFile);
    console.log(`✓ SQLite catalog → ${options.outFile} (${(stats.bytes / 1e6).toFixed(2)} MB)`);
    console.log(`  models=${stats.models} makes=${stats.makes} specs=${stats.specRows} model_markets=${stats.marketRows} sources=${stats.sources}`);
  } catch (error) {
    console.error(`✗ ${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  await main();
}
