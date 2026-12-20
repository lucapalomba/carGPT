import { Message as OllamaMessage } from '../ollamaService.js';
import { injectable, inject } from 'inversify';
import { IElaborationService, IOllamaService, IPromptService, SERVICE_IDENTIFIERS } from '../../container/interfaces.js';
import logger from '../../utils/logger.js';
import { Car } from './types.js';
import { getDateSystemMessage } from '../../utils/dateUtils.js';
import { config } from '../../config/index.js';

import { ElaborationSchema, toPercentageNumber } from '../../utils/schemas.js';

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

            const merged = this.mergeElaboration(carChoice, elaborationData);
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

            return this.mergeElaboration(carChoice, elaborationData);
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
