import { describe, it, expect } from 'vitest';
import {
  classifyPriceMatch,
  computeBodyMatch,
  computeCarAccuracy,
  computeFuelMatch,
  computeYearPlausible,
  parsePriceToEur
} from '../catalogMetrics.js';

describe('catalogMetrics', () => {
  describe('parsePriceToEur', () => {
    it('parses prices with currency symbols and words', () => {
      expect(parsePriceToEur('€ 15.000')).toBe(15000);
      expect(parsePriceToEur('13,495 GBP')).toBe(Math.round(13495 * 1.17));
      expect(parsePriceToEur('$12,990')).toBe(Math.round(12990 * 0.92));
      expect(parsePriceToEur('CHF 21,900')).toBe(Math.round(21900 * 1.06));
      expect(parsePriceToEur('¥ 2,685,000')).toBe(Math.round(2685000 * 0.0062));
      expect(parsePriceToEur('15000')).toBe(15000);
    });

    it('returns null when the price is missing or unparseable', () => {
      expect(parsePriceToEur(undefined)).toBeNull();
      expect(parsePriceToEur('')).toBeNull();
      expect(parsePriceToEur('ask the dealer')).toBeNull();
    });
  });

  describe('classifyPriceMatch', () => {
    it('accepts prices within 0.65x - 1.55x of the catalog median', () => {
      expect(classifyPriceMatch(15000, 14000)).toEqual({ accuracy: 'plausible', ratio: 1.07 });
      expect(classifyPriceMatch(10000, 14000)).toEqual({ accuracy: 'plausible', ratio: 0.71 });
    });

    it('flags a price far from the catalog median as mismatch', () => {
      expect(classifyPriceMatch(40000, 14000)).toEqual({ accuracy: 'mismatch', ratio: 2.86 });
      expect(classifyPriceMatch(3000, 14000)).toEqual({ accuracy: 'mismatch', ratio: 0.21 });
    });

    it('is unknown without both numbers', () => {
      expect(classifyPriceMatch(null, 14000)).toEqual({ accuracy: 'unknown', ratio: null });
      expect(classifyPriceMatch(15000, null)).toEqual({ accuracy: 'unknown', ratio: null });
      expect(classifyPriceMatch(15000, 0)).toEqual({ accuracy: 'unknown', ratio: null });
    });
  });

  describe('computeBodyMatch', () => {
    it('is unknown when no body type was requested', () => {
      expect(computeBodyMatch('Hatchback', [], ['hatchback'])).toBe('unknown');
    });

    it('matches requested body types against car type and catalog body types', () => {
      expect(computeBodyMatch('Station wagon', ['wagon'], ['wagon'])).toBe('match');
      expect(computeBodyMatch('SUV', ['suv'], [])).toBe('match');
      expect(computeBodyMatch('Hatchback', ['suv', 'wagon'], ['hatchback'])).toBe('mismatch');
      expect(computeBodyMatch(undefined, ['convertible'], ['coupe'])).toBe('mismatch');
    });
  });

  describe('computeFuelMatch', () => {
    it('is unknown when no fuel was requested', () => {
      expect(computeFuelMatch({}, [], ['Petrol'])).toBe('unknown');
    });

    it('looks at the car text and the catalog fuel mix', () => {
      expect(computeFuelMatch({ configuration: 'EV 52 kWh' }, ['Electric'], [])).toBe('match');
      expect(computeFuelMatch({ precise_model: 'e-208' }, ['Electric'], ['Electric'])).toBe('match');
      expect(computeFuelMatch({ configuration: '1.2 PureTech' }, ['Electric'], ['Petrol'])).toBe('mismatch');
      expect(computeFuelMatch({ vehicle_properties: { fuel: { translatedLabel: 'Fuel', value: 'Diesel' } } }, ['Diesel'], [])).toBe('match');
      expect(computeFuelMatch({ configuration: 'Plug-in hybrid' }, ['Plug-in Hybrid'], [])).toBe('match');
    });
  });

  describe('computeYearPlausible', () => {
    it('accepts plausible years within production', () => {
      expect(computeYearPlausible(2022, 2019)).toBe(true);
      expect(computeYearPlausible('2022-01-01', 2019)).toBe(true);
      expect(computeYearPlausible(2018, 2019)).toBe(true);
      expect(computeYearPlausible(2022, null)).toBe(true);
    });

    it('rejects future years and years before production start', () => {
      expect(computeYearPlausible(2031, 2019)).toBe(false);
      expect(computeYearPlausible(2010, 2019)).toBe(false);
      expect(computeYearPlausible('n/a', 2019)).toBeNull();
    });
  });

  describe('computeCarAccuracy', () => {
    it('combines price, body, fuel and year flags', () => {
      const accuracy = computeCarAccuracy(
        { make: 'Volkswagen', model: 'Golf', year: 2020, type: 'Hatchback', price: '€ 15.000', configuration: '1.5 TSI' },
        { bodyTypes: ['hatchback'], fuelTypes: ['Petrol'], priceEurEstimated: 14000, productionStart: 1974 },
        'Cerco un hatchback a benzina economica'
      );
      expect(accuracy).toEqual({
        suggestedPriceEur: 15000,
        priceRatio: 1.07,
        priceAccuracy: 'plausible',
        bodyMatch: 'match',
        fuelMatch: 'match',
        yearPlausible: true,
        currentModel: false
      });
    });

    it('flags an electric request answered with a petrol car', () => {
      const accuracy = computeCarAccuracy(
        { make: 'Nissan', model: 'Micra', year: 2021, type: 'Hatchback', price: '€ 12.000', configuration: '1.0 IG-T' },
        { bodyTypes: ['hatchback'], fuelTypes: ['Petrol'], priceEurEstimated: 15000 },
        "Cerco un'auto elettrica compatta per la città, budget 30000 euro"
      );
      expect(accuracy.fuelMatch).toBe('mismatch');
      expect(accuracy.priceAccuracy).toBe('plausible');
      expect(accuracy.yearPlausible).toBe(true);
    });

    it('marks a model as current when the catalog has 2025+ new listings', () => {
      const foundCurrent = computeCarAccuracy(
        { make: 'Kia', model: 'EV3', year: 2026, type: 'SUV', price: '€ 30.000' },
        { found: true, latestNewYear: 2026, priceEurEstimated: 30000 },
        'un SUV elettrico nuovo 2026'
      );
      expect(foundCurrent.currentModel).toBe(true);

      const foundOld = computeCarAccuracy(
        { make: 'Renault', model: 'Zoe', year: 2024, type: 'Hatchback', price: '€ 20.000' },
        { found: true, latestNewYear: 2024, priceEurEstimated: 20000 },
        'un\'auto elettrica'
      );
      expect(foundOld.currentModel).toBe(false);

      const foundNoNew = computeCarAccuracy(
        { make: 'Fiat', model: 'Panda', year: 2020, type: 'City car', price: '€ 9000' },
        { found: true, latestNewYear: null, priceEurEstimated: 9000 },
        'auto economica'
      );
      expect(foundNoNew.currentModel).toBe(false);

      const unknownModel = computeCarAccuracy(
        { make: 'BrandNew', model: 'X', year: 2026, type: 'SUV', price: '€ 30000' },
        { found: false },
        'modello nuovo 2026'
      );
      expect(unknownModel.currentModel).toBe(true);

      const unknownNoYear = computeCarAccuracy({ make: 'X', model: 'Y' }, { found: false }, 'auto');
      expect(unknownNoYear.currentModel).toBeNull();
    });
  });
});
