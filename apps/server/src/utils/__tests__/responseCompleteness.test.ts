import { describe, it, expect } from 'vitest';
import { evaluateCompleteness } from '../responseCompleteness.js';
import type { SearchResponse } from '@cargpt/shared';

const completeCar = {
  make: 'Toyota',
  model: 'Corolla',
  year: 2020,
  type: 'Compact',
  price: '18.000 EUR',
  strengths: ['Reliable'],
  weaknesses: ['Small trunk'],
  reason: 'Fits the budget'
};

describe('evaluateCompleteness (issue #106)', () => {
  it('scores a complete response 100 with no problems', () => {
    const result = evaluateCompleteness({
      analysis: 'Good options',
      cars: [completeCar]
    } as Pick<SearchResponse, 'analysis' | 'cars'>);

    expect(result).toEqual({ score: 100, problems: [] });
  });

  it('reports missing analysis, missing cars and per-car missing fields', () => {
    const result = evaluateCompleteness({
      analysis: '   ',
      cars: [
        { make: 'Fiat', model: 'Panda', year: '', type: '', price: 'No information' },
        { ...completeCar, make: '', strengths: [], weaknesses: [] }
      ]
    } as unknown as Pick<SearchResponse, 'analysis' | 'cars'>);

    expect(result.score).toBeLessThan(100);
    expect(result.problems).toEqual(expect.arrayContaining([
      'Analysis is missing or empty',
      'Car #1 (Fiat Panda): missing year',
      'Car #1 (Fiat Panda): missing type',
      'Car #1 (Fiat Panda): missing or unparseable price',
      'Car #1 (Fiat Panda): missing strengths',
      'Car #1 (Fiat Panda): missing weaknesses',
      'Car #1 (Fiat Panda): missing reason',
      'Car #2 (Corolla): missing make',
      'Car #2 (Corolla): missing strengths',
      'Car #2 (Corolla): missing weaknesses'
    ]));
  });

  it('flags an empty cars array and scores 50 for only a valid analysis', () => {
    const result = evaluateCompleteness({ analysis: 'Some analysis', cars: [] });

    expect(result).toEqual({
      score: 50,
      problems: ['No cars were suggested']
    });
  });
});
