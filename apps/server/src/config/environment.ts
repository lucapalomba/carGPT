import { config } from '../config/index.js';
import logger from '../utils/logger.js';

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
 * development falls back to the local Vite dev server origins.
 */
const DEFAULT_DEV_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000'
];

export const getCorsConfig = () => {
  const configuredOrigins = process.env.ALLOWED_ORIGINS
    ?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const origin = configuredOrigins?.length
    ? configuredOrigins
    : config.isProduction
      ? ['http://localhost:3000']
      : DEFAULT_DEV_ORIGINS;

  return {
    origin,
    credentials: true
  };
};