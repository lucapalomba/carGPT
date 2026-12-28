/**
 * Unit tests for the SQLite loader (scripts/catalog/db.mjs).
 * Run with: node --test scripts/catalog/
 */

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadCatalogIntoDb, parseDbArgs, SCHEMA_VERSION } from './db.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/**
 * Write a minimal catalog (models / makes / manifest) into a temp directory.
 */
function fixtureCatalog() {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-db-'));
  const models = [
    {
      id: 'volkswagen/golf',
      taxonomy: 'register',
      kind: 'car',
      make: 'Volkswagen',
      makeSlug: 'volkswagen',
      model: 'Golf',
      modelSlug: 'golf',
      bodyTypes: ['hatchback'],
      countries: ['de', 'it'],
      regions: ['eu'],
      popularityDecile: 2,
      aliases: ['Rabbit'],
      production: { start: 1974, end: null, status: 'in_production' },
      specs: {
        variants: 12,
        generations: [{ name: 'Golf (2019)', start: 2019, end: 2024 }],
        powerHp: { min: 90, median: 150, max: 245 },
        torqueNm: { min: 145, median: 250, max: 400 },
        displacementCc: { min: 999, max: 1984 },
        zeroTo100S: { min: 7.1 },
        topSpeedKmh: { max: 235 },
        fuelEconomyL100: { min: 3.8, max: 11.1 },
        dimensions: { lengthMm: 4284, widthMm: 1789, heightMm: 1456, wheelbaseMm: 2631, curbWeightKg: 1300 },
        fuelTypes: ['Petrol', 'Diesel'],
        transmissions: ['6-speed manual'],
        drivetrains: ['Front Wheel Drive'],
      },
      markets: {
        uk: {
          used: {
            listings: 10224,
            price: { currency: 'GBP', p25: 7990, median: 13495, p75: 20291 },
            priceEur: { p25: 9348, median: 15789, p75: 23741 },
            yearMedian: 2019,
            mileageKmMedian: 89843,
            powerHpMedian: 148,
            fuelTop: [{ value: 'Petrol', share: 0.61 }],
            transmissionTop: [{ value: 'Automatic', share: 0.54 }],
            bodyTop: [{ value: 'Hatchback', share: 0.93 }],
          },
          new: { listings: 1, price: { currency: 'GBP', p25: null, median: 46515, p75: null } },
        },
      },
    },
    {
      id: 'daihatsu/move-canbus',
      taxonomy: 'market',
      kind: null,
      make: 'Daihatsu',
      makeSlug: 'daihatsu',
      model: 'Move Canbus',
      modelSlug: 'move-canbus',
      bodyTypes: [],
      countries: [],
      regions: [],
      popularityDecile: null,
      aliases: [],
      markets: {
        jp: {
          used: {
            listings: 7207,
            price: { currency: 'JPY', p25: 400000, median: 950000, p75: 1500000 },
            priceEur: { p25: null, median: 6100, p75: null },
          },
        },
      },
    },
  ];
  const makes = [
    { slug: 'volkswagen', name: 'Volkswagen', kinds: ['car'], countries: ['de', 'it'], regions: ['eu'], markets: ['uk'], modelCount: 1, popularityDecile: 2 },
    { slug: 'daihatsu', name: 'Daihatsu', kinds: [], countries: [], regions: [], markets: ['jp'], modelCount: 1, popularityDecile: null },
  ];
  const manifest = {
    schemaVersion: 1,
    generatedAt: '2026-01-01T00:00:00.000Z',
    build: { includeNc: false, kinds: ['car', 'van', 'truck'] },
    totals: { models: 2, makes: 2 },
    sources: [
      {
        id: 'vehiclesdb',
        name: 'VehiclesDB',
        homepage: 'https://vehiclesdb.com',
        url: 'https://example.test/vehicles.csv',
        revision: 'abc123',
        version: '2026.12.2',
        licence: 'CC-BY-4.0',
        commercialUse: true,
        attribution: 'Vehicle data by VehiclesDB',
        rows: 16453,
      },
    ],
    markets: [
      {
        id: 'uk',
        country: 'gb',
        currency: 'GBP',
        licence: 'CC-BY-4.0',
        commercialUse: true,
        rows: 479975,
        pricedListings: 479946,
        matchedListings: 471850,
        matchRate: 0.983,
        usedListings: 464358,
        newListings: 15588,
        listingOnlyModels: 175,
      },
    ],
  };
  writeFileSync(join(dir, 'models.json'), JSON.stringify(models));
  writeFileSync(join(dir, 'makes.json'), JSON.stringify(makes));
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
  return dir;
}

test('parseDbArgs defaults next to the catalog and honours overrides', () => {
  const defaults = parseDbArgs([]);
  assert.equal(defaults.catalogDir, join(ROOT, 'apps', 'server', 'data', 'catalog'));
  assert.equal(defaults.outFile, join(defaults.catalogDir, 'catalog.sqlite'));

  const custom = parseDbArgs(['--catalog=/tmp/catalog', '--out=/tmp/catalog/x.sqlite']);
  assert.ok(custom.catalogDir.endsWith('catalog'));
  assert.ok(custom.outFile.endsWith('x.sqlite'));
});

test('loadCatalogIntoDb fails clearly when the catalog has not been built', () => {
  const empty = mkdtempSync(join(tmpdir(), 'catalog-empty-'));
  try {
    assert.throws(() => loadCatalogIntoDb(empty, join(empty, 'catalog.sqlite')), /run "npm run catalog:build" first/);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

test('loadCatalogIntoDb writes models, specs, market aggregates and metadata', () => {
  const dir = fixtureCatalog();
  const outFile = join(dir, 'catalog.sqlite');
  try {
    const stats = loadCatalogIntoDb(dir, outFile);
    assert.equal(stats.models, 2);
    assert.equal(stats.makes, 2);
    assert.equal(stats.specRows, 1);
    assert.equal(stats.marketRows, 3);
    assert.equal(stats.sources, 1);
    assert.ok(stats.bytes > 0);
    assert.equal(existsSync(`${outFile}.tmp`), false, 'temporary file must be renamed away');

    const db = new DatabaseSync(outFile, { readOnly: true });
    try {
      const meta = Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value]));
      assert.equal(meta.schemaVersion, SCHEMA_VERSION);
      assert.equal(meta.catalogGeneratedAt, '2026-01-01T00:00:00.000Z');
      assert.equal(meta.includeNc, 'false');

      const source = db.prepare('SELECT * FROM sources WHERE id = ?').get('vehiclesdb');
      assert.equal(source.licence, 'CC-BY-4.0');
      assert.equal(source.commercial_use, 1);

      const market = db.prepare('SELECT * FROM markets WHERE id = ?').get('uk');
      assert.equal(market.match_rate, 0.983);
      assert.equal(market.used_listings, 464358);

      const make = db.prepare('SELECT * FROM makes WHERE slug = ?').get('volkswagen');
      assert.deepEqual(JSON.parse(make.countries), ['de', 'it']);
      assert.equal(make.model_count, 1);

      const model = db.prepare('SELECT * FROM models WHERE id = ?').get('volkswagen/golf');
      assert.equal(model.taxonomy, 'register');
      assert.equal(model.production_start, 1974);
      assert.equal(model.production_end, null);
      assert.deepEqual(JSON.parse(model.aliases), ['Rabbit']);

      const specs = db.prepare('SELECT * FROM model_specs WHERE model_id = ?').get('volkswagen/golf');
      assert.equal(specs.variants, 12);
      assert.equal(specs.power_hp_median, 150);
      assert.equal(specs.curb_weight_kg, 1300);
      assert.deepEqual(JSON.parse(specs.fuel_types), ['Petrol', 'Diesel']);

      const listingOnly = db.prepare('SELECT * FROM models WHERE id = ?').get('daihatsu/move-canbus');
      assert.equal(listingOnly.taxonomy, 'market');
      assert.equal(listingOnly.kind, null);

      // Join: median used UK price per model, cheapest first.
      const ranked = db
        .prepare(
          `SELECT m.id, mm.price_median FROM models m
           JOIN model_markets mm ON mm.model_id = m.id
           WHERE mm.market = 'uk' AND mm.condition = 'used'
           ORDER BY mm.price_median`,
        )
        .all();
      assert.deepEqual(
        ranked.map((r) => [r.id, r.price_median]),
        [['volkswagen/golf', 13495]],
      );

      const jp = db.prepare("SELECT * FROM model_markets WHERE model_id = 'daihatsu/move-canbus'").get();
      assert.equal(jp.currency, 'JPY');
      assert.equal(jp.price_eur_median, 6100);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('loadCatalogIntoDb rebuilds an existing database cleanly', () => {
  const dir = fixtureCatalog();
  const outFile = join(dir, 'catalog.sqlite');
  try {
    loadCatalogIntoDb(dir, outFile);
    const stats = loadCatalogIntoDb(dir, outFile);
    assert.equal(stats.models, 2);
    const db = new DatabaseSync(outFile, { readOnly: true });
    try {
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM models').get().n, 2);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
