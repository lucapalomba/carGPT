import { Message as OllamaMessage } from '../ollamaService.js';
import { injectable, inject } from 'inversify';
import {
  ISuggestionService,
  IOllamaService,
  IPromptService,
  ICatalogService,
  SERVICE_IDENTIFIERS
} from '../../container/interfaces.js';
import { getDateSystemMessage } from '../../utils/dateUtils.js';
import { config } from '../../config/index.js';
import logger from '../../utils/logger.js';
import {
  CATALOG_TOOL,
  CATALOG_TOOL_NAME,
  CatalogToolArgsSchema,
  filtersFromIntent,
  formatCatalogContext,
  sanitizeToolArgs,
  toolResultPayload
} from '../../utils/catalogFilters.js';

import { CarSuggestionsSchema, toPercentageNumber } from '../../utils/schemas.js';
import type { CarSuggestions } from '../../utils/schemas.js';

@injectable()
export class SuggestionService implements ISuggestionService {
  constructor(
    @inject(SERVICE_IDENTIFIERS.OLLAMA_SERVICE) private ollamaService: IOllamaService,
    @inject(SERVICE_IDENTIFIERS.PROMPT_SERVICE) private promptService: IPromptService,
    @inject(SERVICE_IDENTIFIERS.CATALOG_SERVICE) private catalogService: ICatalogService
  ) {}

  /**
   * Get car suggestions based on intent and context.
   *
   * The catalog is used according to `config.catalog.mode`:
   * - `off`    : plain LLM knowledge (baseline)
   * - `prompt` : candidates are retrieved from the catalog and injected in the prompt
   * - `tool`   : the model may call the `search_catalog` tool before answering
   * In every arm the answer is validated against the same CarSuggestionsSchema.
   */
  async getCarSuggestions(searchIntent: any, context: string, pinnedCarsPrompt: string, trace: any): Promise<any> {
    const span = trace.span({ name: "get_car_suggestions" });
    try {
      const carsSuggestionTemplates = this.promptService.loadTemplate('cars_suggestions.md');
      const jsonGuard = this.promptService.loadTemplate('json-guard.md');

      const systemMessages: OllamaMessage[] = [
        { role: "system", content: "Today is: " + getDateSystemMessage() },
        { role: "system", content: carsSuggestionTemplates },
        { role: "system", content: "User intent JSON: " + JSON.stringify(searchIntent) },
        ...(pinnedCarsPrompt ? [{ role: "system" as const, content: pinnedCarsPrompt }] : []),
        { role: "system", content: jsonGuard }
      ];
      const userMessage: OllamaMessage = { role: "user", content: context };

      const mode = config.catalog.mode;
      const catalogAvailable = mode !== 'off' && this.catalogService.isAvailable();
      if (mode !== 'off' && !catalogAvailable) {
        logger.warn('Catalog mode requested but the catalog database is unavailable; using LLM knowledge only', { mode });
      }

      let result: CarSuggestions;
      let toolCallCount = 0;

      if (mode === 'tool' && catalogAvailable) {
        const toolPrompt = this.promptService.loadTemplate('catalog-tool.md');
        const messages: OllamaMessage[] = [
          ...systemMessages,
          { role: "system", content: toolPrompt },
          userMessage
        ];
        const loop = await this.ollamaService.callOllamaWithTools<CarSuggestions>(
          messages,
          CarSuggestionsSchema,
          [CATALOG_TOOL],
          (name, args) => this.runCatalogTool(name, args, trace),
          trace,
          'car_suggestions'
        );
        result = loop.result;
        toolCallCount = loop.toolCalls.length;
      } else if (mode === 'prompt' && catalogAvailable) {
        const catalogContext = this.buildCatalogContext(searchIntent);
        const messages: OllamaMessage[] = [
          ...systemMessages,
          { role: "system", content: catalogContext },
          userMessage
        ];
        result = (await this.ollamaService.callOllamaStructured(
          messages,
          CarSuggestionsSchema,
          trace,
          'car_suggestions'
        )) as CarSuggestions;
      } else {
        const messages: OllamaMessage[] = [...systemMessages, userMessage];
        result = (await this.ollamaService.callOllamaStructured(
          messages,
          CarSuggestionsSchema,
          trace,
          'car_suggestions'
        )) as CarSuggestions;
      }

      // Match score is a number for the UI and the judge (#231): the model may
      // return it as a string ("97"), so normalize every score once here.
      const withNumericScore = (choice: { percentage?: unknown }) => ({
        ...choice,
        percentage: toPercentageNumber(choice.percentage)
      });
      const normalized = {
        ...result,
        ...(result.choices ? { choices: result.choices.map(withNumericScore) } : {}),
        ...(result.pinned_cars ? { pinned_cars: result.pinned_cars.map(withNumericScore) } : {})
      };

      span.end({
        output: normalized,
        metadata: { catalogMode: mode, catalogAvailable, catalogToolCalls: toolCallCount }
      });
      return normalized;
    } catch (error) {
      span.end({ level: "ERROR", statusMessage: String(error) });
      throw error;
    }
  }

  /**
   * Pre-retrieval arm: derive filters from the intent, query the catalog and
   * render the reference block injected in the prompt.
   */
  private buildCatalogContext(searchIntent: any): string {
    const filters = filtersFromIntent(searchIntent);
    const search = this.catalogService.searchModels(filters);
    return formatCatalogContext(search);
  }

  /**
   * Executes the `search_catalog` tool call requested by the model. Arguments
   * are validated against a Zod schema before touching the database; unknown
   * tools and invalid arguments are reported back to the model as an error.
   */
  private async runCatalogTool(name: string, args: Record<string, unknown>, trace: any): Promise<unknown> {
    if (name !== CATALOG_TOOL_NAME) {
      return { error: `Unknown tool: ${name}` };
    }
    const parsed = CatalogToolArgsSchema.safeParse(sanitizeToolArgs(args));
    if (!parsed.success) {
      return { error: `Invalid arguments: ${parsed.error.issues.map((i) => i.message).join('; ')}` };
    }
    const result = this.catalogService.searchModels(parsed.data);
    logger.debug('Catalog tool call', {
      filters: parsed.data,
      market: result.market,
      candidates: result.candidates.length,
      relaxed: result.relaxed
    });
    trace?.update?.({ metadata: { catalogToolCall: { filters: parsed.data, candidates: result.candidates.length } } });
    return toolResultPayload(result);
  }
}
