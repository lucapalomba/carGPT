import { readFileSync } from 'fs';
import logger from '../utils/logger.js';
import { injectable } from 'inversify';
import { IPromptService } from '../container/interfaces.js';
import { resolveServerPath } from '../utils/assetPaths.js';

@injectable()
export class PromptService implements IPromptService {
  /**
   * Loads a Markdown prompt template from the server's prompt-templates directory.
   * The path is resolved from the module location, so it does not depend on process.cwd().
   */
  loadTemplate(fileName: string): string {
    try {
      const templatePath = resolveServerPath('prompt-templates', fileName);
      return readFileSync(templatePath, 'utf8');
    } catch (error: unknown) {
      logger.error(`Error loading template ${fileName}:`, { error });
      throw new Error(`Unable to load prompt template: ${fileName}`, { cause: error });
    }
  }
}