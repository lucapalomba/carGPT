/**
 * Request body schemas for the cars endpoints (issue #240).
 *
 * The definitions live in the shared package (single source of truth for the
 * API contract, issue #326); this module re-exports them so server imports
 * keep working. Unknown object keys are stripped so only the documented fields
 * reach the AI pipeline.
 */
export {
  FindCarsRequestSchema,
  RefineSearchRequestSchema,
  PinnedCarSchema,
} from '@cargpt/shared';
export type {
  FindCarsRequest,
  RefineSearchRequest,
  PinnedCarRequest,
} from '@cargpt/shared';
