import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildAutoscout24SearchUrl,
  buildAutoscout24BrowseUrl,
  buildAutomobileItSearchUrl,
  buildMarketplaceLinks,
  attachSearchLinksToCars,
  resolveMarketplaceLinks,
  buildAutoscout24Candidates,
  buildAutomobileItCandidates,
  clearProviderLinkCache,
  stripGenerationToken,
  buildAutoscout24MakeSlug,
  buildAutomobileItMakeSlug
} from '../providerSearchLinks.js';

/**
 * Expected URLs mirror the links verified on the live sites in December 2026:
 * - autoscout24.it/lst/volkswagen/golf?atype=C&cy=I&priceto=20000&fregfrom=2018&fregto=2023&sort=price&desc=0
 * - automobile.it/vw-golf-20000?immatricolazione=2018
 * - automobile.it/toyota-yaris-20000?immatricolazione=2018
 * - automobile.it/alfa_romeo-giulietta-20000?immatricolazione=2018
 */
describe('stripGenerationToken', () => {
  it('drops trailing generation tokens', () => {
    expect(stripGenerationToken('Golf II')).toBe('Golf');
    expect(stripGenerationToken('Golf 2 serie')).toBe('Golf');
    expect(stripGenerationToken('Golf Mk2')).toBe('Golf');
    expect(stripGenerationToken('3 Series II')).toBe('3 Series');
  });

  it('keeps names that are entirely a generation-like token', () => {
    expect(stripGenerationToken('II')).toBe('II');
  });

  it('leaves plain model names untouched', () => {
    expect(stripGenerationToken('Yaris')).toBe('Yaris');
    expect(stripGenerationToken('Golf GTI')).toBe('Golf GTI');
    expect(stripGenerationToken('C3')).toBe('C3');
    expect(stripGenerationToken('Ioniq 5')).toBe('Ioniq 5');
    expect(stripGenerationToken('Mazda 2')).toBe('Mazda 2');
  });
});

describe('buildAutoscout24MakeSlug / buildAutomobileItMakeSlug', () => {
  it('builds slugs with the site conventions', () => {
    expect(buildAutoscout24MakeSlug('Alfa Romeo')).toBe('alfa-romeo');
    expect(buildAutoscout24MakeSlug('Mercedes-Benz')).toBe('mercedes-benz');
    expect(buildAutoscout24MakeSlug('Citroën')).toBe('citroen');
    expect(buildAutoscout24MakeSlug('VW')).toBe('volkswagen');
    expect(buildAutomobileItMakeSlug('Alfa Romeo')).toBe('alfa_romeo');
    expect(buildAutomobileItMakeSlug('Volkswagen')).toBe('vw');
    expect(buildAutomobileItMakeSlug('Toyota')).toBe('toyota');
  });
});

describe('buildAutoscout24SearchUrl', () => {
  it('builds the verified Italian Golf URL', () => {
    const url = buildAutoscout24SearchUrl({
      make: 'Volkswagen',
      model: 'Golf',
      yearFrom: 2018,
      yearTo: 2023,
      priceMax: 20000,
      country: 'IT'
    });
    expect(url).toBe(
      'https://www.autoscout24.it/lst/volkswagen/golf?atype=C&cy=I&priceto=20000&fregfrom=2018&fregto=2023&sort=price&desc=0'
    );
  });

  it('isolates a generation with the parent model plus year range', () => {
    const url = buildAutoscout24SearchUrl({
      make: 'Volkswagen',
      model: 'Golf II',
      yearFrom: 1984,
      yearTo: 1992,
      priceMax: 8000,
      country: 'IT'
    });
    expect(url).toContain('/lst/volkswagen/golf?');
    expect(url).toContain('fregfrom=1984');
    expect(url).toContain('fregto=1992');
  });

  it('defaults to Italy and omits filters that are not provided', () => {
    const url = buildAutoscout24SearchUrl({ make: 'Toyota', model: 'Yaris' });
    expect(url).toBe('https://www.autoscout24.it/lst/toyota/yaris?atype=C&cy=I&sort=price&desc=0');
  });

  it('uses the country site and country code for other markets', () => {
    const url = buildAutoscout24SearchUrl({ make: 'BMW', model: '3 Series', priceMax: 30000, country: 'DE' });
    expect(url).toBe('https://www.autoscout24.de/lst/bmw/3er?atype=C&cy=D&priceto=30000&sort=price&desc=0');
  });

  it('returns null for unsupported countries or empty make/model', () => {
    expect(buildAutoscout24SearchUrl({ make: 'Ford', model: 'F-150', country: 'US' })).toBeNull();
    expect(buildAutoscout24SearchUrl({ make: '', model: 'Golf', country: 'IT' })).toBeNull();
    expect(buildAutoscout24SearchUrl({ make: 'Volkswagen', model: '', country: 'IT' })).toBeNull();
  });

  it('accepts the alpha-3 codes and country names the intent prompt returns', () => {
    expect(
      buildAutoscout24SearchUrl({ make: 'Volkswagen', model: 'Golf', priceMax: 20000, country: 'ITA' })
    ).toBe('https://www.autoscout24.it/lst/volkswagen/golf?atype=C&cy=I&priceto=20000&sort=price&desc=0');
    expect(buildAutoscout24SearchUrl({ make: 'BMW', model: '3 Series', country: 'Germany' })).toContain(
      'https://www.autoscout24.de/lst/bmw/3er?'
    );
    expect(buildAutomobileItSearchUrl({ make: 'Toyota', model: 'Yaris', country: 'ITA' })).toBe(
      'https://www.automobile.it/toyota-yaris'
    );
  });

  it('ignores implausible years and too-small budgets', () => {
    const url = buildAutoscout24SearchUrl({ make: 'Fiat', model: 'Panda', priceMax: 100, yearFrom: 1200, country: 'IT' });
    expect(url).not.toContain('priceto');
    expect(url).not.toContain('fregfrom');
  });
});

describe('buildAutoscout24BrowseUrl', () => {
  it('browses all cars within the budget', () => {
    expect(buildAutoscout24BrowseUrl({ country: 'IT', priceMax: 20000 })).toBe(
      'https://www.autoscout24.it/lst?atype=C&cy=I&priceto=20000&sort=price&desc=0'
    );
  });

  it('returns null for unsupported countries', () => {
    expect(buildAutoscout24BrowseUrl({ country: 'US', priceMax: 20000 })).toBeNull();
  });
});

describe('buildAutomobileItSearchUrl', () => {
  it('builds the verified URLs for all three models', () => {
    expect(buildAutomobileItSearchUrl({ make: 'Volkswagen', model: 'Golf', yearFrom: 2018, priceMax: 20000, country: 'IT' })).toBe(
      'https://www.automobile.it/vw-golf-20000?immatricolazione=2018'
    );
    expect(buildAutomobileItSearchUrl({ make: 'Toyota', model: 'Yaris', yearFrom: 2018, priceMax: 20000, country: 'IT' })).toBe(
      'https://www.automobile.it/toyota-yaris-20000?immatricolazione=2018'
    );
    expect(
      buildAutomobileItSearchUrl({ make: 'Alfa Romeo', model: 'Giulietta', yearFrom: 2018, priceMax: 20000, country: 'IT' })
    ).toBe('https://www.automobile.it/alfa_romeo-giulietta-20000?immatricolazione=2018');
  });

  it('omits the price segment and year filter when not provided', () => {
    expect(buildAutomobileItSearchUrl({ make: 'Toyota', model: 'Yaris', country: 'IT' })).toBe(
      'https://www.automobile.it/toyota-yaris'
    );
  });

  it('applies the observed model slug overrides (Ioniq family)', () => {
    expect(
      buildAutomobileItSearchUrl({ make: 'Hyundai', model: 'Ioniq 5', yearFrom: 2022, priceMax: 35000, country: 'IT' })
    ).toBe('https://www.automobile.it/hyundai-ioniq-35000?immatricolazione=2022');
  });

  it('is Italy-only', () => {
    expect(buildAutomobileItSearchUrl({ make: 'Toyota', model: 'Yaris', country: 'DE' })).toBeNull();
  });
});

describe('buildMarketplaceLinks', () => {
  it('returns both providers for Italy with the verified URLs', () => {
    const links = buildMarketplaceLinks({ make: 'Volkswagen', model: 'Golf', yearFrom: 2018, priceMax: 20000, country: 'IT' });
    expect(links.map((l) => l.provider)).toEqual(['autoscout24', 'automobile-it']);
    expect(links[0].url).toContain('https://www.autoscout24.it/lst/volkswagen/golf');
    expect(links[1].url).toBe('https://www.automobile.it/vw-golf-20000?immatricolazione=2018');
  });

  it('returns only AutoScout24 outside Italy', () => {
    const links = buildMarketplaceLinks({ make: 'Volkswagen', model: 'Golf', priceMax: 20000, country: 'DE' });
    expect(links.map((l) => l.provider)).toEqual(['autoscout24']);
  });

  it('returns an empty list when nothing can be built', () => {
    expect(buildMarketplaceLinks({ make: '', model: '', country: 'IT' })).toEqual([]);
  });
});

describe('attachSearchLinksToCars', () => {
  const acceptAll = { probe: async () => true };

  it('attaches links using the car year as from-year, the budget and the country', async () => {
    const cars = [
      { make: 'Volkswagen', model: 'Golf', year: 2018, price: '16000 EUR' },
      { make: 'Alfa Romeo', model: 'Giulietta', year: '2019', price: '12000 EUR' }
    ];

    const linked = await attachSearchLinksToCars(cars, { priceMax: 20000, country: 'IT' }, acceptAll);

    expect(linked[0].search_links.map(l => l.provider)).toEqual(['autoscout24', 'automobile-it']);
    expect(linked[0].search_links[0].url).toBe(
      'https://www.autoscout24.it/lst/volkswagen/golf?atype=C&cy=I&priceto=20000&fregfrom=2018&sort=price&desc=0'
    );
    expect(linked[1].search_links[0].url).toContain('/lst/alfa-romeo/giulietta?');
    expect(linked[1].search_links[0].url).toContain('fregfrom=2019');
    // Original objects are not mutated
    expect((cars[0] as Record<string, unknown>).search_links).toBeUndefined();
  });

  it('omits the year filter when the car has no usable year and keeps other fields', async () => {
    const linked = await attachSearchLinksToCars(
      [{ make: 'Fiat', model: 'Panda', year: 'n/a', extra: 1 }],
      { priceMax: 12000, country: 'IT' },
      acceptAll
    );

    expect(linked[0].extra).toBe(1);
    expect(linked[0].search_links[0].url).not.toContain('fregfrom');
  });
});

describe('candidate URLs and resolution', () => {
  beforeEach(() => clearProviderLinkCache());

  it('lists candidates from the exact model slug down to the make-level listing', () => {
    const as24 = buildAutoscout24Candidates({ make: 'Toyota', model: 'Corolla Touring', yearFrom: 2024, priceMax: 35000, country: 'IT' });
    expect(as24[0]).toContain('/lst/toyota/corolla-touring?');
    expect(as24[1]).toContain('/lst/toyota/corolla?');
    expect(as24[as24.length - 1]).toContain('/lst/toyota?');

    const autoIt = buildAutomobileItCandidates({ make: 'Toyota', model: 'Corolla Touring', yearFrom: 2024, priceMax: 35000, country: 'IT' });
    expect(autoIt[0]).toBe('https://www.automobile.it/toyota-corolla-touring-35000?immatricolazione=2024');
    expect(autoIt).toContain('https://www.automobile.it/toyota-corolla-35000?immatricolazione=2024');
    expect(autoIt[autoIt.length - 1]).toBe('https://www.automobile.it/toyota?immatricolazione=2024');
  });

  it('falls back to the broader slug when the exact model URL answers 404', async () => {
    const probe = async (url: string) => !url.includes('corolla-touring');
    const links = await resolveMarketplaceLinks(
      { make: 'Toyota', model: 'Corolla Touring', yearFrom: 2024, priceMax: 35000, country: 'ITA' },
      { probe }
    );

    expect(links[0].url).toContain('https://www.autoscout24.it/lst/toyota/corolla?');
    expect(links[1].url).toBe('https://www.automobile.it/toyota-corolla-35000?immatricolazione=2024');
  });

  it('keeps the primary link when every probe fails (offline)', async () => {
    const links = await resolveMarketplaceLinks(
      { make: 'Fiat', model: 'Panda', country: 'IT' },
      { probe: async () => false }
    );

    expect(links[0].url).toContain('https://www.autoscout24.it/lst/fiat/panda?');
    expect(links[1].url).toBe('https://www.automobile.it/fiat-panda');
  });

  it('caches probe results so repeated calls do not hit the network again', async () => {
    const probe = vi.fn(async () => true);
    await resolveMarketplaceLinks({ make: 'Toyota', model: 'Yaris', country: 'IT' }, { probe });
    const calls = probe.mock.calls.length;
    await resolveMarketplaceLinks({ make: 'Toyota', model: 'Yaris', country: 'IT' }, { probe });
    expect(probe.mock.calls.length).toBe(calls);
  });
});
