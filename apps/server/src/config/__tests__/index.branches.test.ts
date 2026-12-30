import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Prevent dotenv from reading the real .env so process.env is fully controlled.
vi.mock('dotenv', () => ({
  default: { config: vi.fn() },
}));

// Mock fs so we can drive loadSwaggerDocument down its success and failure paths.
vi.mock('fs', () => ({
  readFileSync: vi.fn(),
}));

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn()
}));

vi.mock('../../utils/logger.js', () => ({ default: mockLogger }));

const flushConfigEnv = () => {
  const keys = [
    'APP_ENV',
    'NODE_ENV',
    'OLLAMA_CLOUD_ENABLED',
    'OLLAMA_CLOUD_API_KEY',
    'OLLAMA_CLOUD_URL',
    'OLLAMA_URL',
    'AI_RETRY_COUNT',
    'ALLOWED_ORIGINS',
  ];
  keys.forEach(key => delete process.env[key]);
};

describe('config/index.ts branches', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    flushConfigEnv();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe('validateConfig', () => {
    it('requires cloud api key and url when cloud is enabled', async () => {
      process.env.OLLAMA_CLOUD_ENABLED = 'true';
      const { validateConfig } = await import('../index.js');

      expect(() => validateConfig()).toThrow(/OLLAMA_CLOUD_API_KEY/);
      expect(() => validateConfig()).toThrow(/OLLAMA_CLOUD_URL/);
    });

    it('passes when cloud is enabled and fully configured', async () => {
      process.env.OLLAMA_CLOUD_ENABLED = 'true';
      process.env.OLLAMA_CLOUD_API_KEY = 'key';
      process.env.OLLAMA_CLOUD_URL = 'https://cloud.example.com';
      const { validateConfig } = await import('../index.js');

      expect(() => validateConfig()).not.toThrow();
    });

    it('rejects a negative retry count', async () => {
      process.env.AI_RETRY_COUNT = '-1';
      const { validateConfig } = await import('../index.js');

      expect(() => validateConfig()).toThrow(/AI_RETRY_COUNT/);
    });

    it('requires ALLOWED_ORIGINS in production (issue #330)', async () => {
      process.env.NODE_ENV = 'production';
      const { validateConfig } = await import('../index.js');

      expect(() => validateConfig()).toThrow(/ALLOWED_ORIGINS/);
    });

    it('accepts production with a non-empty ALLOWED_ORIGINS list', async () => {
      process.env.NODE_ENV = 'production';
      process.env.ALLOWED_ORIGINS = 'https://cargpt.example.com';
      const { validateConfig } = await import('../index.js');

      expect(() => validateConfig()).not.toThrow();
    });

    it('rejects production when ALLOWED_ORIGINS only contains separators', async () => {
      process.env.NODE_ENV = 'production';
      process.env.ALLOWED_ORIGINS = ' , , ';
      const { validateConfig } = await import('../index.js');

      expect(() => validateConfig()).toThrow(/ALLOWED_ORIGINS/);
    });

    it('requires ALLOWED_ORIGINS when APP_ENV=production without NODE_ENV', async () => {
      process.env.APP_ENV = 'production';
      const { validateConfig } = await import('../index.js');

      expect(() => validateConfig()).toThrow(/ALLOWED_ORIGINS/);
    });

    it('treats NODE_ENV=production as production even when APP_ENV=development', async () => {
      process.env.APP_ENV = 'development';
      process.env.NODE_ENV = 'production';
      const { config, validateConfig } = await import('../index.js');

      expect(config.isProduction).toBe(true);
      expect(config.mode).toBe('production');
      expect(() => validateConfig()).toThrow(/ALLOWED_ORIGINS/);
    });
  });

  describe('environment-specific loading', () => {
    it('marks production mode', async () => {
      process.env.APP_ENV = 'production';
      const { config } = await import('../index.js');

      expect(config.isProduction).toBe(true);
      expect(config.mode).toBe('production');
    });

    it('marks production mode from NODE_ENV alone', async () => {
      process.env.NODE_ENV = 'production';
      const { config } = await import('../index.js');

      expect(config.isProduction).toBe(true);
      expect(config.mode).toBe('production');
    });

    it('marks test mode', async () => {
      process.env.APP_ENV = 'test';
      const { config } = await import('../index.js');

      expect(config.mode).toBe('test');
      expect(config.isProduction).toBe(false);
    });

    it('defaults to development', async () => {
      process.env.APP_ENV = 'development';
      const { config } = await import('../index.js');

      expect(config.mode).toBe('development');
      expect(config.isProduction).toBe(false);
    });

    it('parses OLLAMA_OPTIONS and numeric overrides', async () => {
      process.env.OLLAMA_OPTIONS = '{"temperature": 0.5}';
      process.env.CAROUSEL_IMAGES_LENGTH = '7';
      const { config } = await import('../index.js');

      expect(config.ollama.options).toBe('{"temperature": 0.5}');
      expect(config.carouselImageLength).toBe(7);
    });
  });

  describe('loadSwaggerDocument', () => {
    it('parses a valid swagger document from a module-relative path', async () => {
      const fs = await import('fs');
      const { fileURLToPath } = await import('node:url');
      const path = await import('node:path');
      const expectedPath = fileURLToPath(new URL('../../../swagger.json', import.meta.url));
      vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ openapi: '3.0.0' }));

      const { loadSwaggerDocument } = await import('../index.js');
      expect(loadSwaggerDocument()).toEqual({ openapi: '3.0.0' });
      expect(fs.readFileSync).toHaveBeenCalledWith(expectedPath, 'utf8');
      expect(path.isAbsolute(expectedPath)).toBe(true);
    });

    it('returns an empty object and warns when reading fails', async () => {
      const fs = await import('fs');
      vi.mocked(fs.readFileSync).mockImplementation(() => {
        throw new Error('ENOENT');
      });

      const { loadSwaggerDocument } = await import('../index.js');
      expect(loadSwaggerDocument()).toEqual({});
      expect(mockLogger.warn).toHaveBeenCalledWith(
        'Failed to load swagger document',
        expect.objectContaining({ error: 'ENOENT' })
      );
    });
  });
});
