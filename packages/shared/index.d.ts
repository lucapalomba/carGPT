/**
 * Shared types between the CarGPT frontend and backend (single source of truth).
 * Type-only package: consumers must use `import type`.
 */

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
  [key: string]: unknown;
}

export interface SearchResponse {
  cars: Car[];
  analysis?: string;
  ui_suggestions?: unknown;
  auto?: Car[]; // For some LLM responses that might stick to 'auto' key
  userLanguage?: string;
  user_market?: string;
  [key: string]: unknown;
}
