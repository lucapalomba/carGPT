import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AIService } from '../aiService.js';
import { config } from '../../config/index.js';
import logger from '../../utils/logger.js';
import { clearProviderLinkCache } from '../../utils/providerSearchLinks.js';

// Mock langfuse
vi.mock('../../utils/langfuse.js', () => ({
  langfuse: {
    trace: vi.fn().mockReturnValue({
      update: vi.fn(),
      id: 'mock-trace-id'
    })
  }
}));

import { langfuse } from '../../utils/langfuse.js';

describe('AIService', () => {
  let aiService: AIService;
  let mockOllamaService: any;
  let mockIntentService: any;
  let mockSuggestionService: any;
  let mockElaborationService: any;
  let mockTranslationService: any;
  let mockEnrichmentService: any;
  let mockJudgeService: any;

  beforeEach(() => {
    vi.clearAllMocks();
    // Marketplace link resolution probes candidate URLs with HEAD; stub it so
    // tests never touch the network and always accept the primary candidate.
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
    clearProviderLinkCache();
    
    // Create mocked instances
    mockOllamaService = { verifyOllama: vi.fn() };
    mockIntentService = { determineSearchIntent: vi.fn() };
    mockSuggestionService = { getCarSuggestions: vi.fn() };
    mockElaborationService = { elaborateCars: vi.fn() };
    mockTranslationService = { translateResults: vi.fn() };
    mockEnrichmentService = { enrichCarsWithImages: vi.fn() };
    mockJudgeService = { evaluateResponse: vi.fn() };

    aiService = new AIService(
      mockOllamaService,
      mockIntentService,
      mockSuggestionService,
      mockElaborationService,
      mockTranslationService,
      mockEnrichmentService,
      mockJudgeService
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearProviderLinkCache();
  });

  describe('findCarsWithImages', () => {
    it('should coordinate the search process using sub-services and update trace with judge results', async () => {
      // Setup successful mocks
      const mockIntent = { intent: "search" };
      const mockSuggestions = { choices: [{ make: "Toyota", model: "Corolla", year: 2020 }], analysis: "Original analysis" };
      const mockElaborated = [{ make: "Toyota", model: "Corolla", year: 2020, price: "100" }];
      const mockTranslated = { cars: mockElaborated, analysis: "Translated analysis" };
      const mockEnriched = [{ make: "Toyota", model: "Corolla", year: 2020, price: "100", images: [] }];
      const mockJudgeVerdict = { verdict: 'Perfect', vote: 100 };
      
      const mockTrace = { update: vi.fn(), id: 'trace-123' };
      vi.mocked(langfuse.trace).mockReturnValue(mockTrace as any);

      vi.mocked(mockOllamaService.verifyOllama).mockResolvedValue(true);
      vi.mocked(mockIntentService.determineSearchIntent).mockResolvedValue(mockIntent);
      vi.mocked(mockSuggestionService.getCarSuggestions).mockResolvedValue(mockSuggestions);
      vi.mocked(mockElaborationService.elaborateCars).mockResolvedValue(mockElaborated);
      vi.mocked(mockTranslationService.translateResults).mockResolvedValue(mockTranslated as any);
      vi.mocked(mockEnrichmentService.enrichCarsWithImages).mockResolvedValue(mockEnriched as any);
      vi.mocked(mockJudgeService.evaluateResponse).mockResolvedValue(mockJudgeVerdict);

      const result = await aiService.findCarsWithImages('I need a reliable car', 'en', 'session-123');

      expect(mockIntentService.determineSearchIntent).toHaveBeenCalledWith('I need a reliable car', 'en', mockTrace);
      expect(mockJudgeService.evaluateResponse).toHaveBeenCalledWith('I need a reliable car', expect.anything(), 'en', mockTrace);
      
      // Verify trace update with judge results
      expect(mockTrace.update).toHaveBeenCalledWith(expect.objectContaining({
        metadata: expect.objectContaining({
          judgeVerdict: 'Perfect',
          judgeScore: 100,
          judgeAttempts: 1
        }),
        tags: ['JUDGE_PASSED']
      }));

      expect(result.cars).toHaveLength(1);
      expect(result.judge).toEqual({ verdict: 'Perfect', vote: 100, attempts: 1 });
    });

    it('re-evaluates the whole workflow with the judge improvement notes (issue #106)', async () => {
      const mockIntent = { intent: 'search' };
      const mockSuggestions = { choices: [{ make: 'Toyota', model: 'Corolla', year: 2020 }], analysis: 'Original analysis' };
      const mockElaborated = [{ make: 'Toyota', model: 'Corolla', year: 2020, price: '100' }];
      const mockTranslated = { cars: mockElaborated, analysis: 'Translated analysis' };
      const mockEnriched = [{ make: 'Toyota', model: 'Corolla', year: 2020, price: '100', images: [] }];
      const mockTrace = { update: vi.fn(), id: 'trace-123' };
      vi.mocked(langfuse.trace).mockReturnValue(mockTrace as any);

      vi.mocked(mockIntentService.determineSearchIntent).mockResolvedValue(mockIntent);
      vi.mocked(mockSuggestionService.getCarSuggestions).mockResolvedValue(mockSuggestions);
      vi.mocked(mockElaborationService.elaborateCars).mockResolvedValue(mockElaborated);
      vi.mocked(mockTranslationService.translateResults).mockResolvedValue(mockTranslated as any);
      vi.mocked(mockEnrichmentService.enrichCarsWithImages).mockResolvedValue(mockEnriched as any);
      vi.mocked(mockJudgeService.evaluateResponse)
        .mockResolvedValueOnce({
          verdict: 'FAIL: requirements not satisfied (score 30/100)',
          vote: 30,
          completeness: 55,
          passed: false,
          problems: ['requirements not satisfied'],
          improvementNotes: ['Pick cars that match the family budget.'],
          reevaluateRequested: true
        })
        .mockResolvedValueOnce({
          verdict: 'PASS (score 85/100)',
          vote: 85,
          completeness: 100,
          passed: true,
          problems: [],
          improvementNotes: [],
          reevaluateRequested: false
        });

      const result = await aiService.findCarsWithImages('I need a reliable car', 'en', 'session-123');

      expect(mockJudgeService.evaluateResponse).toHaveBeenCalledTimes(2);
      expect(mockIntentService.determineSearchIntent).toHaveBeenCalledTimes(2);
      const secondIntentInput = vi.mocked(mockIntentService.determineSearchIntent).mock.calls[1][0];
      expect(secondIntentInput).toContain('I need a reliable car');
      expect(secondIntentInput).toContain('JUDGE FEEDBACK FROM PREVIOUS ATTEMPT');
      expect(secondIntentInput).toContain('- Pick cars that match the family budget.');
      expect(vi.mocked(mockSuggestionService.getCarSuggestions).mock.calls[1][1]).toBe(secondIntentInput);
      expect(result.judge).toMatchObject({ vote: 85, passed: true, attempts: 2 });
      expect(mockTrace.update).toHaveBeenCalledWith(expect.objectContaining({
        metadata: expect.objectContaining({
          judgeScore: 85,
          judgeCompleteness: 100,
          judgePassed: true,
          judgeAttempts: 2
        }),
        tags: ['JUDGE_PASSED']
      }));
    });

    it('keeps the best-scoring attempt when re-evaluation does not improve (issue #106)', async () => {
      const mockElaborated = [{ make: 'Toyota', model: 'Corolla', year: 2020, price: '100' }];
      vi.mocked(mockIntentService.determineSearchIntent).mockResolvedValue({ intent: 'search' });
      vi.mocked(mockSuggestionService.getCarSuggestions).mockResolvedValue({ choices: [{ make: 'Toyota', model: 'Corolla', year: 2020 }], analysis: 'a' });
      vi.mocked(mockElaborationService.elaborateCars).mockResolvedValue(mockElaborated);
      vi.mocked(mockTranslationService.translateResults).mockResolvedValue({ cars: mockElaborated, analysis: 'a' } as any);
      vi.mocked(mockEnrichmentService.enrichCarsWithImages).mockImplementation(async (cars: any) => cars);
      vi.mocked(mockJudgeService.evaluateResponse)
        .mockResolvedValueOnce({ verdict: 'FAIL (score 50/100)', vote: 50, passed: false, reevaluateRequested: true, improvementNotes: ['Try again'] })
        .mockResolvedValueOnce({ verdict: 'FAIL (score 30/100)', vote: 30, passed: false, reevaluateRequested: true, improvementNotes: ['Try again'] });

      const result = await aiService.findCarsWithImages('req', 'en', 'sess');

      expect(mockJudgeService.evaluateResponse).toHaveBeenCalledTimes(2);
      expect(result.judge).toMatchObject({ vote: 50, attempts: 2 });
    });

    it('does not re-evaluate when JUDGE_MAX_REEVALUATIONS is 0 (issue #106)', async () => {
      const previous = config.judge.maxReevaluations;
      config.judge.maxReevaluations = 0;
      try {
        const mockElaborated = [{ make: 'Toyota', model: 'Corolla', year: 2020, price: '100' }];
        vi.mocked(mockIntentService.determineSearchIntent).mockResolvedValue({ intent: 'search' });
        vi.mocked(mockSuggestionService.getCarSuggestions).mockResolvedValue({ choices: [{ make: 'Toyota', model: 'Corolla', year: 2020 }], analysis: 'a' });
        vi.mocked(mockElaborationService.elaborateCars).mockResolvedValue(mockElaborated);
        vi.mocked(mockTranslationService.translateResults).mockResolvedValue({ cars: mockElaborated, analysis: 'a' } as any);
        vi.mocked(mockEnrichmentService.enrichCarsWithImages).mockImplementation(async (cars: any) => cars);
        vi.mocked(mockJudgeService.evaluateResponse).mockResolvedValue({
          verdict: 'FAIL (score 20/100)', vote: 20, passed: false, reevaluateRequested: true, improvementNotes: ['Try again']
        });

        await aiService.findCarsWithImages('req', 'en', 'sess');

        expect(mockIntentService.determineSearchIntent).toHaveBeenCalledTimes(1);
        expect(mockJudgeService.evaluateResponse).toHaveBeenCalledTimes(1);
      } finally {
        config.judge.maxReevaluations = previous;
      }
    });

    it('should propagate errors', async () => {
      vi.mocked(mockOllamaService.verifyOllama).mockResolvedValue(true);
      vi.mocked(mockIntentService.determineSearchIntent).mockRejectedValue(new Error('Intent failed'));
      await expect(aiService.findCarsWithImages('req', 'en', 'sess')).rejects.toThrow('Intent failed');
    });
  });

  describe('refineCarsWithImages', () => {
    it('should coordinate the refinement process with empty pinned cars', async () => {
      const mockIntent = { intent: "refine" };
      const mockSuggestions = { choices: [], analysis: "Refine analysis" };
      const mockTranslated = { cars: [], analysis: "Translated refine" };
      const mockEnriched: any[] = [];

      vi.mocked(mockIntentService.determineSearchIntent).mockResolvedValue(mockIntent);
      vi.mocked(mockSuggestionService.getCarSuggestions).mockResolvedValue(mockSuggestions);
      vi.mocked(mockElaborationService.elaborateCars).mockResolvedValue([]); 
      vi.mocked(mockTranslationService.translateResults).mockResolvedValue(mockTranslated as any);
      vi.mocked(mockEnrichmentService.enrichCarsWithImages).mockResolvedValue(mockEnriched as any);

      const result = await aiService.refineCarsWithImages('feedback', 'en', 'sess', 'context', []);
      
      const expectedRefinementContext = [
        '# REFINEMENT CONTEXT',
        'context',
        '',
        '# LATEST FEEDBACK',
        'feedback'
      ].join('\n');

      expect(mockIntentService.determineSearchIntent).toHaveBeenCalledWith(expectedRefinementContext, 'en', expect.anything());
      expect(mockSuggestionService.getCarSuggestions).toHaveBeenCalledWith(
        mockIntent, 
        expectedRefinementContext, 
        '', 
        expect.anything()
      );
      expect(result.cars).toEqual([]);
      expect(result.searchIntent).toEqual(mockIntent);
      expect(result.suggestions).toEqual(mockSuggestions);
    });

    it('should coordinate the refinement process with pinned cars', async () => {
      const mockIntent = { intent: "refine" };
      const pinnedCars = [{ make: "Tesla", model: "Model 3", year: 2022 }];
      const mockSuggestions = { choices: [{ make: "BMW", model: "i3", year: 2021 }], analysis: "New suggestions" };
      const mockElaborated = [
        { make: "Tesla", model: "Model 3", year: 2022, pinned: true, price: "40k" },
        { make: "BMW", model: "i3", year: 2021, price: "35k" }
      ];
      const mockTranslated = { cars: mockElaborated, analysis: "Translated suggestions" };

      vi.mocked(mockIntentService.determineSearchIntent).mockResolvedValue(mockIntent);
      vi.mocked(mockSuggestionService.getCarSuggestions).mockResolvedValue(mockSuggestions);
      vi.mocked(mockElaborationService.elaborateCars).mockResolvedValue(mockElaborated);
      vi.mocked(mockTranslationService.translateResults).mockResolvedValue(mockTranslated as any);
      vi.mocked(mockEnrichmentService.enrichCarsWithImages).mockResolvedValue(mockElaborated as any);

      const result = await aiService.refineCarsWithImages('electric only', 'en', 'sess', 'context', pinnedCars as any);
      
      const expectedRefinementContext = [
        '# REFINEMENT CONTEXT',
        'context',
        '',
        '# LATEST FEEDBACK',
        'electric only'
      ].join('\n');

      expect(mockIntentService.determineSearchIntent).toHaveBeenCalledWith(expectedRefinementContext, 'en', expect.anything());
      expect(mockSuggestionService.getCarSuggestions).toHaveBeenCalledWith(
        mockIntent, 
        expectedRefinementContext, 
        expect.stringContaining('Tesla Model 3 (2022)'), 
        expect.anything()
      );
      
      expect(mockElaborationService.elaborateCars).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ make: "Tesla", pinned: true }),
          expect.objectContaining({ make: "BMW" })
        ]),
        mockIntent,
        expect.anything()
      );
      
      expect(result.cars).toHaveLength(2);
      expect(result.cars[0].pinned).toBe(true);
      expect(result.searchIntent).toEqual(mockIntent);
      expect(result.suggestions).toEqual(mockSuggestions);
    });

    it('should propagate errors in refinement', async () => {
      vi.mocked(mockIntentService.determineSearchIntent).mockRejectedValue(new Error('Refine error'));
      await expect(aiService.refineCarsWithImages('feedback', 'en', 'sess', 'ctx')).rejects.toThrow('Refine error');
    });

    it('re-evaluates refinement with the judge improvement notes (issue #106)', async () => {
      const mockElaborated = [{ make: 'Toyota', model: 'Corolla', year: 2020, price: '100' }];
      vi.mocked(mockIntentService.determineSearchIntent).mockResolvedValue({ intent: 'refine' });
      vi.mocked(mockSuggestionService.getCarSuggestions).mockResolvedValue({ choices: [{ make: 'Toyota', model: 'Corolla', year: 2020 }], analysis: 'a' });
      vi.mocked(mockElaborationService.elaborateCars).mockResolvedValue(mockElaborated);
      vi.mocked(mockTranslationService.translateResults).mockResolvedValue({ cars: mockElaborated, analysis: 'a' } as any);
      vi.mocked(mockEnrichmentService.enrichCarsWithImages).mockImplementation(async (cars: any) => cars);
      vi.mocked(mockJudgeService.evaluateResponse)
        .mockResolvedValueOnce({ verdict: 'FAIL (score 40/100)', vote: 40, passed: false, reevaluateRequested: true, improvementNotes: ['Stay within the smaller budget.'] })
        .mockResolvedValueOnce({ verdict: 'PASS (score 80/100)', vote: 80, passed: true, reevaluateRequested: false, improvementNotes: [] });

      const result = await aiService.refineCarsWithImages('cheaper', 'en', 'sess', 'ctx');

      expect(mockJudgeService.evaluateResponse).toHaveBeenCalledTimes(2);
      const secondContext = vi.mocked(mockIntentService.determineSearchIntent).mock.calls[1][0];
      expect(secondContext).toContain('# LATEST FEEDBACK\ncheaper');
      expect(secondContext).toContain('JUDGE FEEDBACK FROM PREVIOUS ATTEMPT');
      expect(secondContext).toContain('- Stay within the smaller budget.');
      expect(result.judge).toMatchObject({ vote: 80, passed: true, attempts: 2 });
    });
  });

  describe('retry logic', () => {
    it('should succeed if a step fails once but succeeds on retry', async () => {
      const mockIntent = { intent: "search" };
      
      // First call fails, second succeeds
      vi.mocked(mockIntentService.determineSearchIntent)
        .mockRejectedValueOnce(new Error('Transient error'))
        .mockResolvedValueOnce(mockIntent);
      
      // Mock other services to succeed
      vi.mocked(mockSuggestionService.getCarSuggestions).mockResolvedValue({ choices: [], analysis: "" });
      vi.mocked(mockElaborationService.elaborateCars).mockResolvedValue([]);
      vi.mocked(mockTranslationService.translateResults).mockResolvedValue({ cars: [], analysis: "" } as any);
      vi.mocked(mockEnrichmentService.enrichCarsWithImages).mockResolvedValue([] as any);

      const result = await aiService.findCarsWithImages('req', 'en', 'sess');
      
      expect(result.success).toBe(true);
      expect(mockIntentService.determineSearchIntent).toHaveBeenCalledTimes(2);
    });

    it('should fail after max retries', async () => {
      vi.mocked(mockIntentService.determineSearchIntent).mockRejectedValue(new Error('Permanent error'));
      
      // Default retry count is 2, so 3 attempts total
      await expect(aiService.findCarsWithImages('req', 'en', 'sess')).rejects.toThrow('Permanent error');
      expect(mockIntentService.determineSearchIntent).toHaveBeenCalledTimes(3);
    });
  });

  describe('public helpers', () => {
    it('verify delegates to the ollama service', async () => {
      vi.mocked(mockOllamaService.verifyOllama).mockResolvedValue(true);
      await expect(aiService.verify()).resolves.toBe(true);
      expect(mockOllamaService.verifyOllama).toHaveBeenCalled();
    });
  });

  describe('budget enforcement', () => {
    const setupHappyPath = (searchIntent: any, elaborated: any[]) => {
      vi.mocked(mockIntentService.determineSearchIntent).mockResolvedValue(searchIntent);
      vi.mocked(mockSuggestionService.getCarSuggestions).mockResolvedValue({ choices: [], analysis: 'a' });
      vi.mocked(mockElaborationService.elaborateCars).mockResolvedValue(elaborated);
      // Echo back whatever the budget filter forwarded to the translator
      vi.mocked(mockTranslationService.translateResults).mockImplementation(
        async (input: any) => ({ cars: input.cars, analysis: input.analysis }) as any
      );
      vi.mocked(mockEnrichmentService.enrichCarsWithImages).mockImplementation(async (cars: any) => cars);
      vi.mocked(mockJudgeService.evaluateResponse).mockResolvedValue({ verdict: 'ok', vote: 80 });
    };

    it('excludes cars above the parsed budget and keeps unpriced cars', async () => {
      const expensive = { make: 'Porsche', model: '911', year: 2023, price: '120000' };
      const affordable = { make: 'Fiat', model: 'Panda', year: 2020, price: '12000' };
      const unknown = { make: 'Old', model: 'Timer', year: 1970 };
      setupHappyPath(
        { constraints: { budget: '30000' } },
        [expensive, affordable, unknown]
      );

      const result = await aiService.findCarsWithImages('req', 'en', 'sess');

      expect(result.cars).toHaveLength(2);
      expect(result.cars.map(c => c.make)).toEqual(expect.arrayContaining(['Fiat', 'Old']));
      expect(result.cars.map(c => c.make)).not.toContain('Porsche');
    });

    it('keeps every car when no budget is expressed', async () => {
      const cars = [
        { make: 'A', model: 'X', year: 2020, price: '10000' },
        { make: 'B', model: 'Y', year: 2021, price: '90000' }
      ];
      setupHappyPath({ constraints: {} }, cars);

      const result = await aiService.findCarsWithImages('req', 'en', 'sess');

      expect(result.cars).toHaveLength(2);
    });

    it('preserves pinned cars even when they exceed the budget during refinement', async () => {
      const pinned = { make: 'Porsche', model: '911', year: 2023, price: '150000', pinned: true };
      const overBudget = { make: 'Jaguar', model: 'F-Type', year: 2022, price: '90000' };
      const withinBudget = { make: 'Fiat', model: 'Panda', year: 2020, price: '12000' };

      vi.mocked(mockIntentService.determineSearchIntent).mockResolvedValue({ constraints: { budget: '30000' } });
      vi.mocked(mockSuggestionService.getCarSuggestions).mockResolvedValue({ choices: [], analysis: 'a' });
      vi.mocked(mockElaborationService.elaborateCars).mockResolvedValue([pinned, overBudget, withinBudget]);
      vi.mocked(mockTranslationService.translateResults).mockImplementation(
        async (input: any) => ({ cars: input.cars, analysis: input.analysis }) as any
      );
      vi.mocked(mockEnrichmentService.enrichCarsWithImages).mockImplementation(async (c: any) => c);
      vi.mocked(mockJudgeService.evaluateResponse).mockResolvedValue({ verdict: 'ok', vote: 80 });

      const result = await aiService.refineCarsWithImages('feedback', 'en', 'sess', 'ctx', [pinned] as any);

      const makes = result.cars.map(c => c.make);
      expect(makes).toContain('Porsche'); // pinned preserved despite over-budget
      expect(makes).toContain('Fiat');
      expect(makes).not.toContain('Jaguar');
    });
  });

  describe('marketplace search links', () => {
    const setup = (searchIntent: any, elaborated: any[]) => {
      vi.mocked(mockIntentService.determineSearchIntent).mockResolvedValue(searchIntent);
      vi.mocked(mockSuggestionService.getCarSuggestions).mockResolvedValue({ choices: [], analysis: 'a' });
      vi.mocked(mockElaborationService.elaborateCars).mockResolvedValue(elaborated);
      vi.mocked(mockTranslationService.translateResults).mockImplementation(
        async (input: any) => ({ cars: input.cars, analysis: input.analysis }) as any
      );
      vi.mocked(mockEnrichmentService.enrichCarsWithImages).mockImplementation(async (cars: any) => cars);
      vi.mocked(mockJudgeService.evaluateResponse).mockResolvedValue({ verdict: 'ok', vote: 80 });
    };

    it('attaches deterministic provider links built from make/model, budget and country', async () => {
      const car = { make: 'Volkswagen', model: 'Golf', year: 2018, price: '16000 EUR' };
      // The intent step returns ISO alpha-3 codes ("ITA") in practice
      setup({ user_country: 'ITA', constraints: { budget: '20.000 EUR' } }, [car]);

      const result = await aiService.findCarsWithImages('req', 'it', 'sess');

      expect(result.cars[0].search_links).toEqual([
        {
          provider: 'autoscout24',
          label: 'Vedi su AutoScout24',
          url: 'https://www.autoscout24.it/lst/volkswagen/golf?atype=C&cy=I&priceto=20000&fregfrom=2018&sort=price&desc=0'
        },
        {
          provider: 'automobile-it',
          label: 'Vedi su automobile.it',
          url: 'https://www.automobile.it/vw-golf-20000?immatricolazione=2018'
        }
      ]);
    });

    it('only links AutoScout24 outside Italy and still links pinned cars on refine', async () => {
      const pinned = { make: 'Fiat', model: 'Panda', year: 2019, price: '15000 EUR', pinned: true };
      const car = { make: 'Toyota', model: 'Yaris', year: 2020, price: '16000 EUR' };
      setup({ user_country: 'DE', constraints: { budget: '20000' } }, [car]);
      // Refinement elaborates the pinned cars plus the new suggestions
      vi.mocked(mockElaborationService.elaborateCars).mockImplementation(async (cars: any) => cars);
      vi.mocked(mockSuggestionService.getCarSuggestions).mockResolvedValue({ choices: [car], analysis: 'a' });

      const result = await aiService.refineCarsWithImages('feedback', 'de', 'sess', 'ctx', [pinned] as any);

      const pinned_out = result.cars.find(c => c.make === 'Fiat');
      const suggested = result.cars.find(c => c.make === 'Toyota');
      expect(pinned_out?.search_links?.[0].provider).toBe('autoscout24');
      expect(pinned_out?.search_links?.[0].url).toContain('https://www.autoscout24.de/lst/fiat/panda');
      expect(suggested?.search_links?.every(l => l.provider === 'autoscout24')).toBe(true);
      expect(suggested?.search_links?.[0].url).toContain('https://www.autoscout24.de/lst/toyota/yaris');
    });
  });
});
