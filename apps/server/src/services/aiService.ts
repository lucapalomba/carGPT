import {
  SERVICE_IDENTIFIERS,
  IOllamaService,
  IIntentService,
  ISuggestionService,
  IElaborationService,
  ITranslationService,
  IEnrichmentService,
  IAIService,
  IJudgeService
} from '../container/interfaces.js';
import { Car, JudgeResult, SearchResponse } from './ai/types.js';
import { injectable, inject } from 'inversify';
import { langfuse } from '../utils/langfuse.js';
import { config } from '../config/index.js';
import logger from '../utils/logger.js';
import { parseBudgetMax, filterCarsWithinBudget, attachBudgetCheck } from '../utils/priceBudget.js';
import { attachSearchLinksToCars } from '../utils/providerSearchLinks.js';
import { updateSearchProgress } from '../utils/searchProgress.js';

// Export Shared Types for consumers
export type { Car, JudgeResult, SearchResponse };

type AttemptOutcome = {
  result: SearchResponse;
  judge: JudgeResult | null;
  budgetMeta: Record<string, number | null>;
};

// DI-enabled AIService implementation
@injectable()
export class AIService implements IAIService {
  constructor(
    @inject(SERVICE_IDENTIFIERS.OLLAMA_SERVICE) private ollamaService: IOllamaService,
    @inject(SERVICE_IDENTIFIERS.INTENT_SERVICE) private intentService: IIntentService,
    @inject(SERVICE_IDENTIFIERS.SUGGESTION_SERVICE) private suggestionService: ISuggestionService,
    @inject(SERVICE_IDENTIFIERS.ELABORATION_SERVICE) private elaborationService: IElaborationService,
    @inject(SERVICE_IDENTIFIERS.TRANSLATION_SERVICE) private translationService: ITranslationService,
    @inject(SERVICE_IDENTIFIERS.ENRICHMENT_SERVICE) private enrichmentService: IEnrichmentService,
    @inject(SERVICE_IDENTIFIERS.JUDGE_SERVICE) private judgeService: IJudgeService
  ) { }

  /**
   * Appends the judge's improvement notes to the workflow input when the
   * pipeline is re-evaluated (issue #106).
   */
  private improvementSuffix(notes: string[]): string {
    if (notes.length === 0) return '';
    return `\n\n# JUDGE FEEDBACK FROM PREVIOUS ATTEMPT\nAddress these problems in the new answer:\n${notes.map(note => `- ${note}`).join('\n')}`;
  }

  private isBetterOutcome(candidate: AttemptOutcome, best: AttemptOutcome | null): boolean {
    if (!best) return true;
    const candidateVote = candidate.judge?.vote ?? -1;
    const bestVote = best.judge?.vote ?? -1;
    return candidateVote > bestVote;
  }

  private judgePassed(judge: JudgeResult): boolean {
    return judge.passed ?? judge.vote >= config.judge.minScore;
  }

  /**
   * Max pipeline attempts: the first run plus the judge-requested
   * re-evaluations allowed by JUDGE_MAX_REEVALUATIONS (0 disables them).
   */
  private maxJudgeAttempts(): number {
    return 1 + Math.max(0, Number.isFinite(config.judge.maxReevaluations) ? config.judge.maxReevaluations : 0);
  }

  private finalizeTrace(
    trace: any,
    outcome: AttemptOutcome,
    attempts: number
  ): void {
    const judge = outcome.judge;
    const passed = judge ? this.judgePassed(judge) : false;

    trace.update({
      output: outcome.result,
      metadata: {
        model: config.ollama.model,
        environment: config.mode,
        ...outcome.budgetMeta,
        ...(judge ? {
          judgeVerdict: judge.verdict,
          judgeScore: judge.vote,
          judgeCompleteness: judge.completeness,
          judgePassed: passed,
          judgeAttempts: attempts,
          ...(judge.problems?.length ? { judgeProblems: judge.problems } : {})
        } : {})
      },
      tags: judge ? [passed ? 'JUDGE_PASSED' : 'JUDGE_FAILED'] : []
    });
  }

  async findCarsWithImages(requirements: string, language: string, sessionId: string): Promise<SearchResponse> {
    // Temporarily remove availability check to test the flow
    logger.debug('AI Service: Starting findCarsWithImages...');

    const trace = langfuse.trace({
      name: "search_cars_API",
      sessionId: sessionId,
      metadata: { model: config.ollama.model, environment: config.mode },
      input: requirements,
    });

    try {
      const maxAttempts = this.maxJudgeAttempts();
      let best: AttemptOutcome | null = null;
      let improvementNotes: string[] = [];
      let attempts = 0;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        attempts = attempt + 1;
        // Issue #106: improvement notes are prepended as extra input for the
        // whole workflow (intent and suggestions both receive them).
        const attemptInput = requirements + this.improvementSuffix(improvementNotes);

        updateSearchProgress(sessionId, { stage: 'intent', attempt: attempts, maxAttempts });
        const searchIntent = await this.withRetry('determineSearchIntent', () =>
          this.intentService.determineSearchIntent(attemptInput, language, trace)
        );
        updateSearchProgress(sessionId, {
          stage: 'suggestion',
          details: {
            country: searchIntent?.user_country,
            budget: searchIntent?.constraints?.budget
          }
        });
        const suggestions = await this.withRetry('getCarSuggestions', () =>
          this.suggestionService.getCarSuggestions(searchIntent, attemptInput, '', trace)
        );
        updateSearchProgress(sessionId, {
          stage: 'elaboration',
          details: {
            candidates: Array.isArray(suggestions?.choices) ? suggestions.choices.length : 0
          }
        });
        const elaboratedCars = await this.withRetry('elaborateCars', () =>
          this.elaborationService.elaborateCars(suggestions.choices, searchIntent, trace)
        );

        // Deterministic budget enforcement (issue #76): exclude cars whose parsed
        // price exceeds the parsed budget beyond tolerance, instead of relying on
        // prompt instructions alone. Cars without a parseable price are kept and
        // flagged budgetCheck: 'unknown'.
        const budgetMax = parseBudgetMax(searchIntent.constraints?.budget);
        const budgetFilter = filterCarsWithinBudget(elaboratedCars, budgetMax);
        if (budgetFilter.excluded.length > 0) {
          logger.info('Budget enforcement excluded cars above budget', {
            budgetMax,
            excluded: budgetFilter.excluded.map(e => `${e.car.make} ${e.car.model} (${e.parsedPrice})`)
          });
        }
        const budgetMeta = {
          budgetMax,
          budgetExcluded: budgetFilter.excluded.length,
          budgetUnknownPrice: budgetFilter.kept.filter(c => c.budgetCheck === 'unknown').length
        };

        updateSearchProgress(sessionId, {
          stage: 'translation',
          details: { carCount: budgetFilter.kept.length }
        });
        const translatedResults = await this.withRetry('translateResults', () =>
          this.translationService.translateResults(
            { analysis: suggestions.analysis, cars: budgetFilter.kept },
            language,
            trace
          )
        );
        // Translation rebuilds each car from the model output; re-attach the
        // deterministic budgetCheck flag so the UI and Judge still receive it (#233).
        const translatedCars = attachBudgetCheck(translatedResults.cars, budgetFilter.kept);
        // Marketplace deep links are deterministic and never come from the LLM:
        // attach them after translation so they are not localised or invented.
        const linkedCars = await attachSearchLinksToCars(translatedCars, {
          priceMax: budgetMax,
          country: searchIntent.user_country
        });
        updateSearchProgress(sessionId, { stage: 'images' });
        const enrichedCars = await this.withRetry('enrichCarsWithImages', () =>
          this.enrichmentService.enrichCarsWithImages(linkedCars, trace)
        );
        updateSearchProgress(sessionId, {
          stage: 'judge',
          details: { carCount: enrichedCars.length }
        });

        const result: SearchResponse = {
          success: true,
          analysis: translatedResults.analysis,
          cars: enrichedCars,
          searchIntent: searchIntent,
          suggestions: suggestions
        };

        // Execute Judge Evaluation on the complete result
        let judgeResult: JudgeResult | null = null;
        try {
          judgeResult = await this.judgeService.evaluateResponse(
            requirements,
            result,
            language,
            trace
          );
        } catch (judgeError) {
          logger.warn('Judge evaluation failed silently', { error: judgeError });
        }

        const outcome: AttemptOutcome = { result, judge: judgeResult, budgetMeta };
        if (this.isBetterOutcome(outcome, best)) {
          best = outcome;
        }

        // The judge can ask for a re-evaluation with its improvement notes (#106)
        if (
          judgeResult?.reevaluateRequested === true &&
          judgeResult.improvementNotes?.length &&
          attempt + 1 < maxAttempts
        ) {
          improvementNotes = judgeResult.improvementNotes;
          continue;
        }
        break;
      }

      const final = best as AttemptOutcome;
      if (final.judge) {
        final.result.judge = { ...final.judge, attempts };
      }
      this.finalizeTrace(trace, final, attempts);
      return final.result;
    } catch (error) {
      trace.update({
        output: { error: error instanceof Error ? error.message : String(error) }
      });
      throw error;
    }
  }

  async refineCarsWithImages(feedback: string, language: string, sessionId: string, fullContext: string, pinnedCars: Car[] = []): Promise<SearchResponse> {
    const trace = langfuse.trace({
      name: "refine_cars_API",
      sessionId: sessionId,
      metadata: { model: config.ollama.model, environment: config.mode },
      input: feedback,
    });

    try {
      // Structure the context to anchor refinement on the initial consideration
      const baseRefinementContext = `
# REFINEMENT CONTEXT
${fullContext}

# LATEST FEEDBACK
${feedback}
`.trim();

      // Incorporate pinned cars into the context
      const pinnedCarsPrompt = pinnedCars.length > 0
        ? `The user has pinned the following cars: ${pinnedCars.map(c => `${c.make} ${c.model} (${c.year})`).join(', ')}. Keep these in mind while refining the search.`
        : '';

      // User requested that refinement evaluation includes initial request and all refinements
      const judgeContext = `Current Feedback: ${feedback}\n\nConversation History:\n${fullContext}`;

      const maxAttempts = this.maxJudgeAttempts();
      let best: AttemptOutcome | null = null;
      let improvementNotes: string[] = [];
      let attempts = 0;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        attempts = attempt + 1;
        const attemptContext = baseRefinementContext + this.improvementSuffix(improvementNotes);

        updateSearchProgress(sessionId, { stage: 'intent', attempt: attempts, maxAttempts });
        const searchIntent = await this.withRetry('determineSearchIntent', () =>
          this.intentService.determineSearchIntent(attemptContext, language, trace)
        );

        updateSearchProgress(sessionId, {
          stage: 'suggestion',
          details: {
            country: searchIntent?.user_country,
            budget: searchIntent?.constraints?.budget
          }
        });
        const suggestions = await this.withRetry('getCarSuggestions', () =>
          this.suggestionService.getCarSuggestions(searchIntent, attemptContext, pinnedCarsPrompt, trace)
        );

        updateSearchProgress(sessionId, {
          stage: 'elaboration',
          details: {
            candidates: Array.isArray(suggestions?.choices) ? suggestions.choices.length : 0
          }
        });
        // Combine pinned cars with new suggestions for elaboration
        const combinedCars = [
          ...pinnedCars.map(c => ({ ...c, pinned: true })),
          ...suggestions.choices
        ];

        const elaboratedCars = await this.withRetry('elaborateCars', () =>
          this.elaborationService.elaborateCars(combinedCars, searchIntent, trace)
        );

        // Deterministic budget enforcement (issue #76): same rule as findCars,
        // but pinned cars are preserved (the user pinned them deliberately).
        const budgetMax = parseBudgetMax(searchIntent.constraints?.budget);
        const budgetFilter = filterCarsWithinBudget(
          elaboratedCars.filter(c => !c.pinned),
          budgetMax
        );
        if (budgetFilter.excluded.length > 0) {
          logger.info('Budget enforcement excluded cars above budget', {
            budgetMax,
            excluded: budgetFilter.excluded.map(e => `${e.car.make} ${e.car.model} (${e.parsedPrice})`)
          });
        }
        const budgetMeta = {
          budgetMax,
          budgetExcluded: budgetFilter.excluded.length,
          budgetUnknownPrice: budgetFilter.kept.filter(c => c.budgetCheck === 'unknown').length
        };
        const budgetCheckedCars = [
          ...elaboratedCars.filter(c => c.pinned),
          ...budgetFilter.kept
        ];

        updateSearchProgress(sessionId, {
          stage: 'translation',
          details: { carCount: budgetCheckedCars.length }
        });
        const translatedResults = await this.withRetry('translateResults', () =>
          this.translationService.translateResults(
            { analysis: suggestions.analysis, cars: budgetCheckedCars },
            language,
            trace
          )
        );
        // Re-attach the deterministic budgetCheck flag after translation (issue #233).
        const translatedCars = attachBudgetCheck(translatedResults.cars, budgetCheckedCars);
        // Marketplace deep links for the suggested (and pinned) cars, built
        // deterministically from make/model, budget and country.
        const linkedCars = await attachSearchLinksToCars(translatedCars, {
          priceMax: budgetMax,
          country: searchIntent.user_country
        });
        updateSearchProgress(sessionId, { stage: 'images' });
        const enrichedCars = await this.withRetry('enrichCarsWithImages', () =>
          this.enrichmentService.enrichCarsWithImages(linkedCars, trace)
        );
        updateSearchProgress(sessionId, {
          stage: 'judge',
          details: { carCount: enrichedCars.length }
        });

        const result: SearchResponse = {
          success: true,
          analysis: translatedResults.analysis,
          cars: enrichedCars,
          searchIntent: searchIntent,
          suggestions: suggestions
        };

        // Execute Judge Evaluation on the complete result
        let judgeResult: JudgeResult | null = null;
        try {
          judgeResult = await this.judgeService.evaluateResponse(
            judgeContext,
            result,
            language,
            trace
          );
        } catch (judgeError) {
          logger.warn('Judge evaluation failed silently during refinement', { error: judgeError });
        }

        const outcome: AttemptOutcome = { result, judge: judgeResult, budgetMeta };
        if (this.isBetterOutcome(outcome, best)) {
          best = outcome;
        }

        // The judge can ask for a re-evaluation with its improvement notes (#106)
        if (
          judgeResult?.reevaluateRequested === true &&
          judgeResult.improvementNotes?.length &&
          attempt + 1 < maxAttempts
        ) {
          improvementNotes = judgeResult.improvementNotes;
          continue;
        }
        break;
      }

      const final = best as AttemptOutcome;
      if (final.judge) {
        final.result.judge = { ...final.judge, attempts };
      }
      this.finalizeTrace(trace, final, attempts);
      return final.result;
    } catch (error) {
      trace.update({
        output: { error: error instanceof Error ? error.message : String(error) }
      });
      throw error;
    }
  }

  private async withRetry<T>(taskName: string, operation: () => Promise<T>): Promise<T> {
    const maxRetries = config.aiRetryCount;
    let lastError: any;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await operation();
      } catch (error) {
        lastError = error;
        if (attempt < maxRetries) {
          logger.warn(`AI Service: Step "${taskName}" failed (attempt ${attempt + 1}/${maxRetries + 1}). Retrying...`, {
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }
    }

    logger.error(`AI Service: Step "${taskName}" failed after ${maxRetries + 1} attempts.`);
    throw lastError;
  }

  async verify(): Promise<boolean> {
    return await this.ollamaService.verifyOllama();
  }
}
