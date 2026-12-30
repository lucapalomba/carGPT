import { Car, JudgeResult, SearchResponse } from '../services/ai/types.js';
import { Conversation } from '../services/conversationService.js';
import { DecisionQuestion, SystemOneResponse, type TranslationServiceInput } from '../utils/schemas.js';
import type {
  CatalogCondition,
  CatalogFilters,
  CatalogModelDetail,
  CatalogSearchResult,
  CatalogVerification
} from '../services/catalogService.js';
import type { ToolDefinition, ToolLoopResult } from '../services/ollamaService.js';

// Core service interfaces
export interface IConversationService {
  get(sessionId: string): Conversation | undefined;
  getOrInitialize(sessionId: string): Conversation;
  delete(sessionId: string): void;

  count(): number;
  /** Removes conversations idle for more than the TTL (optional for fakes). */
  cleanupExpired?(now?: Date): number;
  /** Stops the periodic cleanup timer (optional for fakes). */
  stopCleanup?(): void;
}

export interface IImageSearchService {
  searchCarImages(make: string, model: string, year: string, count: number): Promise<any[]>;
  searchMultipleCars(cars: Array<{ make: string; model: string; year?: string }>): Promise<Record<string, any[]>>;
}

export interface DecisionCallOptions {
  /** Explicit decision model override; defaults from the operation name. */
  model?: string;
  /** Base64-encoded images (PNG, JPEG or WebP) shared by every question. */
  images?: string[];
  trace?: any;
  operationName?: string;
}

export interface IOllamaService {
  parseJsonResponse(text: string): any;
  verifyOllama(): Promise<boolean>;
  verifyImageContainsCar(carInfo: string, year: string | number, imageUrl: string, trace: any): Promise<boolean>;
  closeConnections(): void;
  /** Preloads the configured chat and judge models so the first search is not cold. */
  warmUpModels(): Promise<void>;
  callOllamaStructured<T>(messages: any[], schema: any, trace?: any, operationName?: string, modelOverride?: string): Promise<T>;
  callOllamaDecision(
    state: unknown,
    questions: Record<string, DecisionQuestion>,
    options?: DecisionCallOptions
  ): Promise<SystemOneResponse>;
  /**
   * Runs a chat with tool calling: the model may call any tool in `tools`, the
   * callback executes it and the loop repeats until the model stops calling
   * tools, then the final answer is requested as structured output.
   */
  callOllamaWithTools<T>(
    messages: any[],
    schema: any,
    tools: ToolDefinition[],
    executeTool: (name: string, args: Record<string, unknown>) => Promise<unknown>,
    trace?: any,
    operationName?: string,
    modelOverride?: string
  ): Promise<ToolLoopResult<T>>;
}

export interface ICatalogService {
  /** Number of catalog searches since the last reset (A/B harness metric). */
  readonly searchCalls: number;
  /** True when the SQLite catalog database is available. */
  isAvailable(): boolean;
  /** Table counts of the open catalog, or null when unavailable. */
  stats(): { models: number; makes: number; specs: number; marketRows: number; markets: string[] } | null;
  /** Filtered candidate models with a deterministic fallback ladder. */
  searchModels(filters?: CatalogFilters): CatalogSearchResult;
  /** Full record (specs + per-market aggregates) for one model id. */
  getModel(id: string): CatalogModelDetail | null;
  /** Checks an LLM-suggested make/model against the catalog (existence, price band). */
  verifyCar(
    make: string,
    model: string,
    options?: { country?: string; market?: string; condition?: CatalogCondition; budgetMaxEur?: number }
  ): CatalogVerification;
  resetMetrics(): void;
  close(): void;
}

export interface IIntentService {
  determineSearchIntent(requirements: string, language: string, trace?: any): Promise<any>;
}

export interface ISuggestionService {
  getCarSuggestions(searchIntent: any, requirements: string, pinnedCarsPrompt: string, trace?: any): Promise<any>;
}

export interface IElaborationService {
  elaborateCars(cars: any[], searchIntent: any, trace?: any): Promise<Car[]>;
}

export interface ITranslationService {
  translateResults(result: any, language: string, trace?: any): Promise<TranslationServiceInput>;
  translateSingleCar(car: any, targetLanguage: string, trace: any, index: number): Promise<any>;
  translateAnalysis(analysis: string, targetLanguage: string, trace: any): Promise<string>;
}

export interface IEnrichmentService {
  enrichCarsWithImages(cars: Car[], trace?: any): Promise<Car[]>;
  filterImages(make: string, model: string, year: string | number, images: unknown[], trace: any): Promise<any[]>;
}

export interface IPromptService {
  loadTemplate(templateName: string): string;
}

export interface IAIService {
  findCarsWithImages(requirements: string, language: string, sessionId: string): Promise<SearchResponse>;
  refineCarsWithImages(feedback: string, language: string, sessionId: string, fullContext: string, pinnedCars?: Car[]): Promise<SearchResponse>;
  verify(): Promise<boolean>;
}

// Service identifiers for DI
export const SERVICE_IDENTIFIERS = {
  IMAGE_SEARCH_SERVICE: Symbol.for('ImageSearchService'),
  OLLAMA_SERVICE: Symbol.for('OllamaService'),
  INTENT_SERVICE: Symbol.for('IntentService'),
  SUGGESTION_SERVICE: Symbol.for('SuggestionService'),
  ELABORATION_SERVICE: Symbol.for('ElaborationService'),
  TRANSLATION_SERVICE: Symbol.for('TranslationService'),
  ENRICHMENT_SERVICE: Symbol.for('EnrichmentService'),
  AI_SERVICE: Symbol.for('AI_SERVICE'),
  PROMPT_SERVICE: Symbol.for('PromptService'),
  CONVERSATION_SERVICE: Symbol.for('CONVERSATION_SERVICE'),
  JUDGE_SERVICE: Symbol.for('JudgeService'),
  CATALOG_SERVICE: Symbol.for('CatalogService'),
} as const;

export interface IJudgeService {
  evaluateResponse(requirements: string, fullResponse: SearchResponse, language: string, trace?: any): Promise<JudgeResult | null>;
}
