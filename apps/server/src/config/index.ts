import dotenv from 'dotenv';
import { readFileSync } from 'fs';
import logger from '../utils/logger.js';
import { resolveServerPath } from '../utils/assetPaths.js';
import { parseAllowedOrigins } from './allowedOrigins.js';

dotenv.config({ path: resolveServerPath('.env') });

interface OllamaConfig {
  url: string;
  model: string;
  cloudEnabled: boolean;
  cloudUrl?: string;
  cloudApiKey?: string;
  options?: string; // JSON string of options object
  /** Ollama `keep_alive` sent with every request, so models stay warm between searches. */
  keepAlive: string;
  models: {
    translation: string;
    suggestion: string;
    intent: string;
    elaboration: string;
    vision: string;
  };
  // Local Ollama decision models (System One API, /v1/systemone)
  decisionModels: {
    vision: string;
    judge: string;
  };
}



interface GoogleSearchConfig {
  apiKey?: string;
  cx?: string;
}

interface VisionConfig {
  modelConfidenceThreshold: number;
  textConfidenceThreshold: number;
}

interface JudgeConfig {
  /** Minimum quality score (0-100) for the judge to pass a result. */
  minScore: number;
  /** How many times the pipeline may be re-run when the judge requests it. */
  maxReevaluations: number;
}

interface RateLimitConfig {
  enabled: boolean;
  global: {
    windowMs: number;
    max: number;
  };
  findCars: {
    windowMs: number;
    max: number;
  };
  refineSearch: {
    windowMs: number;
    max: number;
  };
  health: {
    windowMs: number;
    max: number;
  };
  conversation: {
    windowMs: number;
    max: number;
  };
  slowDown: {
    windowMs: number;
    delayAfter: number;
    delayMs: number;
    maxDelayMs: number;
  };
  ollamaQueue: {
    concurrency: number;
    timeout: number;
    maxQueueSize: number;
  };
}

/** How the car catalog database is used by the suggestion step. */
export type CatalogMode = 'off' | 'prompt' | 'tool';

interface CatalogConfig {
  /** SQLite catalog built by `npm run catalog:db` (relative to the server cwd). */
  dbPath: string;
  /** off = ignore the catalog, prompt = inject retrieved candidates, tool = LLM calls search_catalog. */
  mode: CatalogMode;
}

interface AppConfig {
  port: number;
  ollama: OllamaConfig;
  aiProvider: string;
  mode: string;
  isProduction: boolean;

  googleSearch: GoogleSearchConfig;
  carouselImageLength: number;
  maxInterestingPropertiesCount: number;
  vision: VisionConfig;
  judge: JudgeConfig;
  sequentialPromiseExecution: boolean;
  aiRetryCount: number;
  catalog: CatalogConfig;
  rateLimit: RateLimitConfig;
}

/**
 * Production is detected when either APP_ENV or NODE_ENV is `production`, so
 * `APP_ENV=development` copied from `.env.example` cannot mask
 * `NODE_ENV=production` (and vice versa).
 */
const isProductionEnv = (): boolean =>
  process.env.APP_ENV === 'production' || process.env.NODE_ENV === 'production';

/**
 * Environment-specific configuration loaders
 * These only provide additional defaults for specific environments
 * Environment variables always take precedence
 */
const loadEnvironmentConfig = (): Partial<AppConfig> => {
  const env = isProductionEnv()
    ? 'production'
    : (process.env.APP_ENV || process.env.NODE_ENV || 'development');
  
  switch (env) {
    case 'production':
      return {
        isProduction: true,
        mode: 'production'
      };
      
    case 'test':
      return {
        mode: 'test'
      };
      
    default: // development
      return {
        isProduction: false,
        mode: 'development'
      };
  }
};

/**
 * Load configuration with environment variables taking precedence
 */
export const config: AppConfig = {
  // Environment variables take precedence over defaults
  port: Number(process.env.PORT) || 3000,
ollama: {
    url: process.env.OLLAMA_URL || 'http://localhost:11434',
    model: process.env.OLLAMA_MODEL || 'gpt-oss:120b-cloud',
    cloudEnabled: process.env.OLLAMA_CLOUD_ENABLED === 'true',
    cloudUrl: process.env.OLLAMA_CLOUD_URL,
    cloudApiKey: process.env.OLLAMA_CLOUD_API_KEY,
    options: process.env.OLLAMA_OPTIONS || '{"temperature": 0, "num_predict": 100000, "top_p": 1, "top_k": 5}',
    keepAlive: process.env.OLLAMA_KEEP_ALIVE || '30m',
    models: {
      translation: process.env.OLLAMA_MODEL_TRANSLATION || process.env.OLLAMA_MODEL || 'gpt-oss:120b-cloud',
      suggestion: process.env.OLLAMA_MODEL_SUGGESTION || process.env.OLLAMA_MODEL || 'gpt-oss:120b-cloud',
      intent: process.env.OLLAMA_MODEL_INTENT || process.env.OLLAMA_MODEL || 'gpt-oss:120b-cloud',
      elaboration: process.env.OLLAMA_MODEL_ELABORATION || process.env.OLLAMA_MODEL || 'gpt-oss:120b-cloud',
      vision: process.env.OLLAMA_MODEL_VISION || process.env.OLLAMA_MODEL || 'gpt-oss:120b-cloud'
    },
    decisionModels: {
      vision: process.env.OLLAMA_MODEL_DECISION_VISION || 'd3:2b',
      judge: process.env.OLLAMA_MODEL_DECISION_JUDGE || 'd3:2b'
    }
  },
  aiProvider: process.env.AI_PROVIDER || 'ollama',
  mode: isProductionEnv() ? 'production' : (process.env.APP_ENV || process.env.NODE_ENV || 'development'),
  isProduction: isProductionEnv(),

  googleSearch: {
    apiKey: process.env.GOOGLE_API_KEY,
    cx: process.env.GOOGLE_CX
  },
carouselImageLength: process.env.CAROUSEL_IMAGES_LENGTH !== undefined ? Number(process.env.CAROUSEL_IMAGES_LENGTH) : 1,
  maxInterestingPropertiesCount: Number(process.env.MAX_INTERESTING_PROPERTIES_COUNT) || 10,
  vision: {
    modelConfidenceThreshold: Number(process.env.VISION_MODEL_CONFIDENCE_THRESHOLD) || 0.8,
    textConfidenceThreshold: Number(process.env.VISION_TEXT_CONFIDENCE_THRESHOLD) || 0.2
  },
  judge: {
    minScore: process.env.JUDGE_MIN_SCORE !== undefined ? Number(process.env.JUDGE_MIN_SCORE) : 70,
    maxReevaluations: process.env.JUDGE_MAX_REEVALUATIONS !== undefined ? Number(process.env.JUDGE_MAX_REEVALUATIONS) : 1
  },
  sequentialPromiseExecution: process.env.SEQUENTIAL_PROMISE_EXECUTION === 'true',
  // Environment-specific overrides
  ...loadEnvironmentConfig(),
  aiRetryCount: Number(process.env.AI_RETRY_COUNT) || 2,
  catalog: {
    dbPath: process.env.CATALOG_DB_PATH || resolveServerPath('data', 'catalog', 'catalog.sqlite'),
    mode: (process.env.CATALOG_MODE === 'off' || process.env.CATALOG_MODE === 'prompt' || process.env.CATALOG_MODE === 'tool' ? process.env.CATALOG_MODE : 'tool')
  },
  rateLimit: {
    enabled: process.env.RATE_LIMIT_ENABLED !== 'false',
    global: {
      windowMs: Number(process.env.RATE_LIMIT_GLOBAL_WINDOW_MS) || 15 * 60 * 1000,
      max: Number(process.env.RATE_LIMIT_GLOBAL_MAX) || 100
    },
    findCars: {
      windowMs: Number(process.env.RATE_LIMIT_FIND_CARS_WINDOW_MS) || 15 * 60 * 1000,
      max: Number(process.env.RATE_LIMIT_FIND_CARS_MAX) || 10
    },
    refineSearch: {
      windowMs: Number(process.env.RATE_LIMIT_REFINE_SEARCH_WINDOW_MS) || 15 * 60 * 1000,
      max: Number(process.env.RATE_LIMIT_REFINE_SEARCH_MAX) || 15
    },
    health: {
      windowMs: Number(process.env.RATE_LIMIT_HEALTH_WINDOW_MS) || 60 * 1000,
      max: Number(process.env.RATE_LIMIT_HEALTH_MAX) || 100
    },
    conversation: {
      windowMs: Number(process.env.RATE_LIMIT_CONVERSATION_WINDOW_MS) || 15 * 60 * 1000,
      max: Number(process.env.RATE_LIMIT_CONVERSATION_MAX) || 50
    },
    slowDown: {
      windowMs: Number(process.env.RATE_LIMIT_SLOW_DOWN_WINDOW_MS) || 15 * 60 * 1000,
      delayAfter: Number(process.env.RATE_LIMIT_SLOW_DOWN_DELAY_AFTER) || 5,
      delayMs: 100,
      maxDelayMs: Number(process.env.RATE_LIMIT_SLOW_DOWN_MAX_DELAY_MS) || 2000
    },
    ollamaQueue: {
      concurrency: Number(process.env.OLLAMA_QUEUE_CONCURRENCY) || 3,
      timeout: Number(process.env.OLLAMA_QUEUE_TIMEOUT) || 60000,
      maxQueueSize: Number(process.env.OLLAMA_QUEUE_MAX_SIZE) || 20
    }
  }
};

/**
 * Validates required configuration
 */
export const validateConfig = (): void => {
  const requiredEnvVars = [];
  

  
  if (!config.ollama.url) {
    requiredEnvVars.push('OLLAMA_URL');
  }
  
  // Validate cloud configuration if enabled
  if (config.ollama.cloudEnabled) {
    if (!config.ollama.cloudApiKey) {
      requiredEnvVars.push('OLLAMA_CLOUD_API_KEY (required when OLLAMA_CLOUD_ENABLED=true)');
    }
    if (!config.ollama.cloudUrl) {
      requiredEnvVars.push('OLLAMA_CLOUD_URL (required when OLLAMA_CLOUD_ENABLED=true)');
    }
  }
  
  if (config.aiRetryCount < 0) {
    requiredEnvVars.push('AI_RETRY_COUNT (must be a non-negative number)');
  }

  // Production must declare its public origins: falling back to localhost
  // silently blocks every deployed SPA with an opaque CORS error.
  if (config.isProduction && parseAllowedOrigins().length === 0) {
    requiredEnvVars.push('ALLOWED_ORIGINS (required when APP_ENV or NODE_ENV is production)');
  }
  
  if (requiredEnvVars.length > 0) {
    throw new Error(`Missing required environment variables: ${requiredEnvVars.join(', ')}`);
  }
};

/**
 * Loads the swagger document from the filesystem.
 * @returns {Object} The JSON swagger document.
 */
export const loadSwaggerDocument = () => {
  try {
    return JSON.parse(readFileSync(resolveServerPath('swagger.json'), 'utf8'));
  } catch (error) {
    logger.warn('Failed to load swagger document', {
      error: error instanceof Error ? error.message : String(error)
    });
    return {};
  }
};