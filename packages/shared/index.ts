/**
 * Shared API contract for CarGPT (issue #326).
 *
 * The Zod schemas are the single source of truth: the TypeScript types are
 * derived with `z.infer`, the server validates request bodies and responses
 * with the same schemas, the web client validates responses before using them,
 * and `apps/server/swagger.json` is kept in shape-sync by a contract test.
 */
import { z } from 'zod';

/** Deep link to a live marketplace search for a car (built deterministically by the server). */
export const CarSearchLinkSchema = z.object({
  provider: z.enum(['autoscout24', 'automobile-it']),
  label: z.string(),
  url: z.string(),
});

export const CarImageSchema = z.object({
  url: z.string(),
  thumbnailUrl: z.string().optional(),
  title: z.string().optional(),
  source: z.string().optional(),
  sourceUrl: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
});

export const CarPropertySchema = z.object({
  translatedLabel: z.string(),
  value: z.string(),
});

/**
 * One car returned by the API. `make`, `model` and `year` are the identity
 * fields and are always present; every other field is attached by a pipeline
 * step and may be missing (for example on pinned cars echoed by refine-search).
 */
export const CarSchema = z.object({
  make: z.string(),
  model: z.string(),
  year: z.union([z.number(), z.string()]),
  type: z.string().optional(),
  price: z.string().optional(),
  price_when_new: z.string().optional(),
  market_availability: z.string().optional(),
  strengths: z.array(z.string()).optional(),
  weaknesses: z.array(z.string()).optional(),
  reason: z.string().optional(),
  pinned: z.boolean().optional(),
  precise_model: z.string().optional(),
  configuration: z.string().optional(),
  percentage: z.number().optional(),
  constraints_satisfaction: z.record(z.string(), z.string()).optional(),
  vehicle_properties: z.record(z.string(), CarPropertySchema).optional(),
  images: z.array(CarImageSchema).optional(),
  budgetCheck: z.enum(['within', 'unknown']).optional(),
  search_links: z.array(CarSearchLinkSchema).optional(),
});

/** Matching score emitted by the suggestion step (number or numeric string, normalized later). */
const percentageSchema = z.union([z.string(), z.number()]);

/** One suggested/pinned car as emitted by the suggestion step. */
const carChoiceSchema = z.object({
  make: z.string(),
  model: z.string(),
  year: z.coerce.number().default(0),
  configuration: z.string().default(''),
  precise_model: z.string().default(''),
  pinned: z.boolean().default(false),
  constraints_satisfaction: z.record(z.string(), z.string()).default({}),
  percentage: percentageSchema.default(0),
});

/** Output of the suggestion step (also echoed in `SearchResponse.suggestions`). */
export const CarSuggestionsSchema = z.object({
  analysis: z.string(),
  choices: z.array(carChoiceSchema),
  pinned_cars: z.array(carChoiceSchema).default([]),
});

/** Output of the intent step (also echoed in `SearchResponse.searchIntent`). */
export const SearchIntentSchema = z.object({
  user_country: z.string(),
  user_country_reasoning: z.string().optional(),
  primary_focus: z.string(),
  constraints: z.object({
    budget: z.string().optional(),
    must_have: z.array(z.string()).optional(),
    preferred: z.array(z.string()).optional(),
  }),
  interesting_properties: z.array(z.record(z.string(), z.any())).optional(),
});

/** Automated judge evaluation of a response. */
export const JudgeResultSchema = z.object({
  verdict: z.string(),
  vote: z.number(),
  completeness: z.number(),
  passed: z.boolean(),
  problems: z.array(z.string()),
  improvementNotes: z.array(z.string()),
  reevaluateRequested: z.boolean(),
  /** How many pipeline attempts produced the returned result (set by AIService). */
  attempts: z.number().optional(),
});

/**
 * Response body of `POST /api/find-cars` and `POST /api/refine-search`
 * (`find-cars` additionally adds `conversationId` at the HTTP boundary).
 * `searchIntent` and `suggestions` are always produced by the current pipeline;
 * they stay optional in the schema so partial payloads and test doubles remain
 * valid and the UI is not forced to depend on pipeline-internal details.
 */
export const SearchResponseSchema = z.object({
  success: z.boolean(),
  analysis: z.string(),
  cars: z.array(CarSchema),
  searchIntent: SearchIntentSchema.optional(),
  suggestions: CarSuggestionsSchema.optional(),
  judge: JudgeResultSchema.optional(),
});

/** Request body of `POST /api/find-cars`. */
export const FindCarsRequestSchema = z.object({
  requirements: z.string()
    .trim()
    .min(10, 'Describe your needs in more detail (at least 10 characters)')
    .max(1000, 'Requirements are too long (max 1000 characters)')
}).strip();

const shortText = (max: number) => z.string().trim().max(max);
const stringList = (maxItems: number, maxLength: number) =>
  z.array(z.string().max(maxLength)).max(maxItems);

/** Subset of a car accepted as a pinned car in `refine-search` requests. */
export const PinnedCarSchema = z.object({
  make: z.string().trim().min(1).max(100),
  model: z.string().trim().min(1).max(100),
  year: z.union([z.number(), z.string().trim().max(20)]).optional(),
  type: shortText(100).optional(),
  price: shortText(100).optional(),
  price_when_new: shortText(100).optional(),
  market_availability: shortText(300).optional(),
  precise_model: shortText(150).optional(),
  configuration: shortText(150).optional(),
  percentage: z.number().optional(),
  pinned: z.boolean().optional(),
  constraints_satisfaction: z.record(z.string().max(100), z.string().max(300)).optional(),
  vehicle_properties: z.record(
    z.string().max(100),
    z.object({
      translatedLabel: z.string().max(150),
      value: z.string().max(500)
    })
  ).optional(),
  strengths: stringList(20, 300).optional(),
  weaknesses: stringList(20, 300).optional(),
  reason: shortText(2000).optional(),
  budgetCheck: z.enum(['within', 'unknown']).optional(),
  images: z.array(z.object({
    url: z.string().max(2000),
    thumbnailUrl: z.string().max(2000).optional(),
    source: z.string().max(100).optional(),
    sourceUrl: z.string().max(2000).optional()
  })).max(10).optional()
}).strip();

/** Request body of `POST /api/refine-search`. */
export const RefineSearchRequestSchema = z.object({
  feedback: z.string()
    .trim()
    .min(1, 'Please provide some feedback to refine the search')
    .max(500, 'Feedback is too long (max 500 characters)'),
  // Non-array values are normalised to [] (legacy client behaviour); entries
  // inside an array must match the allowlisted car subset.
  pinnedCars: z.preprocess(
    (value) => (Array.isArray(value) ? value : []),
    z.array(PinnedCarSchema).max(20)
  )
}).strip();

/** Stage emitted by the server while a search or refinement is running. */
export const SearchProgressStageSchema = z.enum([
  'idle',
  'intent',
  'suggestion',
  'elaboration',
  'translation',
  'images',
  'judge',
  'done',
  'error',
]);

export const SearchProgressDetailsSchema = z.object({
  country: z.string().optional(),
  budget: z.string().optional(),
  candidates: z.number().optional(),
  carCount: z.number().optional(),
});

/** Live progress snapshot polled by the web loading screen. */
export const SearchProgressSchema = z.object({
  active: z.boolean(),
  mode: z.enum(['search', 'refine']).nullable(),
  stage: SearchProgressStageSchema,
  startedAt: z.number(),
  updatedAt: z.number(),
  attempt: z.number(),
  maxAttempts: z.number(),
  details: SearchProgressDetailsSchema,
});

export type CarSearchLink = z.infer<typeof CarSearchLinkSchema>;
export type CarImage = z.infer<typeof CarImageSchema>;
export type CarProperty = z.infer<typeof CarPropertySchema>;
export type Car = z.infer<typeof CarSchema>;
export type CarSuggestions = z.infer<typeof CarSuggestionsSchema>;
export type SearchIntent = z.infer<typeof SearchIntentSchema>;
export type JudgeResult = z.infer<typeof JudgeResultSchema>;
export type SearchResponse = z.infer<typeof SearchResponseSchema>;
export type SearchProgressStage = z.infer<typeof SearchProgressStageSchema>;
export type SearchProgressDetails = z.infer<typeof SearchProgressDetailsSchema>;
export type SearchProgress = z.infer<typeof SearchProgressSchema>;
export type FindCarsRequest = z.infer<typeof FindCarsRequestSchema>;
export type PinnedCarRequest = z.infer<typeof PinnedCarSchema>;
export type RefineSearchRequest = z.infer<typeof RefineSearchRequestSchema>;
