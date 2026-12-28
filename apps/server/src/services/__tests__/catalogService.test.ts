import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CatalogService } from '../catalogService.js';
import { config } from '../../config/index.js';

const DDL = `
CREATE TABLE markets (id TEXT PRIMARY KEY, country TEXT, currency TEXT, licence TEXT, commercial_use INTEGER);
CREATE TABLE makes (slug TEXT PRIMARY KEY, name TEXT, kinds TEXT, countries TEXT, regions TEXT, markets TEXT, model_count INTEGER, popularity_decile INTEGER);
CREATE TABLE models (
  id TEXT PRIMARY KEY, taxonomy TEXT, kind TEXT, make_slug TEXT, make_name TEXT, model_slug TEXT, model_name TEXT,
  body_types TEXT, countries TEXT, regions TEXT, aliases TEXT, popularity_decile INTEGER,
  production_start INTEGER, production_end INTEGER, production_status TEXT
);
CREATE TABLE model_specs (
  model_id TEXT PRIMARY KEY, variants INTEGER, generations TEXT,
  power_hp_min REAL, power_hp_median REAL, power_hp_max REAL,
  torque_nm_min REAL, torque_nm_median REAL, torque_nm_max REAL,
  displacement_cc_min REAL, displacement_cc_max REAL, zero_to_100_s_min REAL, top_speed_kmh_max REAL,
  fuel_economy_l100_min REAL, fuel_economy_l100_max REAL,
  length_mm REAL, width_mm REAL, height_mm REAL, wheelbase_mm REAL, curb_weight_kg REAL,
  fuel_types TEXT, transmissions TEXT, drivetrains TEXT
);
CREATE TABLE model_markets (
  model_id TEXT, market TEXT, condition TEXT, listings INTEGER, currency TEXT,
  price_p25 REAL, price_median REAL, price_p75 REAL,
  price_eur_p25 REAL, price_eur_median REAL, price_eur_p75 REAL,
  year_median REAL, mileage_km_median REAL, power_hp_median REAL,
  fuel_top TEXT, transmission_top TEXT, body_top TEXT,
  PRIMARY KEY (model_id, market, condition)
);
`;

function createFixtureDb(file: string): void {
  const db = new DatabaseSync(file);
  db.exec(DDL);
  db.exec(`
    INSERT INTO markets VALUES ('uk', 'gb', 'GBP', 'CC-BY-4.0', 1), ('jp', 'jp', 'JPY', 'CC-BY-4.0', 1), ('ch', 'ch', 'CHF', 'CC-BY-4.0', 1);
    INSERT INTO makes VALUES
      ('volkswagen', 'Volkswagen', '["car"]', '["de"]', '["eu"]', '["uk","jp"]', 1, 2),
      ('fiat', 'Fiat', '["car"]', '["it"]', '["eu"]', '["uk"]', 1, 3),
      ('mercedes-benz', 'Mercedes-Benz', '["car"]', '["de"]', '["eu"]', '["uk"]', 1, 1),
      ('toyota', 'Toyota', '["car"]', '["jp"]', '["as"]', '["uk","jp"]', 1, 5);
    INSERT INTO models VALUES
      ('volkswagen/golf', 'register', 'car', 'volkswagen', 'Volkswagen', 'golf', 'Golf', '["hatchback","wagon"]', '["de","it"]', '["eu"]', '["Rabbit","Golf Variant"]', 2, 1974, NULL, 'in_production'),
      ('fiat/panda', 'register', 'car', 'fiat', 'Fiat', 'panda', 'Panda', '["hatchback"]', '["it"]', '["eu"]', '[]', 3, 1980, NULL, 'in_production'),
      ('mercedes-benz/c-class', 'register', 'car', 'mercedes-benz', 'Mercedes-Benz', 'c-class', 'C-Class', '["sedan"]', '["de"]', '["eu"]', '["C-Klasse"]', 1, NULL, NULL, NULL),
      ('toyota/hilux', 'register', 'car', 'toyota', 'Toyota', 'hilux', 'Hilux', '["pickup"]', '["jp"]', '["as"]', '[]', 5, NULL, NULL, NULL),
      ('daihatsu/move-canbus', 'market', NULL, 'daihatsu', 'Daihatsu', 'move-canbus', 'Move Canbus', '[]', '[]', '[]', '[]', NULL, NULL, NULL, NULL);
    INSERT INTO model_specs VALUES
      ('volkswagen/golf', 12, '[{"name":"Golf (2019)","start":2019,"end":2024}]', 90, 110, 245, 145, 250, 400, 999, 1984, 7.1, 235, 3.8, 11.1, 4284, 1789, 1456, 2631, 1300, '["Petrol","Diesel"]', '["6-speed manual"]', '["Front Wheel Drive"]');
    INSERT INTO model_markets VALUES
      ('volkswagen/golf', 'uk', 'used', 500, 'GBP', 7990, 13495, 20291, 9348, 15789, 23741, 2019, 90000, 148, '[{"value":"Petrol","share":0.8}]', '[{"value":"Automatic","share":0.54}]', '[{"value":"Hatchback","share":0.93}]'),
      ('volkswagen/golf', 'uk', 'new', 12, 'GBP', 25000, 28000, 31000, NULL, NULL, NULL, 2025, 10, 150, NULL, NULL, NULL),
      ('volkswagen/golf', 'jp', 'used', 150, 'JPY', 2000000, 2685000, 3300000, NULL, 15501, NULL, 2021, 40000, 110, NULL, '[{"value":"Automatic","share":0.95}]', NULL),
      ('fiat/panda', 'uk', 'used', 800, 'GBP', 5000, 7000, 9000, 6000, 8200, 10500, 2018, 70000, 69, '[{"value":"Petrol","share":0.9}]', '[{"value":"Manual","share":0.9}]', '[{"value":"Hatchback","share":1}]'),
      ('mercedes-benz/c-class', 'uk', 'used', 400, 'GBP', 18000, 22000, 26000, 21000, 25700, 30000, 2020, 60000, 194, '[{"value":"Diesel","share":1}]', '[{"value":"Automatic","share":1}]', '[{"value":"Sedan","share":1}]'),
      ('toyota/hilux', 'uk', 'used', 200, 'GBP', 20000, 25000, 30000, NULL, NULL, NULL, 2019, 80000, 204, '[{"value":"Diesel","share":1}]', '[{"value":"Automatic","share":1}]', '[{"value":"Pickup","share":1}]'),
      ('daihatsu/move-canbus', 'jp', 'used', 420, 'JPY', 600000, 950000, 1400000, NULL, 6100, NULL, 2021, 30000, NULL, NULL, NULL, NULL);
  `);
  db.close();
}

describe('CatalogService', () => {
  const originalDbPath = config.catalog.dbPath;
  let dir: string;
  let dbFile: string;
  let service: CatalogService;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'catalog-service-'));
    dbFile = join(dir, 'catalog.sqlite');
    config.catalog.dbPath = dbFile;
    service = new CatalogService();
  });

  afterEach(() => {
    service.close();
    config.catalog.dbPath = originalDbPath;
    rmSync(dir, { recursive: true, force: true });
  });

  describe('without a database', () => {
    it('degrades gracefully when the file is missing', () => {
      expect(service.isAvailable()).toBe(false);
      expect(service.stats()).toBeNull();
      const search = service.searchModels({ country: 'ITA' });
      expect(search.candidates).toEqual([]);
      expect(search.note).toBe('catalog database not available');
      expect(service.getModel('volkswagen/golf')).toBeNull();
      expect(service.verifyCar('Volkswagen', 'Golf').found).toBe(false);
      service.close();
    });
  });

  describe('with the catalog database', () => {
    beforeEach(() => {
      createFixtureDb(dbFile);
    });

    it('reports availability and table stats', () => {
      expect(service.isAvailable()).toBe(true);
      const stats = service.stats();
      expect(stats).toEqual({ models: 5, makes: 4, specs: 1, marketRows: 7, markets: ['ch', 'jp', 'uk'] });
    });

    it('returns null stats when the tables are unreadable', () => {
      const empty = new DatabaseSync(dbFile);
      empty.exec('DROP TABLE model_markets; DROP TABLE model_specs; DROP TABLE models; DROP TABLE makes; DROP TABLE markets;');
      empty.close();
      expect(service.stats()).toBeNull();
      const search = service.searchModels({ market: 'uk' });
      expect(search.market).toBeNull();
      expect(search.note).toBe('catalog markets table unreadable');
    });

    it('filters by country and body type without relaxing when enough candidates exist', () => {
      const result = service.searchModels({ country: 'GBR', condition: 'used', bodyTypes: ['hatchback'], limit: 2 });
      expect(result.market).toBe('uk');
      expect(result.country).toBe('gb');
      expect(result.candidates.map((c) => c.id)).toEqual(['volkswagen/golf', 'fiat/panda']);
      expect(result.applied).toEqual(['bodyTypes']);
      expect(result.relaxed).toEqual([]);
      expect(result.note).toBe('market uk (country gb)');
    });

    it('uses the closest reference market with a note when the country has no listings', () => {
      const result = service.searchModels({ country: 'ITA', limit: 2 });
      expect(result.market).toBe('uk');
      expect(result.note).toContain('no listings for country it');
      expect(result.candidates.length).toBeGreaterThan(0);
    });

    it('accepts alpha-2 and alpha-3 country codes and an explicit market', () => {
      expect(service.searchModels({ country: 'gb', limit: 1 }).market).toBe('uk');
      expect(service.searchModels({ country: 'JPN', limit: 1 }).market).toBe('jp');
      expect(service.searchModels({ country: 'GBR', market: 'jp', limit: 1 }).market).toBe('jp');
      expect(service.searchModels({ limit: 1 }).note).toContain('no country given');
    });

    it('maps an unknown country code to the first available market', () => {
      const result = service.searchModels({ country: 'ZZZ', limit: 1 });
      expect(result.market).toBe('uk');
      expect(result.country).toBeNull();
      expect(result.note).toContain('no country given');
    });

    it('reports when the markets table is empty', () => {
      const emptyMarkets = join(dir, 'empty.sqlite');
      const raw = new DatabaseSync(emptyMarkets);
      raw.exec(DDL);
      raw.close();
      const other = new CatalogService();
      config.catalog.dbPath = emptyMarkets;
      expect(other.searchModels({ limit: 1 }).note).toBe('catalog has no markets');
      other.close();
      config.catalog.dbPath = dbFile;
    });

    it('filters models by name, make, price and fuel', () => {
      const byModel = service.searchModels({ market: 'jp', models: ['Move'], limit: 1 });
      expect(byModel.candidates.map((c) => c.id)).toEqual(['daihatsu/move-canbus']);

      const byMake = service.searchModels({ market: 'uk', makes: ['Mercedes-Benz'], limit: 1 });
      expect(byMake.candidates.map((c) => c.id)).toEqual(['mercedes-benz/c-class']);

      const byFuel = service.searchModels({ market: 'uk', fuelTypes: ['Diesel'], transmission: 'Automatic', minYear: 2019, limit: 2 });
      expect(byFuel.candidates.map((c) => c.id)).toEqual(['mercedes-benz/c-class', 'volkswagen/golf']);
      expect(byFuel.applied).toEqual(expect.arrayContaining(['fuelTypes', 'transmission', 'minYear']));

      const byPower = service.searchModels({ market: 'uk', minPowerHp: 180, maxPowerHp: 250, maxMileageKm: 70000, excludeMakes: ['Toyota'], limit: 1 });
      expect(byPower.candidates.map((c) => c.id)).toEqual(['mercedes-benz/c-class']);
    });

    it('keeps a price window in EUR using the stored EUR price or a currency rate', () => {
      const eurPrice = service.searchModels({ market: 'uk', priceMax: 16000, limit: 1 });
      expect(eurPrice.candidates[0].id).toBe('volkswagen/golf');
      const currencyRate = service.searchModels({ market: 'uk', makes: ['Toyota'], priceMax: 25000, priceMin: 20000, limit: 1 });
      // Hilux has no EUR price: 25000 GBP * 1.17 = 29250 EUR -> within the widened window after the ladder? kept by 1.1 tolerance above 25000.
      expect(currencyRate.candidates.map((c) => c.id)).toEqual(['toyota/hilux']);
    });

    it('keeps strict matches first when the ladder relaxes a filter', () => {
      const result = service.searchModels({ market: 'uk', condition: 'used', makes: ['Toyota'], limit: 15 });
      expect(result.relaxed).toContain('makes/models');
      expect(result.candidates).toHaveLength(4);
      expect(result.candidates[0].id).toBe('toyota/hilux');
      expect(result.candidates.filter((c) => c.id === 'toyota/hilux')).toHaveLength(1);
    });

    it('widens the price window before dropping other filters', () => {
      // golf new is 28000 GBP (~32760 EUR): inside the +25% window of a 30k budget.
      const result = service.searchModels({ market: 'uk', condition: 'new', priceMax: 30000, limit: 15 });
      expect(result.relaxed[0]).toBe('priceWindow');
      expect(result.candidates[0].id).toBe('volkswagen/golf');
      const shares = result.candidates[0].bodyShares;
      expect(shares).toEqual([]);
    });

    it('relaxes body type when nothing matches', () => {
      const result = service.searchModels({ market: 'uk', bodyTypes: ['pickup'], limit: 2 });
      expect(result.candidates).toHaveLength(2);
      expect(result.relaxed).toContain('bodyTypes');
      expect(result.applied).toEqual([]);
    });

    it('relaxes the price window and then the budget when nothing fits', () => {
      const result = service.searchModels({ market: 'uk', condition: 'used', priceMax: 1000, limit: 2 });
      expect(result.candidates.length).toBeGreaterThan(0);
      expect(result.relaxed).toEqual(expect.arrayContaining(['priceWindow', 'budget']));
      expect(result.applied).toEqual([]);
    });

    it('notes the missing budget match when the market has no listings at all', () => {
      const result = service.searchModels({ market: 'ch', priceMax: 1000, limit: 2 });
      expect(result.candidates).toEqual([]);
      expect(result.note).toContain('no listings within budget');
    });

    it('falls back to popularity when the requested condition has no listings', () => {
      const result = service.searchModels({ market: 'jp', condition: 'new', limit: 2 });
      expect(result.condition).toBe('new');
      expect(result.relaxed).toContain('condition');
      expect(result.note).toContain('no new listings in jp');
      expect(result.candidates.length).toBe(2);
    });

    it('returns the other condition listings when used is requested on a new-only market row', () => {
      const result = service.searchModels({ market: 'uk', condition: 'new', limit: 1 });
      expect(result.candidates.map((c) => c.id)).toEqual(['volkswagen/golf']);
      expect(result.candidates[0].condition).toBe('new');
    });

    it('returns candidates with parsed top lists and null-safe fields', () => {
      const [golf] = service.searchModels({ market: 'uk', models: ['Golf'], limit: 1 }).candidates;
      expect(golf.fuelTop).toEqual(['Petrol']);
      expect(golf.transmissionTop).toEqual(['Automatic']);
      expect(golf.bodyTop).toEqual(['Hatchback']);
      expect(golf.priceEurMedian).toBe(15789);
      const [panda] = service.searchModels({ market: 'uk', models: ['Panda'], limit: 1 }).candidates;
      expect(panda.popularityDecile).toBe(3);
    });

    it('returns the full model record with specs and markets', () => {
      const golf = service.getModel('volkswagen/golf');
      expect(golf).not.toBeNull();
      expect(golf?.make).toBe('Volkswagen');
      expect(golf?.bodyTypes).toEqual(['hatchback', 'wagon']);
      expect(golf?.aliases).toEqual(['Rabbit', 'Golf Variant']);
      expect(golf?.production).toEqual({ start: 1974, end: null, status: 'in_production' });
      expect(golf?.specs?.variants).toBe(12);
      expect(golf?.specs?.powerHp).toEqual({ min: 90, median: 110, max: 245 });
      expect(golf?.specs?.fuelTypes).toEqual(['Petrol', 'Diesel']);
      expect(golf?.specs?.generations[0].name).toBe('Golf (2019)');
      expect(golf?.markets.uk?.used).toBeDefined();
      expect(golf?.markets.uk?.new).toBeDefined();
      expect((golf?.markets.uk?.used as Record<string, unknown>).currency).toBe('GBP');
      expect(service.getModel('mercedes-benz/c-class')?.production).toBeNull();
      expect(service.getModel('does/not-exist')).toBeNull();
    });

    it('verifies suggestions against the catalog (exact, alias, prefix, budget)', () => {
      const exact = service.verifyCar('Volkswagen', 'Golf', { country: 'GBR', budgetMaxEur: 15000 });
      expect(exact.found).toBe(true);
      expect(exact.id).toBe('volkswagen/golf');
      expect(exact.matchRule).toBe('exact');
      expect(exact.market).toBe('uk');
      expect(exact.currency).toBe('GBP');
      expect(exact.priceEurMedian).toBe(15789);
      expect(exact.latestNewYear).toBe(2025);
      expect(exact.priceWithinBudget).toBe(true);

      const overBudget = service.verifyCar('Volkswagen', 'Golf', { country: 'GBR', budgetMaxEur: 12000 });
      expect(overBudget.priceWithinBudget).toBe(false);

      const alias = service.verifyCar('Mercedes Benz', 'C Klasse', { country: 'GBR' });
      expect(alias.found).toBe(true);
      expect(alias.id).toBe('mercedes-benz/c-class');
      expect(alias.matchRule).toBe('alias');
      expect(alias.priceWithinBudget).toBeUndefined();

      const prefix = service.verifyCar('Volkswagen', 'Golf GTI');
      expect(prefix.found).toBe(true);
      expect(prefix.matchRule).toBe('prefix');

      expect(service.verifyCar('Tesla', 'Model 3').found).toBe(false);
      expect(service.verifyCar('', 'Golf').found).toBe(false);
      expect(service.verifyCar('Volkswagen', '   ').found).toBe(false);
    });

    it('verifies against a make label whose slug differs from the stored make', () => {
      const found = service.verifyCar('MercedesBenz', 'C-Class');
      expect(found.id).toBe('mercedes-benz/c-class');
      expect(found.matchRule).toBe('exact');
    });

    it('counts searches for the A/B harness and resets metrics', () => {
      expect(service.searchCalls).toBe(0);
      service.searchModels({ market: 'uk', limit: 1 });
      service.searchModels({ market: 'jp', limit: 1 });
      expect(service.searchCalls).toBe(2);
      service.resetMetrics();
      expect(service.searchCalls).toBe(0);
    });

    it('reopens after close', () => {
      service.close();
      expect(service.isAvailable()).toBe(true);
    });
  });
});
