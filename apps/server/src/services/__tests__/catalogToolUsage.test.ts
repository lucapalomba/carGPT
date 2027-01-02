import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CatalogService } from '../catalogService.js';
import { OllamaService } from '../ollamaService.js';
import { PromptService } from '../promptService.js';
import { SuggestionService } from '../ai/suggestionService.js';
import { config } from '../../config/index.js';
import logger from '../../utils/logger.js';

/**
 * End-to-end regression for the catalog tool arm: instead of mocking
 * CatalogService, this wires the real SuggestionService + OllamaService +
 * CatalogService against a temporary SQLite database and stubs only the Ollama
 * HTTP transport. It proves that a `search_catalog` tool call issued by the
 * suggestion model really queries the local dataset and that the returned rows
 * are fed back to the model before the final structured answer.
 */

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
    INSERT INTO markets VALUES ('uk', 'gb', 'GBP', 'CC-BY-4.0', 1);
    INSERT INTO makes VALUES
      ('volkswagen', 'Volkswagen', '["car"]', '["de"]', '["eu"]', '["uk"]', 1, 2),
      ('mercedes-benz', 'Mercedes-Benz', '["car"]', '["de"]', '["eu"]', '["uk"]', 1, 1);
    INSERT INTO models VALUES
      ('volkswagen/golf', 'register', 'car', 'volkswagen', 'Volkswagen', 'golf', 'Golf', '["hatchback","wagon"]', '["de","it"]', '["eu"]', '["Rabbit"]', 2, 1974, NULL, 'in_production'),
      ('mercedes-benz/c-class', 'register', 'car', 'mercedes-benz', 'Mercedes-Benz', 'c-class', 'C-Class', '["sedan"]', '["de","it"]', '["eu"]', '["C-Klasse"]', 1, NULL, NULL, NULL);
    INSERT INTO model_specs VALUES
      ('volkswagen/golf', 12, '[]', 90, 110, 245, 145, 250, 400, 999, 1984, 7.1, 235, 3.8, 11.1, 4284, 1789, 1456, 2631, 1300, '["Petrol","Diesel"]', '["6-speed manual"]', '["Front Wheel Drive"]');
    INSERT INTO model_markets VALUES
      ('volkswagen/golf', 'uk', 'used', 500, 'GBP', 7990, 13495, 20291, 9348, 15789, 23741, 2019, 90000, 148, '[{"value":"Petrol","share":0.8}]', '[{"value":"Automatic","share":0.54}]', '[{"value":"Hatchback","share":0.93}]'),
      ('mercedes-benz/c-class', 'uk', 'used', 400, 'GBP', 18000, 22000, 26000, 21000, 25700, 30000, 2020, 60000, 194, '[{"value":"Diesel","share":1}]', '[{"value":"Automatic","share":1}]', '[{"value":"Sedan","share":1}]');
  `);
  db.close();
}

const okJson = (body: unknown) => ({
  ok: true,
  status: 200,
  statusText: 'OK',
  json: async () => body,
  text: async () => JSON.stringify(body)
});

describe('catalog tool usage (real SQLite + Ollama tool loop)', () => {
  const originalMode = config.catalog.mode;
  const originalDbPath = config.catalog.dbPath;
  const originalCloudEnabled = config.ollama.cloudEnabled;
  let dir: string;
  let catalogService: CatalogService;
  let ollamaService: OllamaService;

  beforeEach(() => {
    vi.clearAllMocks();
    dir = mkdtempSync(join(tmpdir(), 'catalog-usage-'));
    const dbFile = join(dir, 'catalog.sqlite');
    createFixtureDb(dbFile);
    config.catalog.dbPath = dbFile;
    config.catalog.mode = 'tool';
    config.ollama.cloudEnabled = false;
    vi.spyOn(logger, 'info').mockImplementation(() => logger);
    vi.spyOn(logger, 'warn').mockImplementation(() => logger);
    vi.spyOn(logger, 'error').mockImplementation(() => logger);
    vi.spyOn(logger, 'debug').mockImplementation(() => logger);
    catalogService = new CatalogService();
    ollamaService = new OllamaService();
  });

  afterEach(() => {
    ollamaService?.closeConnections();
    catalogService?.close();
    config.catalog.mode = originalMode;
    config.catalog.dbPath = originalDbPath;
    config.ollama.cloudEnabled = originalCloudEnabled;
    if (dir) rmSync(dir, { recursive: true, force: true });
    vi.unstubAllGlobals();
  });

  it('queries the catalog database on a search_catalog tool call and feeds the rows back to the model', async () => {
    const fetchMock = vi.fn()
      // Round 1: the model requests the catalog tool.
      .mockResolvedValueOnce(okJson({
        message: {
          role: 'assistant',
          content: '',
          tool_calls: [{
            function: {
              name: 'search_catalog',
              arguments: { country: 'ITA', priceMax: 25000, bodyTypes: ['hatchback'] }
            }
          }]
        },
        eval_count: 1,
        prompt_eval_count: 1
      }) as any)
      // Round 2: the model stops calling tools.
      .mockResolvedValueOnce(okJson({
        message: { role: 'assistant', content: '' },
        eval_count: 1,
        prompt_eval_count: 1
      }) as any)
      // Final structured call: answer grounded in the returned candidate.
      .mockResolvedValueOnce(okJson({
        message: {
          content: JSON.stringify({
            analysis: 'Volkswagen Golf fits the budget and the hatchback body.',
            choices: [{
              make: 'Volkswagen',
              model: 'Golf',
              year: 2019,
              configuration: 'Hatchback',
              precise_model: 'Volkswagen Golf',
              pinned: false,
              constraints_satisfaction: {},
              percentage: '91%'
            }],
            pinned_cars: []
          })
        },
        eval_count: 5,
        prompt_eval_count: 3
      }) as any);
    vi.stubGlobal('fetch', fetchMock);

    const suggestionService = new SuggestionService(ollamaService, new PromptService(), catalogService);
    const spanEnd = vi.fn();
    const trace = { id: 'trace-1', span: () => ({ end: spanEnd, update: vi.fn() }) };

    const result = await suggestionService.getCarSuggestions(
      { user_country: 'ITA', primary_constraints: { budget: '25000 EUR' } },
      'Cerco una berlina compatta familiare',
      '',
      trace
    );

    // The tool really hit the SQLite catalog, not a stub.
    expect(catalogService.searchCalls).toBe(1);
    // SuggestionService normalizes the percentage string returned by the model.
    expect(result.choices[0]).toEqual(expect.objectContaining({ make: 'Volkswagen', model: 'Golf', percentage: 91 }));
    expect(spanEnd).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        catalogMode: 'tool',
        catalogAvailable: true,
        catalogToolCalls: 1
      })
    }));

    expect(fetchMock).toHaveBeenCalledTimes(3);

    // First chat request advertises the search_catalog tool.
    const toolRequestBody = JSON.parse((fetchMock.mock.calls[0][1] as any).body);
    expect(toolRequestBody.tools?.[0]?.function?.name).toBe('search_catalog');

    // Final structured request contains the actual rows read from SQLite.
    const finalRequestBody = JSON.parse((fetchMock.mock.calls[2][1] as any).body);
    const toolMessage = finalRequestBody.messages.find((m: any) => m.role === 'tool');
    expect(toolMessage).toBeDefined();
    const toolContent = JSON.parse(toolMessage.content);
    // The fixture only has the 'uk' market, so ITA falls back to it as reference market.
    expect(toolContent.market).toBe('uk');
    // The fallback ladder ran because fewer than 15 candidates match strictly.
    expect(toolContent.relaxed).toEqual(expect.arrayContaining(['bodyTypes', 'budget']));
    // Strict matches stay first even though Mercedes has a better popularity decile.
    expect(toolContent.candidates[0]).toEqual(expect.objectContaining({
      id: 'volkswagen/golf',
      make: 'Volkswagen',
      model: 'Golf',
      price: 13495,
      priceEur: 15789,
      year: 2019,
      listings: 500,
      currency: 'GBP'
    }));
    expect(finalRequestBody.messages.some((m: any) =>
      typeof m.content === 'string' && m.content.includes('Produce the final answer now')
    )).toBe(true);
  });

  it('never exposes the tool or touches the database when mode is off', async () => {
    config.catalog.mode = 'off';
    const isAvailableSpy = vi.spyOn(catalogService, 'isAvailable');
    const fetchMock = vi.fn().mockResolvedValueOnce(okJson({
      message: {
        content: JSON.stringify({ analysis: 'From model knowledge', choices: [], pinned_cars: [] })
      },
      eval_count: 1,
      prompt_eval_count: 1
    }) as any);
    vi.stubGlobal('fetch', fetchMock);

    const suggestionService = new SuggestionService(ollamaService, new PromptService(), catalogService);
    const spanEnd = vi.fn();
    await suggestionService.getCarSuggestions({ user_country: 'ITA' }, 'family car', '', {
      id: 'trace-2',
      span: () => ({ end: spanEnd, update: vi.fn() })
    });

    expect(catalogService.searchCalls).toBe(0);
    expect(isAvailableSpy).not.toHaveBeenCalled();
    expect((catalogService as any).openAttempted).toBe(false);
    expect(spanEnd).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        catalogMode: 'off',
        catalogAvailable: false,
        catalogToolCalls: 0
      })
    }));
    const requestBody = JSON.parse((fetchMock.mock.calls[0][1] as any).body);
    expect(requestBody.tools).toBeUndefined();
    expect(requestBody.format).toBeDefined();
  });
});
