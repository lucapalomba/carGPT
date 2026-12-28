import { describe, it, expect } from 'vitest';
import {
  CATALOG_TOOL,
  CATALOG_TOOL_NAME,
  CatalogToolArgsSchema,
  canonicalBodyTypes,
  canonicalFuelValues,
  compactCandidate,
  constraintsFromText,
  filtersFromIntent,
  formatCatalogContext,
  normalizeCatalogText,
  sanitizeToolArgs,
  slugifyCatalogMake,
  toolResultPayload
} from '../catalogFilters.js';
import type { CatalogCandidate, CatalogSearchResult } from '../../services/catalogService.js';

describe('catalogFilters', () => {
  describe('normalization helpers', () => {
    it('normalizes text for lookups', () => {
      expect(normalizeCatalogText('Škoda Octavia')).toBe('skodaoctavia');
      expect(normalizeCatalogText('Citroën C5')).toBe('citroenc5');
      expect(normalizeCatalogText('Straße')).toBe('strasse');
      expect(normalizeCatalogText(null)).toBe('');
      expect(normalizeCatalogText(undefined)).toBe('');
    });

    it('slugifies makes like the catalog build', () => {
      expect(slugifyCatalogMake('Alfa Romeo')).toBe('alfa-romeo');
      expect(slugifyCatalogMake('Škoda')).toBe('skoda');
      expect(slugifyCatalogMake('Mercedes-Benz')).toBe('mercedes-benz');
      expect(slugifyCatalogMake('')).toBe('');
    });
  });

  describe('filtersFromIntent', () => {
    it('returns empty filters for a missing intent', () => {
      expect(filtersFromIntent(null)).toEqual({});
      expect(filtersFromIntent(undefined)).toEqual({});
    });

    it('maps country and budget deterministically', () => {
      const filters = filtersFromIntent({
        user_country: 'ITA',
        primary_focus: 'reliability',
        constraints: { budget: '25000 - 35000 EUR' }
      });
      expect(filters.country).toBe('ITA');
      expect(filters.priceMax).toBe(35000);
    });

    it('maps family needs to body types and detects electric', () => {
      const filters = filtersFromIntent({
        user_country: 'ITA',
        primary_focus: 'family car reliability',
        constraints: { must_have: ['electric', 'spacious'] }
      });
      expect(filters.bodyTypes).toEqual(expect.arrayContaining(['suv', 'wagon', 'mpv', 'van']));
      expect(filters.fuelTypes).toEqual(['Electric']);
    });

    it('detects hybrid, diesel, automatic, sport and power hints', () => {
      const hybrid = filtersFromIntent({
        user_country: 'GBR',
        primary_focus: 'weekend sports car',
        constraints: { must_have: ['at least 350 hp', 'hybrid', 'automatic'], preferred: ['used'] }
      });
      expect(hybrid.bodyTypes).toEqual(['coupe', 'convertible']);
      expect(hybrid.fuelTypes).toEqual(['Hybrid', 'Plug-in Hybrid']);
      expect(hybrid.transmission).toBe('Automatic');
      expect(hybrid.minPowerHp).toBe(350);
      expect(hybrid.condition).toBe('used');

      const diesel = filtersFromIntent({
        user_country: 'ITA',
        primary_focus: 'first car economical',
        constraints: { must_have: ['diesel', 'compact'] }
      });
      expect(diesel.fuelTypes).toEqual(['Diesel']);
      expect(diesel.bodyTypes).toEqual(expect.arrayContaining(['hatchback', 'city car']));
    });

    it('detects new-car wording in Italian and English', () => {
      expect(constraintsFromText("Cerco un'auto elettrica nuova, un modello appena uscito nel 2025").condition).toBe('new');
      expect(constraintsFromText('Un modello nuovo 2026 a benzina, economico').condition).toBe('new');
      expect(constraintsFromText('I want the latest 2025 small SUV hybrid, new car').condition).toBe('new');
      expect(constraintsFromText("Cerco un'auto usata economica").condition).toBe('used');
    });

    it('flags new condition when asked', () => {
      const filters = filtersFromIntent({
        user_country: 'ITA',
        primary_focus: 'new car for the city',
        constraints: { must_have: ['city'] }
      });
      expect(filters.condition).toBe('new');
    });
  });

  describe('tool argument helpers', () => {
    it('folds body synonyms onto catalog tokens', () => {
      expect(canonicalBodyTypes(['Station Wagon', 'Crossover', 'SUV', 'mpv', 'sports'])).toEqual(['wagon', 'suv', 'mpv', 'sports']);
      expect(canonicalBodyTypes(['hatchback', 'hatchback'])).toEqual(['hatchback']);
      expect(canonicalBodyTypes([])).toBeUndefined();
      expect(canonicalBodyTypes(undefined)).toBeUndefined();
    });

    it('folds fuel synonyms onto catalog labels', () => {
      expect(canonicalFuelValues(['gasoline', 'EV', 'phev', 'diesel'])).toEqual(['Petrol', 'Electric', 'Plug-in Hybrid', 'Diesel']);
      expect(canonicalFuelValues(undefined)).toBeUndefined();
    });

    it('strips empty tool arguments and coerces numeric strings', () => {
      const cleaned = sanitizeToolArgs({
        country: 'ITA',
        market: '',
        priceMax: '25000',
        priceMin: 0,
        makes: [],
        fuelTypes: [null, ''],
        maxPowerHp: null,
        limit: ' 10 ',
        transmission: 'Automatic'
      });
      expect(cleaned).toEqual({
        country: 'ITA',
        priceMax: 25000,
        priceMin: 0,
        limit: 10,
        transmission: 'Automatic'
      });
      expect(CatalogToolArgsSchema.safeParse(cleaned).success).toBe(true);
      expect(sanitizeToolArgs({})).toEqual({});
    });
  });

  describe('tool contract', () => {
    it('exposes a function tool definition named search_catalog', () => {
      expect(CATALOG_TOOL.type).toBe('function');
      expect(CATALOG_TOOL.function.name).toBe(CATALOG_TOOL_NAME);
      expect(CATALOG_TOOL.function.name).toBe('search_catalog');
      const props = CATALOG_TOOL.function.parameters.properties as Record<string, unknown>;
      expect(Object.keys(props)).toEqual(expect.arrayContaining(['country', 'priceMax', 'bodyTypes', 'fuelTypes', 'makes']));
    });

    it('validates tool arguments', () => {
      const ok = CatalogToolArgsSchema.safeParse({ country: 'ITA', priceMax: 25000, bodyTypes: ['suv'] });
      expect(ok.success).toBe(true);
      const bad = CatalogToolArgsSchema.safeParse({ condition: 'broken' });
      expect(bad.success).toBe(false);
    });
  });

  describe('formatting and payloads', () => {
    const candidate: CatalogCandidate = {
      id: 'volkswagen/golf',
      make: 'Volkswagen',
      model: 'Golf',
      taxonomy: 'register',
      kind: 'car',
      bodyTypes: ['hatchback'],
      condition: 'used',
      market: 'uk',
      currency: 'GBP',
      listings: 10224,
      priceP25: 7990,
      priceMedian: 13495,
      priceP75: 20291,
      priceEurMedian: 15789,
      yearMedian: 2019,
      mileageKmMedian: 89843,
      powerHpMedian: 148,
      popularityDecile: 2,
      fuelTop: ['Petrol', 'Diesel'],
      transmissionTop: ['Automatic'],
      bodyTop: ['Hatchback']
    };
    const result: CatalogSearchResult = {
      market: 'uk',
      country: 'gb',
      condition: 'used',
      applied: ['bodyTypes', 'price'],
      relaxed: ['fuelTypes'],
      note: 'market uk (country gb)',
      candidates: [candidate]
    };

    it('compacts candidates', () => {
      expect(compactCandidate(candidate)).toEqual({
        id: 'volkswagen/golf',
        make: 'Volkswagen',
        model: 'Golf',
        condition: 'used',
        body: ['hatchback'],
        fuel: ['Petrol', 'Diesel'],
        powerHp: 148,
        year: 2019,
        price: 13495,
        priceEur: 15789,
        currency: 'GBP',
        listings: 10224
      });
    });

    it('compacts candidates with fuel/body shares when available', () => {
      const compact = compactCandidate({
        ...candidate,
        fuelShares: ['Petrol 94%', 'Hybrid 6%'],
        bodyShares: ['SUV 100%']
      });
      expect(compact.fuel).toEqual(['Petrol 94%', 'Hybrid 6%']);
      expect(compact.bodyMix).toEqual(['SUV 100%']);
    });

    it('builds the tool result payload with at most maxRows candidates', () => {
      const payload = toolResultPayload(result, 1);
      expect(payload.market).toBe('uk');
      expect(payload.applied).toEqual(['bodyTypes', 'price']);
      expect(payload.relaxed).toEqual(['fuelTypes']);
      expect(payload.note).toBe('market uk (country gb)');
      expect(payload.candidates as unknown[]).toHaveLength(1);
    });

    it('renders the prompt context block', () => {
      const block = formatCatalogContext(result);
      expect(block).toContain('## REFERENCE CATALOG');
      expect(block).toContain('Market: uk · condition: used');
      expect(block).toContain('filters applied: bodyTypes, price');
      expect(block).toContain('relaxed: fuelTypes');
      expect(block).toContain('volkswagen/golf | Volkswagen Golf | used | hatchback');
      expect(block).toContain('13495 GBP (~15789 EUR)');
      expect(block).toContain('Copy make and model exactly');
    });

    it('explains when the catalog has no candidates', () => {
      const block = formatCatalogContext({ ...result, candidates: [], note: undefined });
      expect(block).toContain('No catalog candidates matched');
    });
  });
});
