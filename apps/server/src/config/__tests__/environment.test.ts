import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { 
  setupDevelopmentFeatures, 
  setupProductionFeatures, 
  configureLogging, 

  getCorsConfig 
} from '../environment.js';

// Mock config
vi.mock('../index.js', () => ({
  config: {
    isProduction: false,

  }
}));

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn()
}));

vi.mock('../../utils/logger.js', () => ({ default: mockLogger }));

describe('environment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetModules();
  });

  describe('setupDevelopmentFeatures', () => {
    it('should log development features when not in production', async () => {
      const { config } = await import('../index.js');
      config.isProduction = false;
      
      setupDevelopmentFeatures();
      
      expect(mockLogger.info).toHaveBeenCalledWith(
        'Development features enabled',
        expect.objectContaining({ swaggerDocs: '/api-docs' })
      );
    });

    it('should not log development features when in production', async () => {
      const { config } = await import('../index.js');
      config.isProduction = true;
      
      setupDevelopmentFeatures();
      
      expect(mockLogger.info).not.toHaveBeenCalled();
    });
  });

  describe('setupProductionFeatures', () => {
    it('should log production features when in production', async () => {
      const { config } = await import('../index.js');
      config.isProduction = true;
      
      setupProductionFeatures();
      
      expect(mockLogger.info).toHaveBeenCalledWith(
        'Production mode detected',
        expect.objectContaining({ securityFeaturesActive: true })
      );
    });

    it('should not log production features when not in production', async () => {
      const { config } = await import('../index.js');
      config.isProduction = false;
      
      setupProductionFeatures();
      
      expect(mockLogger.info).not.toHaveBeenCalled();
    });
  });

  describe('configureLogging', () => {
    it('should return debug level for development', async () => {
      const { config } = await import('../index.js');
      config.isProduction = false;
      
      const result = configureLogging();
      expect(result).toEqual({ level: 'debug' });
    });

    it('should return info level for production', async () => {
      const { config } = await import('../index.js');
      config.isProduction = true;
      
      const result = configureLogging();
      expect(result).toEqual({ level: 'info' });
    });
  });



  describe('getCorsConfig', () => {
    const originalOrigins = process.env.ALLOWED_ORIGINS;

    beforeEach(() => {
      delete process.env.ALLOWED_ORIGINS;
    });

    afterEach(() => {
      if (originalOrigins === undefined) {
        delete process.env.ALLOWED_ORIGINS;
      } else {
        process.env.ALLOWED_ORIGINS = originalOrigins;
      }
    });

    it('should return the explicit local dev origins in development (issue #239)', async () => {
      const { config } = await import('../index.js');
      config.isProduction = false;

      const result = getCorsConfig();
      expect(result.origin).toEqual([
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost:3000'
      ]);
      expect(result.credentials).toBe(true);
    });

    it('should honour ALLOWED_ORIGINS in development too', async () => {
      const { config } = await import('../index.js');
      config.isProduction = false;
      process.env.ALLOWED_ORIGINS = 'https://app.example.com, https://admin.example.com';

      const result = getCorsConfig();
      expect(result.origin).toEqual(['https://app.example.com', 'https://admin.example.com']);
    });

    it('should return secure config in production', async () => {
      const { config } = await import('../index.js');
      config.isProduction = true;
      process.env.ALLOWED_ORIGINS = 'https://example.com';

      const result = getCorsConfig();
      expect(result.origin).toEqual(['https://example.com']);
    });

    it('should throw in production when ALLOWED_ORIGINS is missing (issue #330)', async () => {
      const { config } = await import('../index.js');
      config.isProduction = true;

      expect(() => getCorsConfig()).toThrow(/ALLOWED_ORIGINS/);
    });

    it('should throw in production when ALLOWED_ORIGINS is blank', async () => {
      const { config } = await import('../index.js');
      config.isProduction = true;
      process.env.ALLOWED_ORIGINS = ' , ';

      expect(() => getCorsConfig()).toThrow(/ALLOWED_ORIGINS/);
    });
  });
});
