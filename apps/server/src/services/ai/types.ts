/**
 * Shared AI service types. The definitions live in the `@cargpt/shared`
 * workspace package (issues #234/#235); this module re-exports them so existing
 * server imports keep working.
 */
export type { Car, JudgeResult, SearchResponse } from '@cargpt/shared';
