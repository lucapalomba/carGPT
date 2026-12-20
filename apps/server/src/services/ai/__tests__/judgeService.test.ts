import { describe, it, expect, vi, beforeEach } from 'vitest';
import { JudgeService } from '../judgeService.js';
import { SearchResponse } from '../types.js';
import logger from '../../../utils/logger.js';

const decisionResponse = (answers: Record<string, any>) => ({
  model: 'nimble',
  answers,
  usage: { input_tokens: 100, output_tokens: 2 }
});

const scoreAnswer = (score: number) => ({
  type: 'score' as const,
  score,
  legend: { '0': '0-10', '9': '91-100' },
  probabilities: { '0': 0.1, '9': 0.9 },
  confidence: 0.8
});

const noulAnswer = (noul: number) => ({ type: 'noul' as const, noul });

describe('JudgeService', () => {
  let judgeService: JudgeService;
  let mockOllamaService: any;

  beforeEach(() => {
    vi.clearAllMocks();
    mockOllamaService = { callOllamaDecision: vi.fn() };
    judgeService = new JudgeService(mockOllamaService);
  });

  describe('evaluateResponse', () => {
    it('should evaluate a clean response as PASS with the mapped vote', async () => {
      const requirements = 'cheap fast car';
      const mockResponse: SearchResponse = {
        cars: [{ make: 'Toyota', model: 'Corolla', year: 2020, price: '10000' }],
        analysis: 'Good car'
      } as any;

      mockOllamaService.callOllamaDecision.mockResolvedValue(decisionResponse({
        quality: scoreAnswer(8.5),
        requirements_satisfied: noulAnswer(0.95),
        analysis_consistent: noulAnswer(0.9),
        structure_complete: noulAnswer(0.9)
      }));

      const result = await judgeService.evaluateResponse(requirements, mockResponse, 'en');

      expect(result).toEqual({ verdict: 'PASS (score 90/100)', vote: 90 });

      const [state, questions, options] = mockOllamaService.callOllamaDecision.mock.calls[0];
      expect(state).toEqual({
        user_requirements: requirements,
        language: 'en',
        response: {
          analysis: 'Good car',
          cars: mockResponse.cars
        }
      });
      expect(questions.quality.type).toBe('score');
      expect(questions.quality.criteria).toHaveLength(10);
      expect(questions.budget_respected).toBeUndefined();
      expect(options).toEqual({
        model: expect.any(String),
        trace: undefined,
        operationName: 'judge_evaluation'
      });
    });

    it('should penalize a budget violation by 20 points and report it in the verdict', async () => {
      const mockResponse: SearchResponse = {
        analysis: 'Expensive car',
        cars: [{ make: 'Porsche', model: '911', year: 2023, price: '90000' }],
        searchIntent: { constraints: { budget: '20000' } }
      } as any;

      mockOllamaService.callOllamaDecision.mockResolvedValue(decisionResponse({
        quality: scoreAnswer(7), // 75 before the penalty
        requirements_satisfied: noulAnswer(0.9),
        analysis_consistent: noulAnswer(0.9),
        structure_complete: noulAnswer(0.9),
        budget_respected: noulAnswer(0.1)
      }));

      const result = await judgeService.evaluateResponse('under 20000', mockResponse, 'en');

      expect(result).toEqual({
        verdict: 'FAIL: budget not respected (score 55/100)',
        vote: 55
      });
      const [, questions] = mockOllamaService.callOllamaDecision.mock.calls[0];
      expect(questions.budget_respected).toBeDefined();
      expect(questions.budget_respected.instructions).toContain('20000');
    });

    it('should list every failed rubric criterion in the verdict', async () => {
      const mockResponse: SearchResponse = { cars: [], analysis: '' } as any;

      mockOllamaService.callOllamaDecision.mockResolvedValue(decisionResponse({
        quality: scoreAnswer(5), // 55
        requirements_satisfied: noulAnswer(0.1),
        analysis_consistent: noulAnswer(0.2),
        structure_complete: noulAnswer(0.2)
      }));

      const result = await judgeService.evaluateResponse('cheap fast car', mockResponse, 'en');

      expect(result).toEqual({
        verdict: 'FAIL: requirements not satisfied; analysis inconsistent with cars; structure incomplete (score 55/100)',
        vote: 55
      });
    });

    it('should treat missing answers as the lowest score and failed criteria', async () => {
      mockOllamaService.callOllamaDecision.mockResolvedValue(decisionResponse({}));

      const result = await judgeService.evaluateResponse('req', { cars: [], analysis: '' } as any, 'en');

      expect(result).toEqual({
        verdict: 'FAIL: requirements not satisfied; analysis inconsistent with cars; structure incomplete (score 5/100)',
        vote: 5
      });
    });

    it('should update trace score if trace is provided', async () => {
      const requirements = 'cheap fast car';
      const mockResponse: SearchResponse = { cars: [] } as any;
      const mockTrace = {
        update: vi.fn(),
        score: vi.fn(),
        id: 'trace-1'
      };

      mockOllamaService.callOllamaDecision.mockResolvedValue(decisionResponse({
        quality: scoreAnswer(8), // 85
        requirements_satisfied: noulAnswer(0.9),
        analysis_consistent: noulAnswer(0.9),
        structure_complete: noulAnswer(0.9)
      }));

      await judgeService.evaluateResponse(requirements, mockResponse, 'en', mockTrace);

      expect(mockTrace.score).toHaveBeenCalledWith({
        name: 'judge-score',
        value: 0.85,
        comment: 'PASS (score 85/100)'
      });
    });

    it('should handle evaluation errors gracefully', async () => {
      const requirements = 'cheap fast car';
      const mockResponse: SearchResponse = { cars: [] } as any;

      mockOllamaService.callOllamaDecision.mockRejectedValue(new Error('Ollama failed'));

      const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => logger);

      const result = await judgeService.evaluateResponse(requirements, mockResponse, 'en');

      expect(result).toBeNull();
      expect(errorSpy).toHaveBeenCalledWith(
        'Judge evaluation failed',
        expect.objectContaining({ error: 'Ollama failed' })
      );
      errorSpy.mockRestore();
    });

    it('should handle non-Error rejection values', async () => {
      mockOllamaService.callOllamaDecision.mockRejectedValue('string failure');
      const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => logger);

      const result = await judgeService.evaluateResponse('req', { cars: [] } as any, 'en');

      expect(result).toBeNull();
      expect(errorSpy).toHaveBeenCalledWith(
        'Judge evaluation failed',
        expect.objectContaining({ error: 'string failure' })
      );
      errorSpy.mockRestore();
    });
  });
});
