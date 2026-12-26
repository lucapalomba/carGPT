import { describe, it, expect } from 'vitest';
import {
  buildAutoscout24SearchUrl,
  buildAutoscout24BrowseUrl,
  buildAutomobileItSearchUrl,
  buildMarketplaceLinks,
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
