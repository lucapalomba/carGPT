import { describe, it, expect } from 'vitest';
import { AbRunResult, renderAbReport, summarizeRun } from '../abEvaluation.js';

const baseCar = {
  make: 'Toyota',
  model: 'Corolla',
  year: 2020,
  price: '15000 EUR',
  reason: 'fits the budget',
  strengths: ['reliable'],
  weaknesses: ['boring'],
  budgetCheck: 'within'
};

const baseRun = (overrides: Partial<AbRunResult> = {}): AbRunResult => ({
  model: 'model-a',
  queryId: 'family',
  language: 'it',
  requirements: 'auto familiare',
  latencyMs: 12345.6,
  result: {
    analysis: 'Una buona scelta familiare.',
    cars: [baseCar]
  } as any,
  judge: { verdict: 'PASS (score 80/100)', vote: 80 },
  ...overrides
});

describe('abEvaluation', () => {
  describe('summarizeRun', () => {
    it('reports a complete, budget-compliant run as healthy', () => {
      const summary = summarizeRun(baseRun());

      expect(summary).toEqual({
        model: 'model-a',
        queryId: 'family',
        latencyMs: 12346,
        carCount: 1,
        cars: ['Toyota Corolla 2020'],
        analysisPresent: true,
        structureComplete: true,
        missingFields: [],
        budgetOk: true,
        budgetUnknown: 0,
        judgeVote: 80,
        judgeVerdict: 'PASS (score 80/100)',
        error: null
      });
    });

    it('flags missing fields and unknown prices', () => {
      const run = baseRun({
        result: {
          analysis: 'analisi',
          cars: [
            { make: 'Toyota', model: 'Yaris', year: null, price: '  ', budgetCheck: 'unknown' }
          ]
        } as any,
        judge: null
      });

      const summary = summarizeRun(run);

      expect(summary.structureComplete).toBe(false);
      expect(summary.missingFields).toEqual([
        'cars[0].price',
        'cars[0].reason',
        'cars[0].year',
        'cars[0].strengths',
        'cars[0].weaknesses'
      ]);
      expect(summary.budgetOk).toBe(false);
      expect(summary.budgetUnknown).toBe(1);
      expect(summary.judgeVote).toBeNull();
      expect(summary.judgeVerdict).toBeNull();
      expect(summary.cars).toEqual(['Toyota Yaris']);
    });

    it('treats an empty or missing analysis/cars as incomplete', () => {
      const summary = summarizeRun(baseRun({ result: { analysis: '   ', cars: [] } as any }));

      expect(summary.analysisPresent).toBe(false);
      expect(summary.structureComplete).toBe(false);
      expect(summary.budgetOk).toBe(false);
      expect(summary.carCount).toBe(0);
    });

    it('captures errors when the pipeline failed', () => {
      const summary = summarizeRun(baseRun({ result: null, judge: null, error: 'Ollama Problem. timeout' }));

      expect(summary.error).toBe('Ollama Problem. timeout');
      expect(summary.structureComplete).toBe(false);
      expect(summary.carCount).toBe(0);
    });
  });

  describe('renderAbReport', () => {
    it('renders the summary table and the per-run details', () => {
      const report = renderAbReport([baseRun()], { generatedAt: '2026-12-20T00:00:00.000Z' });

      expect(report).toContain('# Model A/B comparison');
      expect(report).toContain('Generated at: 2026-12-20T00:00:00.000Z');
      expect(report).toContain('| model-a | family | 12.3 s | 1 | within | ok | 80/100 | PASS (score 80/100) |');
      expect(report).toContain('## model-a — family');
      expect(report).toContain('- Cars: Toyota Corolla 2020');
      expect(report).toContain('> Una buona scelta familiare.');
    });

    it('shows errors and degraded runs', () => {
      const degraded = baseRun({
        model: 'model-b',
        result: { analysis: '', cars: [{ make: 'A', model: 'B', year: 2020 }] } as any,
        judge: null
      });
      const failed = baseRun({ model: 'model-b', queryId: 'broken', result: null, judge: null, error: 'boom' });

      const report = renderAbReport([degraded, failed], { generatedAt: 'x' });

      expect(report).toContain('| model-b | family | 12.3 s | 1 | degraded (0 unknown) | missing:');
      expect(report).toContain('| model-b | broken | 12.3 s | 0 | n/a |');
      expect(report).toContain('ERROR: boom');
      expect(report).toContain('- Error: boom');
    });

    it('truncates long analyses and escapes pipes and backslashes in verdicts', () => {
      const longAnalysis = 'x'.repeat(500);
      const run = baseRun({
        result: { analysis: longAnalysis, cars: [baseCar] } as any,
        judge: { verdict: 'FAIL: budget | price \\ 50', vote: 10 }
      });

      const report = renderAbReport([run], { generatedAt: 'x' });

      expect(report).toContain('x'.repeat(400) + '…');
      expect(report).not.toContain('x'.repeat(401));
      expect(report).toContain('FAIL: budget \\| price \\\\ 50');
    });
  });
});
