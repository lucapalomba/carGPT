import { describe, it, expect } from 'vitest';
import { buildJudgeState, DEFAULT_JUDGE_STATE_LIMITS } from '../judgeState.js';

const longText = (label: string, n = 2000) => `${label} ${'word '.repeat(Math.ceil(n / 5))}`.trim();

const makeResponse = (overrides: Record<string, unknown> = {}) =>
  ({
    analysis: 'Good car',
    cars: [
      {
        make: 'Toyota',
        model: 'Corolla',
        year: 2020,
        type: 'Compact',
        price: '10000',
        strengths: ['Reliable'],
        weaknesses: ['Small trunk'],
        reason: 'Good car'
      }
    ],
    ...overrides
  }) as any;

describe('judgeState', () => {
  it('keeps a short response unchanged (images stripped, no extra fields)', () => {
    const state = buildJudgeState('cheap car', 'en', makeResponse(), { budgetMax: null, carsWithoutPrice: 0 });
    expect(state).toEqual({
      user_requirements: 'cheap car',
      language: 'en',
      response: { analysis: 'Good car', cars: makeResponse().cars }
    });
    expect(JSON.stringify(state.response)).not.toContain('userBudgetMax');
  });

  it('strips images and adds budget fields when a budget exists', () => {
    const response = makeResponse({
      cars: [
        {
          make: 'Toyota',
          model: 'Corolla',
          year: 2020,
          price: '10000',
          images: [{ url: 'http://example.test/x.jpg' }],
          reason: 'ok'
        }
      ]
    });
    const state = buildJudgeState('car', 'it', response, { budgetMax: 20000, carsWithoutPrice: 1 });
    const car = state.response.cars[0] as Record<string, unknown>;
    expect(car.images).toBeUndefined();
    expect(car.url).toBeUndefined();
    expect(state.response.userBudgetMax).toBe(20000);
    expect(state.response.carsWithoutParseablePrice).toBe(1);
  });

  it('truncates long analysis, reasons, lists and vehicle properties', () => {
    const response = makeResponse({
      analysis: longText('analysis', 3000),
      cars: [
        {
          make: 'BMW',
          model: 'X5',
          year: 2022,
          type: 'SUV',
          price: '50000',
          reason: longText('reason', 800),
          strengths: [longText('s1', 300), longText('s2', 300), 'a', 'b', 'c'],
          weaknesses: [longText('w1', 300)],
          vehicle_properties: Object.fromEntries(
            Array.from({ length: 20 }, (_, i) => [`prop_${i}`, { translatedLabel: longText('label', 200), value: longText('value', 400) }])
          ),
          constraints_satisfaction: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`c_${i}`, longText('sat', 150)]))
        }
      ]
    });
    const state = buildJudgeState('suv', 'en', response, { budgetMax: null, carsWithoutPrice: 0 });
    expect(state.response.analysis.length).toBeLessThanOrEqual(DEFAULT_JUDGE_STATE_LIMITS.analysisChars);
    const car = state.response.cars[0] as any;
    expect(car.reason.length).toBeLessThanOrEqual(DEFAULT_JUDGE_STATE_LIMITS.reasonChars);
    expect(car.strengths).toHaveLength(DEFAULT_JUDGE_STATE_LIMITS.maxListItems);
    expect(Object.keys(car.vehicle_properties)).toHaveLength(DEFAULT_JUDGE_STATE_LIMITS.maxProperties);
    expect(Object.values(car.vehicle_properties).every((p: any) => p.value.length <= DEFAULT_JUDGE_STATE_LIMITS.propertyValueChars)).toBe(true);
    expect(Object.keys(car.constraints_satisfaction).length).toBeLessThanOrEqual(10);
    expect(JSON.stringify(state.response).length).toBeLessThanOrEqual(DEFAULT_JUDGE_STATE_LIMITS.maxChars);
  });

  it('falls back to trimmed and minimal variants when the response is still too large', () => {
    const manyCars = Array.from({ length: 8 }, (_, i) => ({
      make: 'Brand',
      model: `Model ${i}`,
      year: 2020,
      type: 'SUV',
      price: '30000',
      configuration: longText('config', 120),
      precise_model: longText('precise', 120),
      reason: longText('reason', 400),
      strengths: [longText('s', 200), longText('s', 200), longText('s', 200)],
      weaknesses: [longText('w', 200), longText('w', 200)],
      vehicle_properties: Object.fromEntries(
        Array.from({ length: 8 }, (_, j) => [`p_${j}`, { translatedLabel: 'L', value: longText('v', 300) }])
      )
    }));
    const state = buildJudgeState('family', 'it', makeResponse({ analysis: longText('a', 1500), cars: manyCars }), {
      budgetMax: null,
      carsWithoutPrice: 0
    });
    expect(JSON.stringify(state.response).length).toBeLessThanOrEqual(DEFAULT_JUDGE_STATE_LIMITS.maxChars);
    expect(state.response.cars).toHaveLength(8);
    expect(state.response.cars.every((c: any) => c.make && c.model && c.year && c.price)).toBe(true);
  });

  it('reaches the extreme fallback with huge inputs', () => {
    const hugeCars = Array.from({ length: 40 }, (_, i) => ({
      make: 'Brand'.repeat(50),
      model: `Model ${i}`.repeat(30),
      year: 2020,
      type: 'SUV'.repeat(40),
      price: '30000 EUR'.repeat(20),
      reason: longText('reason', 400),
      strengths: [longText('s', 200)],
      weaknesses: [longText('w', 200)],
      vehicle_properties: Object.fromEntries([['p', { translatedLabel: 'L', value: longText('v', 300) }]])
    }));
    const state = buildJudgeState('x', 'en', makeResponse({ cars: hugeCars }), { budgetMax: null, carsWithoutPrice: 0 });
    // The minimal/extreme fallbacks keep the essential fields even if the budget cannot be met.
    expect(state.response.cars).toHaveLength(40);
    expect(state.response.cars[0]).toEqual(expect.objectContaining({ year: 2020 }));
  });
});
