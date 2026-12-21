import { injectable, inject } from 'inversify';
import { SERVICE_IDENTIFIERS, IOllamaService, IJudgeService } from '../../container/interfaces.js';
import { SearchResponse, JudgeResult } from './types.js';
import { config } from '../../config/index.js';
import logger from '../../utils/logger.js';
import { DecisionQuestion, SystemOneAnswer } from '../../utils/schemas.js';
import { parseBudgetMax, parsePriceMax } from '../../utils/priceBudget.js';
import { evaluateCompleteness } from '../../utils/responseCompleteness.js';

const JUDGE_SCORE_CRITERIA = [
  '0-10: unusable — wrong cars, ignores the request, or fabricated content',
  '11-20: very poor — barely addresses the request with major constraint violations',
  '21-30: poor — some relevant content but misses key requirements or constraints',
  '31-40: below average — partially relevant with significant gaps',
  '41-50: average — acceptable but with notable mismatches or missing details',
  '51-60: slightly above average — mostly relevant with smaller issues',
  '61-70: good — satisfies the request with minor deviations',
  '71-80: very good — clearly satisfies requirements and constraints',
  '81-90: excellent — satisfies all requirements and constraints with a coherent analysis',
  '91-100: outstanding — perfect match, complete, accurate and well-reasoned'
];

const asScore = (answer: SystemOneAnswer | undefined): number =>
  answer?.type === 'score' ? answer.score : 0;

const asProbability = (answer: SystemOneAnswer | undefined): number =>
  answer?.type === 'noul' ? answer.noul : 0;

@injectable()
export class JudgeService implements IJudgeService {
  constructor(
    @inject(SERVICE_IDENTIFIERS.OLLAMA_SERVICE) private ollamaService: IOllamaService
  ) {}

  /**
   * Evaluates the complete search response with the local text decision model
   * (Nimble by default). An ordered quality score plus yes/no rubric questions
   * replace the free-form verdict prompt; the returned shape stays
   * `{ verdict, vote }` for the orchestrator and Langfuse.
   */
  async evaluateResponse(
    requirements: string,
    fullResponse: SearchResponse,
    language: string,
    trace?: any
  ): Promise<JudgeResult | null> {
    // Deterministic completeness score (issue #106): percentage of expected
    // response/car fields present and valid, with a list of missing ones.
    const completeness = evaluateCompleteness(fullResponse);
    // Surface the budget constraint explicitly (issue #76): the judge must be
    // able to penalize cars outside budget and cars without a parseable price.
    const constraints = (fullResponse as { searchIntent?: { constraints?: { budget?: string } } })
      .searchIntent?.constraints;
    const budgetMax = parseBudgetMax(constraints?.budget);
    const carsWithoutPrice = budgetMax != null
      ? fullResponse.cars.filter(c => parsePriceMax(c.price) == null).length
      : 0;

    // Strip image metadata (URLs, thumbnails) from the judge state: the judge
    // never evaluates images and keeping them bloats the prompt (Nimble's
    // context is 8K tokens).
    const carsForJudge = fullResponse.cars.map(({ images: _images, ...car }) => car);
    const filteredResponse = {
      analysis: fullResponse.analysis,
      cars: carsForJudge,
      ...(budgetMax != null ? {
        userBudgetMax: budgetMax,
        carsWithoutParseablePrice: carsWithoutPrice
      } : {})
    };

    const questions: Record<string, DecisionQuestion> = {
      quality: {
        type: 'score',
        instructions: 'As the user who wrote user_requirements, how well do the suggested cars and analysis satisfy the request? Consider relevance to the request, constraint satisfaction (must-have/preferred features), accuracy of the analysis, and completeness of the response.',
        criteria: JUDGE_SCORE_CRITERIA
      },
      requirements_satisfied: {
        type: 'noul',
        instructions: "Do the suggested cars address the user's stated requirements and constraints (vehicle type, must-have and preferred features, market)?"
      },
      analysis_consistent: {
        type: 'noul',
        instructions: 'Does the analysis accurately reflect the suggested cars, without mismatched or fabricated claims?'
      },
      structure_complete: {
        type: 'noul',
        instructions: 'Is the response complete and well-formed, with a non-empty analysis and every car carrying make, model, year, price, strengths, weaknesses and reason?'
      },
      ...(budgetMax != null ? {
        budget_respected: {
          type: 'noul',
          instructions: `The user gave a budget of at most ${budgetMax}. Is every suggested car within it (allowing roughly 10% tolerance), and does every car have a parseable price? Cars with an unparseable price: ${carsWithoutPrice}.`
        }
      } : {})
    };

    try {
      const response = await this.ollamaService.callOllamaDecision(
        { user_requirements: requirements, language, response: filteredResponse },
        questions,
        {
          model: config.ollama.decisionModels.judge,
          trace,
          operationName: 'judge_evaluation'
        }
      );

      const answers = response.answers;
      const qualityScore = asScore(answers.quality); // zero-based level, 0..9
      // Ten bands (0-10 ... 91-100): map the probability-weighted level to its
      // band midpoint, capped to 0..100.
      let vote = Math.min(100, Math.max(0, Math.round(qualityScore * 10 + 5)));

      const requirementsOk = asProbability(answers.requirements_satisfied);
      const analysisOk = asProbability(answers.analysis_consistent);
      const structureOk = asProbability(answers.structure_complete);
      const budgetOk = budgetMax != null ? asProbability(answers.budget_respected) : 1;

      // Budget compliance is critical: penalize a violation by 20 points.
      if (budgetMax != null && budgetOk < 0.5) {
        vote = Math.max(0, vote - 20);
      }

      const failedCriteria: string[] = [];
      if (requirementsOk < 0.5) failedCriteria.push('requirements not satisfied');
      if (budgetMax != null && budgetOk < 0.5) failedCriteria.push('budget not respected');
      if (analysisOk < 0.5) failedCriteria.push('analysis inconsistent with cars');
      if (structureOk < 0.5) failedCriteria.push('structure incomplete');

      const passed = failedCriteria.length === 0 && vote >= config.judge.minScore;
      const problems = [...completeness.problems, ...failedCriteria];

      // Actionable notes for a re-evaluation attempt (issue #106)
      const improvementNotes: string[] = [];
      if (requirementsOk < 0.5) {
        improvementNotes.push("Choose cars that clearly satisfy the user's requirements and must-have constraints.");
      }
      if (budgetMax != null && budgetOk < 0.5) {
        improvementNotes.push(`Keep every suggested car within the user's budget (${budgetMax}, ~10% tolerance) and include a parseable price for each car.`);
      }
      if (analysisOk < 0.5) {
        improvementNotes.push('Write an analysis that accurately describes the suggested cars without fabricated or mismatched claims.');
      }
      if (structureOk < 0.5) {
        improvementNotes.push('Provide a non-empty analysis and, for every car, make, model, year, type, price, strengths, weaknesses and reason.');
      }
      if (completeness.problems.length > 0) {
        improvementNotes.push(`Fill the missing or unparseable fields: ${completeness.problems.join('; ')}`);
      }
      if (!passed && improvementNotes.length === 0) {
        improvementNotes.push('Improve the overall match quality: choose closer cars, verify constraints and keep the response complete.');
      }

      const verdict = passed
        ? `PASS (score ${vote}/100)`
        : `FAIL${failedCriteria.length > 0 ? `: ${failedCriteria.join('; ')}` : ''} (score ${vote}/100)`;

      // Add Langfuse score for numerical tracking (safe and additive)
      if (trace && typeof trace.score === 'function') {
        trace.score({
          name: 'judge-score',
          value: vote / 100,
          comment: verdict
        });
      }

      return {
        verdict,
        vote,
        completeness: completeness.score,
        passed,
        problems,
        improvementNotes,
        reevaluateRequested: !passed
      };
    } catch (error) {
      logger.error('Judge evaluation failed', {
        error: error instanceof Error ? error.message : String(error)
      });
      // Fail gracefully - return null
      return null;
    }
  }
}
