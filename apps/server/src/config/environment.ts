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
 */
export const getCorsConfig = () => {
  if (config.isProduction) {
    return {
      origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000'],
      credentials: true
    };
  }
  
  return {
    origin: true,
    credentials: true
  };
};