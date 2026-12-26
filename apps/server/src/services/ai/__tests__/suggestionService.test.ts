import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { SuggestionService } from '../suggestionService.js';
import { config } from '../../../config/index.js';
import { CATALOG_TOOL_NAME } from '../../../utils/catalogFilters.js';

describe('SuggestionService', () => {
  let suggestionService: SuggestionService;
  let mockOllamaService: any;
  let mockPromptService: any;
  let mockCatalogService: any;
  let mockTrace: any;
  const originalMode = config.catalog.mode;

  beforeEach(() => {
    vi.clearAllMocks();
    config.catalog.mode = 'off';
    mockOllamaService = { callOllamaStructured: vi.fn(), callOllamaWithTools: vi.fn() };
    mockPromptService = { loadTemplate: vi.fn().mockImplementation((name: string) => `template:${name}`) };
    mockCatalogService = {
      isAvailable: vi.fn().mockReturnValue(true),
      searchModels: vi.fn().mockReturnValue({
        market: 'uk',
        country: 'gb',
        condition: 'used',
        applied: ['bodyTypes'],
        relaxed: [],
        candidates: [
          {
            id: 'volkswagen/golf',
            make: 'Volkswagen',
            model: 'Golf',
            taxonomy: 'register',
            kind: 'car',
            bodyTypes: ['hatchback'],
            condition: 'used',
            market: 'uk',
            currency: 'GBP',
            listings: 500,
            priceP25: 7990,
            priceMedian: 13495,
            priceP75: 20291,
            priceEurMedian: 15789,
            yearMedian: 2019,
            mileageKmMedian: 90000,
            powerHpMedian: 148,
            popularityDecile: 2,
            fuelTop: ['Petrol'],
            transmissionTop: ['Automatic'],
            bodyTop: ['Hatchback']
          }
        ]
      })
    };
    mockTrace = { span: vi.fn().mockReturnValue({ end: vi.fn(), update: vi.fn(), id: '1' }) };
    suggestionService = new SuggestionService(mockOllamaService, mockPromptService, mockCatalogService);
  });

  afterEach(() => {
    config.catalog.mode = originalMode;
  });

  describe('getCarSuggestions (catalog off)', () => {
    it('should call Ollama and return suggestions', async () => {
      const searchIntent = { intent: "search" };
      const requirements = "family car";
      const mockResult = { choices: [] };

      mockOllamaService.callOllamaStructured.mockResolvedValue(mockResult);

      const result = await suggestionService.getCarSuggestions(searchIntent, requirements, '', mockTrace);

      expect(mockPromptService.loadTemplate).toHaveBeenCalledWith('cars_suggestions.md');
      expect(mockOllamaService.callOllamaStructured).toHaveBeenCalled();
      expect(mockOllamaService.callOllamaWithTools).not.toHaveBeenCalled();
      expect(mockCatalogService.searchModels).not.toHaveBeenCalled();
      expect(result).toEqual(mockResult);
    });

    it('includes the pinned cars prompt when provided', async () => {
      mockOllamaService.callOllamaStructured.mockResolvedValue({ choices: [] });

      await suggestionService.getCarSuggestions({ intent: 'search' }, 'family car', 'PINNED CARS HINT', mockTrace);

      const messages = mockOllamaService.callOllamaStructured.mock.calls[0][0];
      expect(messages).toEqual(
        expect.arrayContaining([expect.objectContaining({ content: 'PINNED CARS HINT' })])
      );
    });

    it('normalizes string match scores to numbers (issue #231)', async () => {
      const choice = {
        make: 'Toyota',
        model: 'Corolla',
        year: 2020,
        configuration: 'Sedan',
        precise_model: 'Toyota Corolla',
        pinned: false,
        constraints_satisfaction: {},
        percentage: '97',
      };
      mockOllamaService.callOllamaStructured.mockResolvedValue({
        analysis: 'ok',
        choices: [choice],
        pinned_cars: [choice],
      });

      const result = await suggestionService.getCarSuggestions({ intent: 'search' }, 'family car', '', mockTrace);

      expect(result.choices[0].percentage).toBe(97);
      expect(result.pinned_cars[0].percentage).toBe(97);
    });

    it('ends the span with an error and rethrows when Ollama fails', async () => {
      const spanEnd = vi.fn();
      mockTrace.span.mockReturnValue({ end: spanEnd, update: vi.fn(), id: '1' });
      mockOllamaService.callOllamaStructured.mockRejectedValue(new Error('ollama down'));

      await expect(
        suggestionService.getCarSuggestions({ intent: 'search' }, 'family car', '', mockTrace)
      ).rejects.toThrow('ollama down');

      expect(spanEnd).toHaveBeenCalledWith(expect.objectContaining({ level: 'ERROR' }));
    });
  });

  describe('getCarSuggestions (catalog prompt arm)', () => {
    it('injects candidates retrieved from the catalog into the prompt', async () => {
      config.catalog.mode = 'prompt';
      mockOllamaService.callOllamaStructured.mockResolvedValue({ choices: [] });
      const intent = {
        user_country: 'ITA',
        primary_focus: 'family car',
        constraints: { budget: '25000 EUR', must_have: ['family', 'hybrid'] }
      };

      await suggestionService.getCarSuggestions(intent, 'family car', '', mockTrace);

      expect(mockCatalogService.searchModels).toHaveBeenCalledWith(
        expect.objectContaining({ country: 'ITA', priceMax: 25000, bodyTypes: expect.arrayContaining(['suv', 'wagon']) })
      );
      const messages = mockOllamaService.callOllamaStructured.mock.calls[0][0];
      const block = messages.find((m: any) => typeof m.content === 'string' && m.content.includes('REFERENCE CATALOG'));
      expect(block).toBeDefined();
      expect(block.content).toContain('volkswagen/golf');
      expect(messages[messages.length - 1]).toEqual({ role: 'user', content: 'family car' });
    });

    it('falls back to LLM knowledge when the catalog database is unavailable', async () => {
      config.catalog.mode = 'prompt';
      mockCatalogService.isAvailable.mockReturnValue(false);
      mockOllamaService.callOllamaStructured.mockResolvedValue({ choices: [] });

      await suggestionService.getCarSuggestions({ user_country: 'ITA' }, 'family car', '', mockTrace);

      expect(mockCatalogService.searchModels).not.toHaveBeenCalled();
      const messages = mockOllamaService.callOllamaStructured.mock.calls[0][0];
      expect(messages.some((m: any) => String(m.content).includes('REFERENCE CATALOG'))).toBe(false);
    });
  });

  describe('getCarSuggestions (catalog tool arm)', () => {
    it('runs the tool loop and passes the catalog tool to Ollama', async () => {
      config.catalog.mode = 'tool';
      mockOllamaService.callOllamaWithTools.mockImplementation(async (_messages: any, _schema: any, _tools: any, executeTool: any) => {
        const toolResult = await executeTool(CATALOG_TOOL_NAME, { country: 'ITA', priceMax: 25000 });
        expect(toolResult).toEqual(
          expect.objectContaining({
            market: 'uk',
            candidates: [expect.objectContaining({ id: 'volkswagen/golf', price: 13495 })]
          })
        );
        return { result: { choices: [] }, toolCalls: [{ name: CATALOG_TOOL_NAME, arguments: { country: 'ITA' }, resultBytes: 42 }] };
      });

      const result = await suggestionService.getCarSuggestions({ user_country: 'ITA' }, 'family car', '', mockTrace);

      expect(mockOllamaService.callOllamaWithTools).toHaveBeenCalledTimes(1);
      const [, , tools] = mockOllamaService.callOllamaWithTools.mock.calls[0];
      expect(tools).toHaveLength(1);
      expect(tools[0].function.name).toBe(CATALOG_TOOL_NAME);
      const messages = mockOllamaService.callOllamaWithTools.mock.calls[0][0];
      expect(messages.some((m: any) => m.content === 'template:catalog-tool.md')).toBe(true);
      expect(mockCatalogService.searchModels).toHaveBeenCalledWith(expect.objectContaining({ country: 'ITA', priceMax: 25000 }));
      expect(result).toEqual({ choices: [] });
      expect(mockTrace.span.mock.results[0].value.end).toHaveBeenCalledWith(
        expect.objectContaining({ metadata: expect.objectContaining({ catalogMode: 'tool', catalogToolCalls: 1 }) })
      );
    });

    it('answers unknown tools and invalid arguments with an error payload', async () => {
      config.catalog.mode = 'tool';
      mockOllamaService.callOllamaWithTools.mockImplementation(async (_messages: any, _schema: any, _tools: any, executeTool: any) => {
        await expect(executeTool('drop_tables', {})).resolves.toEqual({ error: 'Unknown tool: drop_tables' });
        const invalid = await executeTool(CATALOG_TOOL_NAME, { condition: 'broken' });
        expect((invalid as any).error).toContain('Invalid arguments');
        return { result: { choices: [] }, toolCalls: [] };
      });

      await suggestionService.getCarSuggestions({ user_country: 'ITA' }, 'family car', '', mockTrace);

      expect(mockCatalogService.searchModels).not.toHaveBeenCalled();
    });

    it('falls back to the plain structured call when the catalog database is unavailable', async () => {
      config.catalog.mode = 'tool';
      mockCatalogService.isAvailable.mockReturnValue(false);
      mockOllamaService.callOllamaStructured.mockResolvedValue({ choices: [] });

      await suggestionService.getCarSuggestions({ user_country: 'ITA' }, 'family car', '', mockTrace);

      expect(mockOllamaService.callOllamaWithTools).not.toHaveBeenCalled();
      expect(mockOllamaService.callOllamaStructured).toHaveBeenCalledTimes(1);
    });
  });
});
