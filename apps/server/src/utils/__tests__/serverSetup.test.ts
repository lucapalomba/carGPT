import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import express from 'express';
import { setupDevelopmentEnvironment, setupRoutes, logServerInfo, setupGracefulShutdown } from '../serverSetup.js';
import * as configModule from '../../config/index.js';
import logger from '../logger.js';

// Mock express
vi.mock('express', () => {
  const mockApp = {
    use: vi.fn(),
  };
  return {
    default: vi.fn(() => mockApp),
  };
});

// Mock swagger-ui-express
vi.mock('swagger-ui-express', () => {
  const passThrough = (req: unknown, res: unknown, next: () => void) => next();
  return {
    default: {
      serve: vi.fn(passThrough),
      setup: vi.fn(() => passThrough)
    },
    serve: vi.fn(passThrough),
    setup: vi.fn(() => passThrough)
  };
});

// Mock config
vi.mock('../../config/index.js', () => ({
  config: {
    isProduction: false,
    port: 3000,
    mode: 'development',
    ollama: {
      model: 'test-model',
    },
  },
  loadSwaggerDocument: vi.fn(() => ({})),
}));

// Mock logger
vi.mock('../logger.js', () => ({
  default: {
    info: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
  },
}));

// Mocks for the statically imported route/error modules (issue #229)
const { apiRoutesMock, notFoundHandlerMock, errorHandlerMock, mockFlushLangfuse } = vi.hoisted(() => ({
  apiRoutesMock: vi.fn(),
  notFoundHandlerMock: vi.fn(),
  errorHandlerMock: vi.fn(),
  mockFlushLangfuse: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../routes/api.js', () => ({
  default: apiRoutesMock,
}));

vi.mock('../../middleware/errorHandler.js', () => ({
  notFoundHandler: notFoundHandlerMock,
  errorHandler: errorHandlerMock,
}));

// Langfuse is flushed on shutdown (issue #253) - keep the client out of unit tests
vi.mock('../langfuseUtils.js', () => ({
  flushLangfuse: mockFlushLangfuse,
}));

// Mock the DI container: Ollama connections and the conversation cleanup timer
// are both released during graceful shutdown (#230, #253).
const mockCloseConnections = vi.fn();
const mockStopCleanup = vi.fn();
vi.mock('../../container/index.js', () => ({
  container: {
    get: vi.fn(() => ({ closeConnections: mockCloseConnections, stopCleanup: mockStopCleanup })),
  },
}));

describe('serverSetup', () => {
  let app: any;
  let mockServer: any;

  beforeEach(() => {
    vi.clearAllMocks();
    app = express();
    mockServer = {
      close: vi.fn((cb) => cb()),
    };
    vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    vi.spyOn(process, 'on').mockImplementation(() => process as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('setupDevelopmentEnvironment', () => {
    it('should set up swagger-ui in development mode', () => {
      // Mock isProduction to false
      (configModule.config as any).isProduction = false;
      
      setupDevelopmentEnvironment(app);
      
      // The middleware function is the second argument
      expect(app.use).toHaveBeenCalledWith('/api-docs', expect.any(Function), expect.anything(), expect.anything());
    });

    it('relaxes the CSP for the Swagger UI route so its inline script can run', () => {
      (configModule.config as any).isProduction = false;

      setupDevelopmentEnvironment(app);

      const apiDocsCall = (app.use as any).mock.calls.find((call: unknown[]) => call[0] === '/api-docs');
      const middleware = apiDocsCall[1] as (req: any, res: any, next: () => void) => void;
      const res = { setHeader: vi.fn() };
      const next = vi.fn();

      middleware({ originalUrl: '/api-docs/' }, res, next);

      expect(res.setHeader).toHaveBeenCalledWith(
        'Content-Security-Policy',
        expect.stringContaining("script-src 'self' 'unsafe-inline'")
      );
      expect(next).toHaveBeenCalled();
    });

    it('should not set up swagger-ui in production mode', () => {
      (configModule.config as any).isProduction = true;
      
      setupDevelopmentEnvironment(app);
      
      // Check that /api-docs was NOT called
      const calls: unknown[][] = (app.use as any).mock.calls;
      const apiDocsCall = calls.find(call => call[0] === '/api-docs');
      expect(apiDocsCall).toBeUndefined();
    });
  });

  describe('setupRoutes', () => {
    it('should be defined', () => {
      expect(setupRoutes).toBeDefined();
    });

    it('mounts api router, notFound and error handler synchronously, in that order (issue #229)', () => {
      setupRoutes(app);

      const calls = (app.use as any).mock.calls;
      expect(calls).toHaveLength(3);
      expect(calls[0][0]).toBe('/api');
      expect(calls[0][1]).toBe(apiRoutesMock);
      expect(calls[1][0]).toBe(notFoundHandlerMock);
      expect(calls[2][0]).toBe(errorHandlerMock);
    });
  });

  describe('logServerInfo', () => {
    it('should log server info', () => {
      logServerInfo(true);
      expect(logger.info).toHaveBeenCalled();
    });

    it('should log the startup banner in development', () => {
      (configModule.config as any).isProduction = false;
      logServerInfo(false);
      expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('CarGPT server is running'));
    });

    it('should not log the banner in production', () => {
      (configModule.config as any).isProduction = true;
      (logger.info as any).mockClear();
      logServerInfo(true);
      const bannerCalls = (logger.info as any).mock.calls.filter(
        (call: unknown[]) => typeof call[0] === 'string' && call[0].includes('CarGPT server is running')
      );
      expect(bannerCalls).toHaveLength(0);
    });
  });

  describe('setupGracefulShutdown', () => {
    it('should set up signal handlers', () => {
      setupGracefulShutdown(mockServer);
      expect(process.on).toHaveBeenCalledWith('SIGTERM', expect.any(Function));
      expect(process.on).toHaveBeenCalledWith('SIGINT', expect.any(Function));
    });

    it('should log, close the server and exit when a signal is received', async () => {
      mockCloseConnections.mockClear();
      mockStopCleanup.mockClear();
      mockFlushLangfuse.mockClear();
      setupGracefulShutdown(mockServer);

      // Capture the SIGTERM handler registered by setupGracefulShutdown
      const sigtermCall = (process.on as any).mock.calls.find(
        (call: unknown[]) => call[0] === 'SIGTERM'
      );
      const handler = sigtermCall[1] as (signal: string) => void;
      await handler('SIGTERM');

      // Resources are released synchronously before the server closes
      expect(mockCloseConnections).toHaveBeenCalled();
      expect(mockStopCleanup).toHaveBeenCalled();
      expect(logger.info).toHaveBeenCalledWith(
        expect.stringContaining('SIGTERM received')
      );
      expect(mockServer.close).toHaveBeenCalled();
      // Buffered Langfuse traces are flushed before exiting (issue #253)
      await vi.waitFor(() => {
        expect(mockFlushLangfuse).toHaveBeenCalled();
        expect(process.exit).toHaveBeenCalledWith(0);
      }, { timeout: 1000 });
    });

    it('should force exit when the server does not close in time', async () => {
      vi.useFakeTimers();
      const hangingServer = { close: vi.fn() };
      setupGracefulShutdown(hangingServer);

      const sigintCall = (process.on as any).mock.calls.filter(
        (call: unknown[]) => call[0] === 'SIGINT'
      ).pop();
      const handler = sigintCall[1] as (signal: string) => void;
      handler('SIGINT');

      // Flush the dynamic import chain before advancing the force-shutdown timer
      await vi.runAllTicks();
      await Promise.resolve();
      await Promise.resolve();

      vi.advanceTimersByTime(10000);
      expect(process.exit).toHaveBeenCalledWith(1);
      vi.useRealTimers();
    });
  });
});