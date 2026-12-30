import { describe, it, expect } from 'vitest';
import {
  CarSchema,
  CarSuggestionsSchema,
  SearchIntentSchema,
  JudgeResultSchema,
  SearchResponseSchema,
  FindCarsRequestSchema,
  PinnedCarSchema,
  RefineSearchRequestSchema,
  SearchProgressSchema,
} from './index.js';

describe('CarSchema', () => {
  it('accepts a car with only the identity fields', () => {
    const result = CarSchema.safeParse({ make: 'Fiat', model: 'Panda', year: 2021 });
    expect(result.success).toBe(true);
  });

  it('accepts a string year and the full elaborated car', () => {
    const car = {
      make: 'Tesla',
      model: 'Model 3',
      year: '2023',
      type: 'Sedan',
      price: '€45,000',
      price_when_new: '€50,000',
      market_availability: 'Italy',
      strengths: ['Range'],
      weaknesses: ['Build quality'],
      reason: 'Good EV',
      pinned: false,
      precise_model: 'Long Range',
      configuration: 'AWD',
      percentage: 95,
      constraints_satisfaction: { budget: 'ok' },
      vehicle_properties: { range: { translatedLabel: 'Range', value: '500 km' } },
      images: [{ url: 'https://example.com/a.jpg', thumbnailUrl: 'https://example.com/t.jpg', title: 'Model 3', source: 'example.com', width: 640, height: 480 }],
      budgetCheck: 'within' as const,
      search_links: [{ provider: 'autoscout24' as const, label: 'AutoScout24', url: 'https://autoscout24.it/x' }],
    };
    const result = CarSchema.safeParse(car);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.search_links).toHaveLength(1);
      expect(result.data.images?.[0].url).toBe('https://example.com/a.jpg');
    }
  });

  it('strips unknown keys instead of keeping an open index signature', () => {
    const result = CarSchema.safeParse({ make: 'Fiat', model: 'Panda', year: 2021, bogus: true });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ make: 'Fiat', model: 'Panda', year: 2021 });
      expect('bogus' in result.data).toBe(false);
    }
  });

  it('rejects cars without identity fields or with wrong field types', () => {
    expect(CarSchema.safeParse({ model: 'Panda', year: 2021 }).success).toBe(false);
    expect(CarSchema.safeParse({ make: 'Fiat', year: 2021 }).success).toBe(false);
    expect(CarSchema.safeParse({ make: 'Fiat', model: 'Panda' }).success).toBe(false);
    expect(CarSchema.safeParse({ make: 42, model: 'Panda', year: 2021 }).success).toBe(false);
    expect(CarSchema.safeParse({ make: 'Fiat', model: 'Panda', year: 2021, percentage: '95' }).success).toBe(false);
  });

  it('rejects unsupported enum values', () => {
    expect(CarSchema.safeParse({ make: 'Fiat', model: 'Panda', year: 2021, budgetCheck: 'over' }).success).toBe(false);
    expect(CarSchema.safeParse({ make: 'Fiat', model: 'Panda', year: 2021, search_links: [{ provider: 'mobile-de', label: 'x', url: 'https://x' }] }).success).toBe(false);
    expect(CarSchema.safeParse({ make: 'Fiat', model: 'Panda', year: 2021, vehicle_properties: { x: { translatedLabel: 1, value: 'v' } } }).success).toBe(false);
  });
});

describe('CarSuggestionsSchema', () => {
  it('applies the defaults for missing optional fields', () => {
    const result = CarSuggestionsSchema.safeParse({
      analysis: 'Analysis',
      choices: [{ make: 'Fiat', model: 'Panda', year: '2021' }],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.choices[0]).toMatchObject({
        year: 2021,
        configuration: '',
        precise_model: '',
        pinned: false,
        constraints_satisfaction: {},
        percentage: 0,
      });
      expect(result.data.pinned_cars).toEqual([]);
    }
  });

  it('accepts percentage as number or numeric string', () => {
    const result = CarSuggestionsSchema.safeParse({
      analysis: 'Analysis',
      choices: [
        { make: 'Fiat', model: 'Panda', year: 2021, percentage: 90 },
        { make: 'Fiat', model: 'Panda', year: 2021, percentage: '80%' },
      ],
      pinned_cars: [{ make: 'Fiat', model: 'Panda', year: 2021 }],
    });
    expect(result.success).toBe(true);
  });

  it('rejects suggestions without analysis or choices', () => {
    expect(CarSuggestionsSchema.safeParse({ choices: [] }).success).toBe(false);
    expect(CarSuggestionsSchema.safeParse({ analysis: 'x' }).success).toBe(false);
  });
});

describe('SearchIntentSchema', () => {
  it('accepts the minimal intent', () => {
    expect(SearchIntentSchema.safeParse({
      user_country: 'ITA',
      primary_focus: 'family car',
      constraints: {},
    }).success).toBe(true);
  });

  it('accepts every optional field', () => {
    expect(SearchIntentSchema.safeParse({
      user_country: 'ITA',
      user_country_reasoning: 'Italian user',
      primary_focus: 'family car',
      constraints: { budget: '20000', must_have: ['7 seats'], preferred: ['hybrid'] },
      interesting_properties: [{ label: 'boot' }],
    }).success).toBe(true);
  });

  it('rejects a missing required field', () => {
    expect(SearchIntentSchema.safeParse({ user_country: 'ITA', constraints: {} }).success).toBe(false);
  });
});

describe('JudgeResultSchema', () => {
  const judge = {
    verdict: 'PASS (score 85/100)',
    vote: 85,
    completeness: 100,
    passed: true,
    problems: [],
    improvementNotes: [],
    reevaluateRequested: false,
  };

  it('accepts a result with and without attempts', () => {
    expect(JudgeResultSchema.safeParse(judge).success).toBe(true);
    expect(JudgeResultSchema.safeParse({ ...judge, attempts: 2 }).success).toBe(true);
  });

  it('rejects a result missing required fields', () => {
    const { passed: _passed, ...incomplete } = judge;
    expect(JudgeResultSchema.safeParse(incomplete).success).toBe(false);
  });
});

describe('SearchResponseSchema', () => {
  const cars = [{ make: 'Fiat', model: 'Panda', year: 2021 }];

  it('accepts the minimal response', () => {
    const result = SearchResponseSchema.safeParse({ success: true, analysis: 'a', cars });
    expect(result.success).toBe(true);
  });

  it('accepts the full pipeline response', () => {
    const result = SearchResponseSchema.safeParse({
      success: true,
      analysis: 'Analysis',
      cars,
      searchIntent: { user_country: 'ITA', primary_focus: 'city car', constraints: {} },
      suggestions: { analysis: 'Analysis', choices: [] },
      judge: {
        verdict: 'PASS', vote: 80, completeness: 100, passed: true,
        problems: [], improvementNotes: [], reevaluateRequested: false, attempts: 1,
      },
    });
    expect(result.success).toBe(true);
  });

  it('rejects responses missing success, analysis or the cars array', () => {
    expect(SearchResponseSchema.safeParse({ analysis: 'a', cars }).success).toBe(false);
    expect(SearchResponseSchema.safeParse({ success: true, cars }).success).toBe(false);
    expect(SearchResponseSchema.safeParse({ success: true, analysis: 'a' }).success).toBe(false);
    expect(SearchResponseSchema.safeParse({ success: true, analysis: 'a', cars: 'nope' }).success).toBe(false);
  });

  it('strips legacy or unknown top-level fields', () => {
    const result = SearchResponseSchema.safeParse({
      success: true, analysis: 'a', cars, userLanguage: 'it', ui_suggestions: {}, auto: [],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(Object.keys(result.data).sort()).toEqual(['analysis', 'cars', 'success']);
    }
  });
});

describe('FindCarsRequestSchema', () => {
  it('trims and accepts a valid request, stripping unknown keys', () => {
    const result = FindCarsRequestSchema.safeParse({ requirements: '  I need a family car with 7 seats  ', extra: 1 });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ requirements: 'I need a family car with 7 seats' });
    }
  });

  it('rejects short, too long and non-string requirements', () => {
    expect(FindCarsRequestSchema.safeParse({ requirements: 'short' }).success).toBe(false);
    expect(FindCarsRequestSchema.safeParse({ requirements: 'a'.repeat(1001) }).success).toBe(false);
    expect(FindCarsRequestSchema.safeParse({ requirements: 42 }).success).toBe(false);
    expect(FindCarsRequestSchema.safeParse(null).success).toBe(false);
  });
});

describe('PinnedCarSchema', () => {
  const pinned = { make: 'Tesla', model: 'Model 3', year: 2023 };

  it('accepts the allowlisted fields and strips the rest', () => {
    const result = PinnedCarSchema.safeParse({
      ...pinned,
      type: 'Sedan',
      price_when_new: '€50,000',
      market_availability: 'Italy',
      precise_model: 'Long Range',
      configuration: 'AWD',
      percentage: 95,
      pinned: true,
      constraints_satisfaction: { budget: 'ok' },
      vehicle_properties: { range: { translatedLabel: 'Range', value: '500 km' } },
      strengths: ['Range'],
      weaknesses: ['Price'],
      reason: 'Good EV',
      budgetCheck: 'within',
      images: [{ url: 'https://example.com/a.jpg' }],
      search_links: [{ provider: 'autoscout24', label: 'x', url: 'https://x' }],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect('search_links' in result.data).toBe(false);
    }
  });

  it('accepts optional fields omitted', () => {
    expect(PinnedCarSchema.safeParse(pinned).success).toBe(true);
  });

  it('rejects missing make/model and oversized strings', () => {
    expect(PinnedCarSchema.safeParse({ make: 'Tesla', model: 'Model 3' }).success).toBe(true);
    expect(PinnedCarSchema.safeParse({ model: 'Model 3' }).success).toBe(false);
    expect(PinnedCarSchema.safeParse({ make: 'Tesla' }).success).toBe(false);
    expect(PinnedCarSchema.safeParse({ ...pinned, make: 'a'.repeat(101) }).success).toBe(false);
    expect(PinnedCarSchema.safeParse({ ...pinned, market_availability: 'a'.repeat(301) }).success).toBe(false);
    expect(PinnedCarSchema.safeParse({ ...pinned, reason: 'a'.repeat(2001) }).success).toBe(false);
    expect(PinnedCarSchema.safeParse({ ...pinned, images: Array.from({ length: 11 }, () => ({ url: 'https://x' })) }).success).toBe(false);
    expect(PinnedCarSchema.safeParse({ ...pinned, strengths: ['a'.repeat(301)] }).success).toBe(false);
    expect(PinnedCarSchema.safeParse({ ...pinned, strengths: Array.from({ length: 21 }, () => 'a') }).success).toBe(false);
  });
});

describe('RefineSearchRequestSchema', () => {
  const pinned = { make: 'Tesla', model: 'Model 3', year: 2023 };

  it('accepts feedback with pinned cars', () => {
    const result = RefineSearchRequestSchema.safeParse({ feedback: '  cheaper please  ', pinnedCars: [pinned] });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.feedback).toBe('cheaper please');
      expect(result.data.pinnedCars).toHaveLength(1);
    }
  });

  it('normalises a non-array pinnedCars to an empty list', () => {
    const result = RefineSearchRequestSchema.safeParse({ feedback: 'ok', pinnedCars: 'not-an-array' });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.pinnedCars).toEqual([]);
    }
  });

  it('rejects empty or too long feedback and invalid pinned cars', () => {
    expect(RefineSearchRequestSchema.safeParse({ feedback: '' }).success).toBe(false);
    expect(RefineSearchRequestSchema.safeParse({ feedback: 'a'.repeat(501) }).success).toBe(false);
    expect(RefineSearchRequestSchema.safeParse({ feedback: 'ok', pinnedCars: [{ make: 'Toyota' }] }).success).toBe(false);
    expect(RefineSearchRequestSchema.safeParse({
      feedback: 'ok',
      pinnedCars: Array.from({ length: 21 }, () => ({ make: 'Toyota', model: 'Yaris' })),
    }).success).toBe(false);
  });
});

describe('SearchProgressSchema', () => {
  it('accepts a live progress snapshot with details', () => {
    const result = SearchProgressSchema.safeParse({
      active: true,
      mode: 'search',
      stage: 'elaboration',
      startedAt: 1,
      updatedAt: 2,
      attempt: 1,
      maxAttempts: 2,
      details: { country: 'ITA', budget: '25000-35000 EUR', candidates: 3, carCount: 2 },
    });
    expect(result.success).toBe(true);
  });

  it('accepts idle and rejected stages/modes', () => {
    expect(
      SearchProgressSchema.safeParse({
        active: false,
        mode: null,
        stage: 'idle',
        startedAt: 0,
        updatedAt: 0,
        attempt: 0,
        maxAttempts: 0,
        details: {},
      }).success
    ).toBe(true);
    expect(
      SearchProgressSchema.safeParse({
        active: true,
        mode: 'other',
        stage: 'unknown',
        startedAt: 0,
        updatedAt: 0,
        attempt: 0,
        maxAttempts: 0,
        details: {},
      }).success
    ).toBe(false);
  });
});
