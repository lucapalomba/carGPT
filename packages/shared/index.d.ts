/**
 * Shared types between the CarGPT frontend and backend (single source of truth).
 * Type-only package: consumers must use `import type`.
 */

export interface CarSearchLink {
  provider: 'autoscout24' | 'automobile-it';
  label: string;
  url: string;
}

export interface Car {
  make: string;
  model: string;
  year: number | string;
  type?: string;
  price?: string;
  price_when_new?: string;
  market_availability?: string;
  strengths?: string[];
  weaknesses?: string[];
  reason?: string;
  pinned?: boolean;
  precise_model?: string;
  configuration?: string;
  percentage?: number;
  constraints_satisfaction?: Record<string, string>;
  vehicle_properties?: Record<string, {
    translatedLabel: string;
    value: string;
  }>;
  images?: Array<{
    url: string;
    thumbnailUrl?: string;
    source?: string;
    sourceUrl?: string;
  }>;
  budgetCheck?: 'within' | 'unknown';
  /** Deep links to the live marketplace searches for this car, built deterministically by the server. */
  search_links?: CarSearchLink[];
  [key: string]: unknown;
}

export interface JudgeResult {
  verdict: string;
  /** Judge quality score, 0-100. */
  vote: number;
  /** Deterministic completeness of the response, 0-100. */
  completeness: number;
  /** True when no rubric criterion failed and the score is at/above the pass threshold. */
  passed: boolean;
  /** Problems found: deterministic completeness issues plus failed rubric criteria. */
  problems: string[];
  /** Actionable notes the pipeline can feed back into a re-evaluation. */
  improvementNotes: string[];
  /** True when the judge asks for the pipeline to be re-run with the notes. */
  reevaluateRequested: boolean;
  /** How many pipeline attempts produced the returned result (set by AIService). */
  attempts?: number;
}

export interface SearchResponse {
  cars: Car[];
  analysis?: string;
  ui_suggestions?: unknown;
  auto?: Car[]; // For some LLM responses that might stick to 'auto' key
  userLanguage?: string;
  user_market?: string;
  judge?: JudgeResult;
  [key: string]: unknown;
}
