import { Message as OllamaMessage } from '../ollamaService.js';
import { injectable, inject } from 'inversify';
import { ISuggestionService, IOllamaService, IPromptService, SERVICE_IDENTIFIERS } from '../../container/interfaces.js';
import { getDateSystemMessage } from '../../utils/dateUtils.js';


import { CarSuggestionsSchema, toPercentageNumber } from '../../utils/schemas.js';
import type { CarSuggestions } from '../../utils/schemas.js';

@injectable()
export class SuggestionService implements ISuggestionService {
  constructor(
    @inject(SERVICE_IDENTIFIERS.OLLAMA_SERVICE) private ollamaService: IOllamaService,
    @inject(SERVICE_IDENTIFIERS.PROMPT_SERVICE) private promptService: IPromptService
  ) {}

  /**
   * Get car suggestions based on intent and context
   */
  async getCarSuggestions(searchIntent: any, context: string, pinnedCarsPrompt: string, trace: any): Promise<any> {
    const span = trace.span({ name: "get_car_suggestions" });
    try {
const carsSuggestionTemplates = this.promptService.loadTemplate('cars_suggestions.md');
      const jsonGuard = this.promptService.loadTemplate('json-guard.md');

const messages: OllamaMessage[] = [
        { role: "system", content: "Today is: " + getDateSystemMessage() },
        { role: "system", content: carsSuggestionTemplates },
        { role: "system", content: "User intent JSON: " + JSON.stringify(searchIntent) },
        ...(pinnedCarsPrompt ? [{ role: "system" as const, content: pinnedCarsPrompt }] : []),
        { role: "system", content: jsonGuard },
        { role: "user", content: context }
      ];

      const result = (await this.ollamaService.callOllamaStructured(
        messages, 
        CarSuggestionsSchema,
        trace, 
        'car_suggestions'
      )) as CarSuggestions;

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

      span.end({ output: normalized });
      return normalized;
    } catch (error) {
      span.end({ level: "ERROR", statusMessage: String(error) });
      throw error;
    }
  }
}
