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
    it('should return permissive config in development', async () => {
      const { config } = await import('../index.js');
      config.isProduction = false;
      
      const result = getCorsConfig();
      expect(result.origin).toBe(true);
    });

    it('should return secure config in production', async () => {
      const { config } = await import('../index.js');
      config.isProduction = true;
      process.env.ALLOWED_ORIGINS = 'https://example.com';
      
      const result = getCorsConfig();
      expect(result.origin).toEqual(['https://example.com']);
    });

    it('should use fallback origin in production when ALLOWED_ORIGINS is missing', async () => {
      const { config } = await import('../index.js');
      config.isProduction = true;
      const originalOrigins = process.env.ALLOWED_ORIGINS;
      delete process.env.ALLOWED_ORIGINS;
      
      const result = getCorsConfig();
      expect(result.origin).toEqual(['http://localhost:3000']);
      
      process.env.ALLOWED_ORIGINS = originalOrigins;
    });
  });
});