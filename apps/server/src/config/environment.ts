import { config } from '../config/index.js';
import logger from '../utils/logger.js';
import { parseAllowedOrigins } from './allowedOrigins.js';

/**
 * Development-specific setup
 */
export const setupDevelopmentFeatures = () => {
  if (!config.isProduction) {
    logger.info('Development features enabled', {
      swaggerDocs: '/api-docs',
      debugLogging: true,
      hotReload: true
    });
  }
};

/**
 * Production-specific setup
 */
export const setupProductionFeatures = () => {
  if (config.isProduction) {
    logger.info('Production mode detected', {
      optimizationsEnabled: true,
      debugFeaturesDisabled: true,
      securityFeaturesActive: true
    });
  }
};

/**
 * Environment-specific logging configuration
 */
export const configureLogging = () => {
  const logLevel = config.isProduction ? 'info' : 'debug';
  return { level: logLevel };
};



/**
 * CORS configuration based on environment
 * `ALLOWED_ORIGINS` (comma-separated) overrides the defaults in every mode;
 * development falls back to the local Vite dev server origins. Production
 * requires `ALLOWED_ORIGINS` and throws instead of silently blocking the SPA.
 */
const DEFAULT_DEV_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000'
];

export const getCorsConfig = () => {
  const configuredOrigins = parseAllowedOrigins();

  if (config.isProduction && configuredOrigins.length === 0) {
    throw new Error('ALLOWED_ORIGINS must be set when APP_ENV or NODE_ENV is production');
  }

  const origin = configuredOrigins.length > 0
    ? configuredOrigins
    : DEFAULT_DEV_ORIGINS;

  return {
    origin,
    credentials: true
  };
};