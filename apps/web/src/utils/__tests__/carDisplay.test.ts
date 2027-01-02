import { describe, it, expect } from 'vitest';
import type { Car, SearchIntent } from '@cargpt/shared';
import {
  PRICE_UNKNOWN_MESSAGE,
  buildConstraintChips,
  buildPropertyFilters,
  classifyPropertyCategory,
  collectPropertyRows,
  findVehicleProperty,
  formatCarName,
  formatCarSubtitle,
  formatPinnedNames,
  formatRefinedSummary,
  getCarStats,
  getDisplayPrice,
  getScoreTone,
} from '../carDisplay.js';

describe('carDisplay utils', () => {
  it('classifies property labels into filter categories', () => {
    expect(classifyPropertyCategory('Volume bagagliaio')).toBe('space');
    expect(classifyPropertyCategory('Dimensioni (L × P × A)')).toBe('space');
    expect(classifyPropertyCategory('Consumo combinato')).toBe('power');
    expect(classifyPropertyCategory('Cilindrata / Emissioni')).toBe('power');
    expect(classifyPropertyCategory('Sicurezza Euro NCAP')).toBe('other');
  });

  it('formats known, missing and placeholder prices', () => {
    expect(getDisplayPrice({ price: ' 25.000 € ' })).toEqual({
      text: '25.000 €',
      shortText: '25.000 €',
      unknown: false,
    });
    expect(getDisplayPrice({})).toEqual({
      text: PRICE_UNKNOWN_MESSAGE,
      shortText: 'N/A',
      unknown: true,
    });
    expect(getDisplayPrice({ price: 'No information' }).unknown).toBe(true);
    expect(getDisplayPrice({ price: '   ' }).unknown).toBe(true);
  });

  it('formats names and subtitles', () => {
    expect(formatCarName({ make: 'Toyota', model: 'RAV4' })).toBe('Toyota RAV4');
    expect(
      formatCarSubtitle({ precise_model: 'Hybrid Active', configuration: 'base', year: 2022 })
    ).toBe('Hybrid Active · 2022');
    expect(
      formatCarSubtitle({ precise_model: '  ', configuration: 'Style Wagon', year: '2022' })
    ).toBe('Style Wagon · 2022');
    expect(formatCarSubtitle({ precise_model: undefined, configuration: undefined, year: 2022 })).toBe(
      '2022'
    );
  });

  it('finds vehicle properties by translated label or key and skips empty values', () => {
    const car = {
      vehicle_properties: {
        trunk: { translatedLabel: 'Volume bagagliaio', value: '580 litri' },
        empty: { translatedLabel: 'Consumo combinato', value: '   ' },
        fuel: { translatedLabel: 'Alimentazione', value: 'Ibrido' },
      },
    } as Pick<Car, 'vehicle_properties'>;

    expect(findVehicleProperty(car, /bagagliaio/i)).toBe('580 litri');
    expect(findVehicleProperty(car, /^trunk$/)).toBe('580 litri');
    expect(findVehicleProperty(car, /consumo/i)).toBeUndefined();
    expect(findVehicleProperty(car, /alimentazione/i)).toBe('Ibrido');
    expect(findVehicleProperty({}, /bagagliaio/i)).toBeUndefined();
  });

  it('extracts card stats with fallbacks', () => {
    const car = {
      price: '27.000 €',
      vehicle_properties: {
        trunk: { translatedLabel: 'Volume bagagliaio', value: '451 litri' },
        consumption: { translatedLabel: 'Consumo combinato', value: '22 km/l' },
      },
    } as Pick<Car, 'price' | 'vehicle_properties'>;

    expect(getCarStats(car)).toEqual({
      price: '27.000 €',
      trunkVolume: '451 litri',
      consumption: '22 km/l',
    });
    expect(getCarStats({})).toEqual({
      price: 'N/A',
      trunkVolume: '—',
      consumption: '—',
    });
  });

  it('maps compatibility scores to tones', () => {
    expect(getScoreTone(80)).toBe('success');
    expect(getScoreTone(79)).toBe('tertiary');
    expect(getScoreTone(50)).toBe('tertiary');
    expect(getScoreTone(49)).toBe('error');
  });

  it('collects property rows across cars with labels and fallbacks', () => {
    const list = [
      {
        vehicle_properties: {
          trunk: { translatedLabel: 'Volume bagagliaio', value: '580 litri' },
          legacy: { translatedLabel: '', value: '42' },
        },
      },
      {
        vehicle_properties: {
          trunk: { translatedLabel: 'Volume bagagliaio', value: '451 litri' },
          extra: { translatedLabel: 'Consumo combinato', value: '' },
        },
      },
      {},
    ] as unknown as Pick<Car, 'vehicle_properties'>[];

    const rows = collectPropertyRows(list);
    expect(rows.map((row) => row.id)).toEqual(['trunk', 'legacy', 'extra']);
    expect(rows[0]).toEqual({
      id: 'trunk',
      label: 'Volume bagagliaio',
      category: 'space',
      values: ['580 litri', '451 litri', '-'],
    });
    expect(rows[1].label).toBe('legacy');
    expect(rows[1].values).toEqual(['42', '-', '-']);
    expect(rows[2]).toMatchObject({
      id: 'extra',
      label: 'Consumo combinato',
      category: 'power',
      values: ['-', '-', '-'],
    });
  });

  it('builds dynamic property filter chips from searched properties and row fallbacks', () => {
    const rows = [
      { id: 'trunk_volume', label: 'Boot volume', category: 'space' as const, values: ['580 L'] },
      { id: 'fuel_efficiency_combined', label: 'Fuel consumption', category: 'power' as const, values: ['18 km/l'] },
      { id: 'ncap_rating', label: 'Euro NCAP', category: 'other' as const, values: ['5 stars'] },
      { id: 'weight', label: 'Weight', category: 'other' as const, values: ['1500 kg'] },
      { id: 'range', label: 'Range', category: 'power' as const, values: ['800 km'] },
    ];

    expect(buildPropertyFilters([], null)).toEqual([]);

    const searched = buildPropertyFilters(rows, {
      user_country: 'ITA',
      primary_focus: 'family',
      constraints: {},
      interesting_properties: [
        { fuel_efficiency_city: 'km/l' },
        { trunk_volume: 'liters' },
        null as unknown as Record<string, unknown>,
        { unknown_property: 'x' },
      ],
    });
    expect(searched.map((option) => option.id)).toEqual([
      'fuel_efficiency_combined',
      'trunk_volume',
      'ncap_rating',
      'weight',
    ]);

    const fallback = buildPropertyFilters(rows, null);
    expect(fallback.map((option) => option.label)).toEqual([
      'Boot volume',
      'Fuel consumption',
      'Euro NCAP',
      'Weight',
    ]);
  });

  it('builds constraint chips from the search intent', () => {
    expect(buildConstraintChips(null)).toEqual([]);
    expect(buildConstraintChips(undefined)).toEqual([]);
    expect(
      buildConstraintChips({
        user_country: 'ITA',
        primary_focus: 'family',
        constraints: {},
      } as SearchIntent)
    ).toEqual([]);

    expect(
      buildConstraintChips({
        user_country: 'ITA',
        primary_focus: 'family',
        constraints: {
          budget: ' 28.000 EUR ',
          must_have: ['automatic', '  ', 'hybrid'],
          preferred: ['Hybrid', 'spacious'],
        },
      } as SearchIntent)
    ).toEqual(['Budget 28.000 EUR', 'Automatic', 'Hybrid', 'Spacious']);
  });

  it('formats refined summaries and pinned names', () => {
    expect(formatRefinedSummary(1, 4)).toBe('1 pinned + 3 new suggestions');
    expect(formatRefinedSummary(2, 4)).toBe('2 pinned + 2 new suggestions');
    expect(formatRefinedSummary(1, 2)).toBe('1 pinned + 1 new suggestion');
    expect(formatRefinedSummary(0, 1)).toBe('1 new suggestion');
    expect(formatRefinedSummary(0, 0)).toBe('0 new suggestions');
    expect(formatPinnedNames([{ make: 'Toyota', model: 'RAV4' }])).toBe('Toyota RAV4');
    expect(
      formatPinnedNames([
        { make: 'Toyota', model: 'RAV4' },
        { make: 'Kia', model: 'Niro' },
      ])
    ).toBe('Toyota RAV4, Kia Niro');
  });
});
