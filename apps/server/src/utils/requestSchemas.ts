import { z } from 'zod';

/**
 * Request body schemas for the cars endpoints (issue #240).
 * Validated at the controller boundary; unknown object keys are stripped so
 * only the documented fields reach the AI pipeline.
 */

const shortText = (max: number) => z.string().trim().max(max);
const stringList = (maxItems: number, maxLength: number) =>
  z.array(z.string().max(maxLength)).max(maxItems);

const PinnedCarSchema = z.object({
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

export const FindCarsRequestSchema = z.object({
  requirements: z.string()
    .trim()
    .min(10, 'Describe your needs in more detail (at least 10 characters)')
    .max(1000, 'Requirements are too long (max 1000 characters)')
}).strip();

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

export type FindCarsRequest = z.infer<typeof FindCarsRequestSchema>;
export type RefineSearchRequest = z.infer<typeof RefineSearchRequestSchema>;
export type PinnedCarRequest = z.infer<typeof PinnedCarSchema>;
