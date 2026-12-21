import express from 'express';

import cors from 'cors';
import helmet from 'helmet';

import { config, validateConfig } from './src/config/index.js';
// Services will be injected via DI container

import { 
  unhandledRejectionHandler,
  uncaughtExceptionHandler 
} from './src/middleware/errorHandler.js';
import { 
  requestLogger, 
  responseTimeMiddleware,
  requestIdMiddleware 
} from './src/middleware/requestLogger.js';
import { sessionIdMiddleware } from './src/middleware/session.js';
import { 
  setupDevelopmentEnvironment,
  setupRoutes,
  logServerInfo,
  setupGracefulShutdown
} from './src/utils/serverSetup.js';
import { 
  setupDevelopmentFeatures,
  setupProductionFeatures,

  getCorsConfig
} from './src/config/environment.js';
import { container, registerDependencies } from './src/container/index.js';
import { SERVICE_IDENTIFIERS, IOllamaService } from './src/container/interfaces.js';

// Validate configuration on startup
validateConfig();

// Register all dependencies
registerDependencies();

const app = express();

// Setup global error handlers
unhandledRejectionHandler();
uncaughtExceptionHandler();

// Apply environment-specific features
setupDevelopmentFeatures();
setupProductionFeatures();

// Apply middleware with environment-specific configuration
// Core middleware stack
app.use([
  helmet(),
  sessionIdMiddleware,
  requestIdMiddleware,
  responseTimeMiddleware,
  requestLogger,
  cors(getCorsConfig()),
  express.json({ limit: '100kb' })
]);

// Setup environment-specific features
setupDevelopmentEnvironment(app);

// Setup routes
setupRoutes(app);

// Start Server
const startServer = async () => {
  const ollamaService = container.get<IOllamaService>(SERVICE_IDENTIFIERS.OLLAMA_SERVICE);
  const isOllamaReady = await ollamaService.verifyOllama();
  
  const server = app.listen(config.port, () => {
    logServerInfo(isOllamaReady);
  });

  // Preload the configured models in the background so the first search is not
  // cold (model load can add ~1 minute on local disks).
  void ollamaService.warmUpModels();

  // Setup graceful shutdown
  setupGracefulShutdown(server);
};

startServer();
