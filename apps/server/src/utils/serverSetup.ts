import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { config, loadSwaggerDocument } from '../config/index.js';
import logger from '../utils/logger.js';
import apiRoutes from '../routes/api.js';
import { notFoundHandler, errorHandler } from '../middleware/errorHandler.js';
import { container } from '../container/index.js';
import { flushLangfuse } from '../utils/langfuseUtils.js';
import { SERVICE_IDENTIFIERS } from '../container/interfaces.js';
import type { IOllamaService, IConversationService } from '../container/interfaces.js';

/**
 * Setup development-specific middleware and routes
 */
export const setupDevelopmentEnvironment = (app: express.Application) => {
  if (!config.isProduction) {
    const swaggerDocument = loadSwaggerDocument();
    
    app.use('/api-docs', 
      (req: express.Request, res: express.Response, next: express.NextFunction) => {
        // Swagger UI injects an inline bootstrap script and inline styles; relax
        // the default helmet CSP for the docs route only so it stays usable.
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https:; img-src 'self' data:; font-src 'self' https: data:; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; object-src 'none'"
        );
        logger.debug(`Accessing Swagger UI at ${req.originalUrl}`);
        next();
      },
      swaggerUi.serve, 
      swaggerUi.setup(swaggerDocument, {
        explorer: true,
        customCss: '.swagger-ui .topbar { display: none }',
        customSiteTitle: "CarGPT API Documentation"
      })
    );
  }
};

/**
 * Setup application routes
 */
export const setupRoutes = (app: express.Application) => {
  app.use('/api', apiRoutes);

  // Error handling (must be after routes). Registered synchronously so a request
  // that arrives right after startup can never bypass the handlers (issue #229).
  app.use(notFoundHandler);
  app.use(errorHandler);
};

/**
 * Log server startup information
 */
export const logServerInfo = (isOllamaReady: boolean) => {
  logger.info('CarGPT server started successfully', {
    port: config.port,
    environment: config.mode,
    ollamaStatus: isOllamaReady ? 'Ready' : 'Not Detected',
    model: config.ollama.model
  });
  
  if (!config.isProduction) {
    logger.info(`
🚀 CarGPT server is running!
🌐 URL: http://localhost:${config.port}
📚 API Docs: http://localhost:${config.port}/api-docs
🤖 AI Model: ${config.ollama.model}
    `);
  }
};

/**
 * Setup graceful shutdown handlers
 */
export const setupGracefulShutdown = (server: any) => {
  const gracefulShutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down gracefully`);

    // Close Ollama connections
    const ollamaService = container.get<IOllamaService>(SERVICE_IDENTIFIERS.OLLAMA_SERVICE);
    if (ollamaService && typeof ollamaService.closeConnections === 'function') {
      ollamaService.closeConnections();
    }

    // Stop the conversation cleanup timer (issue #230)
    const conversationService = container.get<IConversationService>(SERVICE_IDENTIFIERS.CONVERSATION_SERVICE);
    conversationService?.stopCleanup?.();

    server.close(async () => {
      logger.info('Server closed');
      // Deliver buffered Langfuse traces before exiting (issue #253: no per-call flush)
      await flushLangfuse();
      process.exit(0);
    });

    // Force shutdown after 10s
    setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10000);
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
};