import { z } from 'zod';
import { CarSchema } from '@cargpt/shared';

/**
 * Ollama structured output schemas based on https://ollama.com/blog/structured-outputs
 */



// The model may emit the matching score as a number or a numeric string; the
// value is normalized to a 0-100 number with toPercentageNumber() (#231).
// (The suggestion-step schema that uses it, CarSuggestionsSchema, now lives in
// @cargpt/shared; this union is still used by ElaborationSchema below.)
const percentageSchema = z.union([z.string(), z.number()]);

/**
 * Normalizes a matching score to a 0-100 integer (#231): accepts numbers,
 * numeric strings ("97") and percentage strings ("97%"). Unparseable values
 * become 0, so the UI can compare the score numerically.
 */
export const toPercentageNumber = (value: unknown): number => {
  const raw = typeof value === 'number' ? value : Number.parseFloat(String(value ?? '').replace('%', '').trim());
  if (!Number.isFinite(raw)) return 0;
  return Math.min(100, Math.max(0, Math.round(raw)));
};

// Elaboration schema (based on elaborate_suggestion.md)
// Fields that downstream steps do not require are optional: with runtime
// validation enabled (#227) a missing field here would otherwise void the whole
// elaboration for that car. `percentage` accepts the string the schema hint
// produces and the number the prompt text mentions.
export const ElaborationSchema = z.object({
  price: z.string(),
  price_when_new: z.string().optional(),
  type: z.string(),
  market_availability: z.string().optional(),
  vehicle_properties: z.record(z.string(), z.object({
    translatedLabel: z.string(),
    value: z.string(),
  }).strict()).optional(),
  strengths: z.array(z.string()),
  weaknesses: z.array(z.string()),
  reason: z.string(),
  pinned: z.boolean(),
  // Fields that must remain unchanged
  make: z.string().optional(),
  model: z.string().optional(),
  year: z.number().optional(),
  percentage: percentageSchema.optional(),
  precise_model: z.string().optional(),
  configuration: z.string().optional()
});

// Price-only follow-up for elaboration cars without a parseable price (#212)
export const ElaborationPriceSchema = z.object({
  price: z.string()
});

// Verify car schema (based on verify-car.md)
export const VerifyCarSchema = z.object({
  modelConfidence: z.number().min(0).max(1),
  textConfidence: z.number().min(0).max(1)
});

// Analysis translation schema (based on translate-analysis.md)
export const AnalysisTranslationSchema = z.object({
  analysis: z.string()
});

// Judge verdict schema (matches judge.md)
export const JudgeVerdictSchema = z.object({
  verdict: z.string(),
  vote: z.number().min(0).max(100)
});

/**
 * Ollama System One (/v1/systemone) decision-model types and response schema.
 * A decision model returns one typed answer per question instead of generated
 * text: `choice` picks a named option, `noul` returns the probability that a
 * condition is true, `score` returns a probability-weighted level on an ordered
 * scale (levels are zero-based, from the lowest criterion to the highest).
 */
export type DecisionQuestion =
  | {
      type: 'choice';
      instructions: string;
      criteria: Record<string, string | null>;
    }
  | {
      type: 'noul';
      instructions: string;
      criteria?: { true?: string; false?: string };
    }
  | {
      type: 'score';
      instructions: string;
      criteria: string[];
    };

export const SystemOneChoiceAnswerSchema = z.object({
  type: z.literal('choice'),
  choice: z.string(),
  probabilities: z.record(z.string(), z.number()),
  confidence: z.number().min(0).max(1),
});

export const SystemOneNoulAnswerSchema = z.object({
  type: z.literal('noul'),
  noul: z.number().min(0).max(1),
});

export const SystemOneScoreAnswerSchema = z.object({
  type: z.literal('score'),
  score: z.number(),
  legend: z.record(z.string(), z.string()),
  probabilities: z.record(z.string(), z.number()),
  confidence: z.number().min(0).max(1),
});

export const SystemOneAnswerSchema = z.discriminatedUnion('type', [
  SystemOneChoiceAnswerSchema,
  SystemOneNoulAnswerSchema,
  SystemOneScoreAnswerSchema,
]);

export const SystemOneResponseSchema = z.object({
  model: z.string(),
  answers: z.record(z.string(), SystemOneAnswerSchema),
  usage: z.object({
    input_tokens: z.number(),
    output_tokens: z.number(),
  }),
});

export type SystemOneAnswer = z.infer<typeof SystemOneAnswerSchema>;
export type SystemOneResponse = z.infer<typeof SystemOneResponseSchema>;


// Type exports
export type Elaboration = z.infer<typeof ElaborationSchema>;
export type JudgeVerdict = z.infer<typeof JudgeVerdictSchema>;
export type VerifyCar = z.infer<typeof VerifyCarSchema>;
export type AnalysisTranslation = z.infer<typeof AnalysisTranslationSchema>;

// API contract schemas and types: single source of truth in @cargpt/shared
// (issue #326). Re-exported here so existing server imports keep working.
export {
  CarSchema,
  CarSuggestionsSchema,
  JudgeResultSchema,
  SearchIntentSchema,
} from '@cargpt/shared';
export type {
  Car,
  CarSuggestions,
  JudgeResult,
  SearchIntent,
  SearchResponse,
} from '@cargpt/shared';

/**
 * Stricter car schema for LLM translation output: the model receives a full
 * elaborated car and must return the same fields translated. Unknown keys are
 * tolerated, like the previous validation schema.
 */
export const CarOutputSchema = CarSchema.extend({
  type: z.string(),
  price: z.string(),
  strengths: z.array(z.string()),
  weaknesses: z.array(z.string()),
  reason: z.string(),
  pinned: z.boolean(),
  precise_model: z.string(),
}).passthrough();

// Schema for the input to ITranslationService.translateResults
// This corresponds to { analysis: suggestions.analysis, cars: elaboratedCars } from AIService.findCarsWithImages
export const TranslationServiceInputSchema = z.object({
  analysis: z.string(),
  cars: z.array(CarSchema),
});

export type TranslationServiceInput = z.infer<typeof TranslationServiceInputSchema>;