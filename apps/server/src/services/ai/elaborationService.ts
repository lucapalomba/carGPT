import { Message as OllamaMessage } from '../ollamaService.js';
import { injectable, inject } from 'inversify';
import { IElaborationService, IOllamaService, IPromptService, SERVICE_IDENTIFIERS } from '../../container/interfaces.js';
import logger from '../../utils/logger.js';
import { Car } from './types.js';
import { getDateSystemMessage } from '../../utils/dateUtils.js';
import { config } from '../../config/index.js';

import { ElaborationSchema, ElaborationPriceSchema, toPercentageNumber } from '../../utils/schemas.js';
import { parsePriceMax } from '../../utils/priceBudget.js';

/**
 * Identity fields of a suggested car: the elaboration model must never rename
 * the car or change its year/trim, so these are forced back to the original
 * choice after merging (#241).
 */
const IDENTITY_FIELDS = ['make', 'model', 'year', 'configuration', 'precise_model', 'pinned'] as const;

@injectable()
export class ElaborationService implements IElaborationService {
  constructor(
    @inject(SERVICE_IDENTIFIERS.OLLAMA_SERVICE) private ollamaService: IOllamaService,
    @inject(SERVICE_IDENTIFIERS.PROMPT_SERVICE) private promptService: IPromptService
  ) {}

  /**
   * Merges the elaborated fields over the original suggestion while keeping the
   * car identity and the matching score from the suggestion (#241, #231).
   */
  private mergeElaboration(carChoice: any, elaborationData: any): Car {
    const merged: any = { ...carChoice, ...elaborationData };
    for (const field of IDENTITY_FIELDS) {
      if (carChoice[field] !== undefined) {
        merged[field] = carChoice[field];
      }
    }
    merged.percentage = toPercentageNumber(carChoice.percentage ?? elaborationData.percentage);
    return merged as Car;
  }

  /**
   * Cheap price-only re-ask when elaboration returned an unparseable price
   * such as "No information" (issue #212, direction 3). The retry reuses the
   * configured elaboration model and only replaces the price when the second
   * answer parses to a numeric value.
   */
  private async ensureParseablePrice(
    car: Car,
    carChoice: any,
    searchIntent: any,
    jsonGuard: string,
    trace: any
  ): Promise<Car> {
    if (typeof car.price !== 'string' || parsePriceMax(car.price) != null) {
      return car;
    }

    try {
      const country = searchIntent?.user_country ? ` in ${searchIntent.user_country}` : '';
      const messages: OllamaMessage[] = [
        { role: 'system', content: 'Today is: ' + getDateSystemMessage() },
        {
          role: 'system',
          content: `You are a car market analyst. Estimate the current market price of the car${country}. Reply with a single numeric price or numeric range in the local currency, for example "18000 EUR" or "18000-22000 EUR". For mainstream models never answer "No information".`
        },
        {
          role: 'user',
          content: `Car: ${carChoice.make} ${carChoice.model} (${carChoice.year}${carChoice.configuration ? `, ${carChoice.configuration}` : ''}). What is its current market price?`
        },
        { role: 'system', content: jsonGuard }
      ];

      const retry = await this.ollamaService.callOllamaStructured(
        messages,
        ElaborationPriceSchema,
        trace,
        `elaborate_price_${carChoice.make}_${carChoice.model}`
      );

      const estimated = (retry as { price?: string } | null)?.price;
      if (typeof estimated === 'string' && parsePriceMax(estimated) != null) {
        return { ...car, price: estimated };
      }
    } catch (error: unknown) {
      logger.error(`Price retry failed for ${carChoice.make} ${carChoice.model}`, {
        error: error instanceof Error ? error.message : String(error)
      });
    }

    return car;
  }

  /**
   * Elaborate car details using a flat JSON schema
   */
  async elaborateCars(carChoices: any[], searchIntent: any, trace: any): Promise<Car[]> {
    const span = trace.span({ name: "elaborate_cars_parallel", input: { count: carChoices.length } });
    try {
      const carsElaborationTemplates = this.promptService.loadTemplate('elaborate_suggestion.md');
      const jsonGuard = this.promptService.loadTemplate('json-guard.md');

      let elaboratedCars: Car[];
      if (config.sequentialPromiseExecution) {
        elaboratedCars = [];
        for (const carChoice of carChoices) {
          try {
            const messages: OllamaMessage[] = [
              { role: "system", content: "Today is: " + getDateSystemMessage() },
              { role: "system", content: carsElaborationTemplates },
              { role: "system", content: "Current car to elaborate: " + JSON.stringify(carChoice) },
              { role: "system", content: "User intent JSON: " + JSON.stringify(searchIntent) },
              { role: "system", content: jsonGuard }
            ];

            const result = await this.ollamaService.callOllamaStructured(
              messages,
              ElaborationSchema,
              trace,
              `elaborate_${carChoice.make}_${carChoice.model}`
            );

            // callOllamaStructured returns the payload validated against the flat
            // ElaborationSchema (the legacy "car" wrapper can no longer pass it).
            const elaborationData = result;

            if (!elaborationData || (typeof elaborationData !== 'object')) {
              throw new Error('Invalid elaboration structure');
            }

            const merged = await this.ensureParseablePrice(
              this.mergeElaboration(carChoice, elaborationData),
              carChoice,
              searchIntent,
              jsonGuard,
              trace
            );
            elaboratedCars.push(merged);
          } catch (error: unknown) {
            logger.error(`Elaboration failed for ${carChoice.make} ${carChoice.model}`, {
              error: error instanceof Error ? error.message : String(error)
            });
            elaboratedCars.push(carChoice);
          }
        }
      } else {
        elaboratedCars = await Promise.all(carChoices.map(async (carChoice: any) => {
          try {
            const messages: OllamaMessage[] = [
              { role: "system", content: "Today is: " + getDateSystemMessage() },
              { role: "system", content: carsElaborationTemplates },
              { role: "system", content: "Current car to elaborate: " + JSON.stringify(carChoice) },
              { role: "system", content: "User intent JSON: " + JSON.stringify(searchIntent) },
              { role: "system", content: jsonGuard }
            ];

            const result = await this.ollamaService.callOllamaStructured(
              messages,
              ElaborationSchema,
              trace,
              `elaborate_${carChoice.make}_${carChoice.model}`
            );

            // Flat structure as per the prompt; validated by ElaborationSchema inside
            // callOllamaStructured (the legacy "car" wrapper is no longer accepted).
            const elaborationData = result;

            // Basic validation
            if (!elaborationData || (typeof elaborationData !== 'object')) {
              throw new Error('Invalid elaboration structure');
            }

            return this.ensureParseablePrice(
              this.mergeElaboration(carChoice, elaborationData),
              carChoice,
              searchIntent,
              jsonGuard,
              trace
            );
          } catch (error: unknown) {
            logger.error(`Elaboration failed for ${carChoice.make} ${carChoice.model}`, {
              error: error instanceof Error ? error.message : String(error)
            });
            return carChoice; // Fallback to original choice if elaboration fails
          }
        }));
      }

      span.end({ output: { count: elaboratedCars.length } });
      return elaboratedCars;
    } catch (error) {
      span.end({ level: "ERROR", statusMessage: String(error) });
      throw error;
    }
  }
}
