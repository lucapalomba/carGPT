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
        analysis: 'Good car'
      } as any;

      mockOllamaService.callOllamaDecision.mockResolvedValue(decisionResponse({
        quality: scoreAnswer(8.5),
        requirements_satisfied: noulAnswer(0.95),
        analysis_consistent: noulAnswer(0.9),
        structure_complete: noulAnswer(0.9)
      }));

      const result = await judgeService.evaluateResponse(requirements, mockResponse, 'en');

      expect(result).toEqual({
        verdict: 'PASS (score 90/100)',
        vote: 90,
        completeness: 100,
        passed: true,
        problems: [],
        improvementNotes: [],
        reevaluateRequested: false
      });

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
        cars: [{
          make: 'Porsche',
          model: '911',
          year: 2023,
          type: 'Sports',
          price: '90000',
          strengths: ['Fast'],
          weaknesses: ['Costly'],
          reason: 'Fun'
        }],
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
        vote: 55,
        completeness: 100,
        passed: false,
        problems: ['budget not respected'],
        improvementNotes: [expect.stringContaining("within the user's budget (20000")],
        reevaluateRequested: true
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

      expect(result).toMatchObject({
        verdict: 'FAIL: requirements not satisfied; analysis inconsistent with cars; structure incomplete (score 55/100)',
        vote: 55,
        completeness: 0,
        passed: false,
        reevaluateRequested: true
      });
      expect(result?.problems).toEqual([
        'Analysis is missing or empty',
        'No cars were suggested',
        'requirements not satisfied',
        'analysis inconsistent with cars',
        'structure incomplete'
      ]);
      expect(result?.improvementNotes).toEqual([
        "Choose cars that clearly satisfy the user's requirements and must-have constraints.",
        'Write an analysis that accurately describes the suggested cars without fabricated or mismatched claims.',
        'Provide a non-empty analysis and, for every car, make, model, year, type, price, strengths, weaknesses and reason.',
        'Fill the missing or unparseable fields: Analysis is missing or empty; No cars were suggested'
      ]);
    });

    it('should treat missing answers as the lowest score and failed criteria', async () => {
      mockOllamaService.callOllamaDecision.mockResolvedValue(decisionResponse({}));

      const result = await judgeService.evaluateResponse('req', { cars: [], analysis: '' } as any, 'en');

      expect(result).toMatchObject({
        verdict: 'FAIL: requirements not satisfied; analysis inconsistent with cars; structure incomplete (score 5/100)',
        vote: 5,
        completeness: 0,
        passed: false,
        reevaluateRequested: true
      });
    });

    it('fails and requests re-evaluation when the score is below the pass threshold even if the rubric passes (issue #106)', async () => {
      const completeCar = {
        make: 'Toyota',
        model: 'Corolla',
        year: 2020,
        type: 'Compact',
        price: '10000',
        strengths: ['Reliable'],
        weaknesses: ['Small trunk'],
        reason: 'Good car'
      };
      const mockResponse: SearchResponse = {
        analysis: 'Good car',
        cars: [completeCar]
      } as any;

      mockOllamaService.callOllamaDecision.mockResolvedValue(decisionResponse({
        quality: scoreAnswer(3), // 35
        requirements_satisfied: noulAnswer(0.9),
        analysis_consistent: noulAnswer(0.9),
        structure_complete: noulAnswer(0.9)
      }));

      const result = await judgeService.evaluateResponse('cheap fast car', mockResponse, 'en');

      expect(result).toMatchObject({
        verdict: 'FAIL (score 35/100)',
        vote: 35,
        completeness: 100,
        passed: false,
        problems: [],
        reevaluateRequested: true
      });
      expect(result?.improvementNotes).toEqual([
        'Improve the overall match quality: choose closer cars, verify constraints and keep the response complete.'
      ]);
    });

    it('reports deterministic completeness problems for incomplete cars (issue #106)', async () => {
      const mockResponse: SearchResponse = {
        analysis: 'Some analysis',
        cars: [{
          make: 'Fiat',
          model: 'Panda',
          year: '2020',
          type: 'City',
          price: 'No information',
          strengths: ['Cheap'],
          weaknesses: ['Basic'],
          reason: 'Affordable'
        }]
      } as any;

      mockOllamaService.callOllamaDecision.mockResolvedValue(decisionResponse({
        quality: scoreAnswer(9), // 95
        requirements_satisfied: noulAnswer(0.95),
        analysis_consistent: noulAnswer(0.95),
        structure_complete: noulAnswer(0.95)
      }));

      const result = await judgeService.evaluateResponse('cheap city car', mockResponse, 'en');

      expect(result?.passed).toBe(true);
      expect(result?.completeness).toBe(90);
      expect(result?.problems).toEqual(['Car #1 (Fiat Panda): missing or unparseable price']);
      expect(result?.improvementNotes).toEqual([
        'Fill the missing or unparseable fields: Car #1 (Fiat Panda): missing or unparseable price'
      ]);
      expect(result?.reevaluateRequested).toBe(false);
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
