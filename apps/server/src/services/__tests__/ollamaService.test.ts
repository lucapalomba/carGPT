import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OllamaService } from '../ollamaService.js';
import { OllamaError } from '../../utils/AppError.js';
import logger from '../../utils/logger.js';
import { z } from 'zod';

const TestSchema = z.object({
  test: z.boolean()
});
import { config } from '../../config/index.js';

describe('OllamaService', () => {
  let ollamaService: OllamaService;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn());
    vi.spyOn(logger, 'info').mockImplementation(() => logger);
    vi.spyOn(logger, 'error').mockImplementation(() => logger);
    vi.spyOn(logger, 'warn').mockImplementation(() => logger);
    vi.spyOn(logger, 'debug').mockImplementation(() => logger);
    
    ollamaService = new OllamaService();
  });

  describe('callOllamaStructured', () => {
    it('should return content on successful call', async () => {
      const mockResponse = {
        message: { content: '{"test": true}' },
        eval_count: 10,
        prompt_eval_count: 5
      };

      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: async () => mockResponse
      } as any);

      const messages = [{ role: 'user', content: 'test' }];
      const result = await ollamaService.callOllamaStructured(messages, TestSchema, undefined, 'test-operation');

      expect(result).toEqual({ test: true });
      expect(fetch).toHaveBeenCalled();
    });

    it('should throw OllamaError if fetch fails', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error'
      } as any);

      const messages = [{ role: 'user', content: 'test' }];
      await expect(ollamaService.callOllamaStructured(messages, TestSchema)).rejects.toThrow(OllamaError);
    });

    it('should throw OllamaError if connection fails', async () => {
      vi.mocked(fetch).mockRejectedValue(new Error('Network error'));

      const messages = [{ role: 'user', content: 'test' }];
      await expect(ollamaService.callOllamaStructured(messages, TestSchema)).rejects.toThrow('Ollama Problem. Network error');
    });

    it('should handle non-Error objects in catch block', async () => {
        vi.mocked(fetch).mockRejectedValue('String error');
        const messages = [{ role: 'user', content: 'test' }];
        await expect(ollamaService.callOllamaStructured(messages, TestSchema)).rejects.toThrow('Ollama Problem. String error');
        expect(logger.error).not.toHaveBeenCalled(); // Generation handles it now
    });
  });

  describe('parseJsonResponse', () => {
    it('should parse valid JSON', () => {
      const json = '{"key": "value"}';
      expect(ollamaService.parseJsonResponse(json)).toEqual({ key: 'value' });
    });

    it('should clean markdown blocks', () => {
      const json = '```json\n{"key": "value"}\n```';
      expect(ollamaService.parseJsonResponse(json)).toEqual({ key: 'value' });
    });

    it('should extract JSON from surrounding text', () => {
      const json = 'Here is the data: {"key": "value"} Hope it helps!';
      expect(ollamaService.parseJsonResponse(json)).toEqual({ key: 'value' });
    });

    it('should throw error for invalid JSON', () => {
      const json = '{"key": "value"';
      expect(() => ollamaService.parseJsonResponse(json)).toThrow('Failed to parse JSON');
    });
  });

  describe('verifyOllama', () => {
    it('should return true if model exists', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: async () => ({ models: [{ name: config.ollama.model }] })
      } as any);

      const result = await ollamaService.verifyOllama();
      expect(result).toBe(true);
    });

    it('should return false if model does not exist', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: async () => ({ models: [{ name: 'other_model' }] })
      } as any);

      const result = await ollamaService.verifyOllama();
      expect(result).toBe(false);
    });

    it('should return false if fetch fails', async () => {
      vi.mocked(fetch).mockRejectedValue(new Error('Network error'));

      const result = await ollamaService.verifyOllama();
      expect(result).toBe(false);
    });

    it('should handle non-Error catch objects', async () => {
        vi.mocked(fetch).mockRejectedValue('String error');
        const result = await ollamaService.verifyOllama();
        expect(result).toBe(false);
        expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('verifyImageContainsCar', () => {
    const decisionResult = (carMatch: number, overlay: number) => ({
      model: 'clef-flash',
      answers: {
        car_match: { type: 'noul', noul: carMatch },
        overlay_text: { type: 'noul', noul: overlay }
      },
      usage: { input_tokens: 10, output_tokens: 1 }
    });

    it('should return true if confidence thresholds are met', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(8)
      } as any);

      const spyDecision = vi.spyOn(ollamaService, 'callOllamaDecision').mockResolvedValue(decisionResult(0.9, 0.1) as any);

      const result = await ollamaService.verifyImageContainsCar('Toyota', 2020, 'http://img.jpg', {});
      expect(result).toBe(true);

      const [, questions, options] = spyDecision.mock.calls[0];
      expect(questions.car_match.type).toBe('noul');
      expect(questions.overlay_text.type).toBe('noul');
      expect(options).toEqual(expect.objectContaining({
        images: [expect.any(String)],
        operationName: 'vision_verification'
      }));
      spyDecision.mockRestore();
    });

    it('should return false if model confidence is low', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(8)
      } as any);

      vi.spyOn(ollamaService, 'callOllamaDecision').mockResolvedValue(decisionResult(0.1, 0.1) as any);

      const result = await ollamaService.verifyImageContainsCar('Toyota', 2020, 'http://img.jpg', {});
      expect(result).toBe(false);
    });

    it('should return false if text confidence is high', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(8)
      } as any);

      vi.spyOn(ollamaService, 'callOllamaDecision').mockResolvedValue(decisionResult(0.9, 0.9) as any);

      const result = await ollamaService.verifyImageContainsCar('Toyota', 2020, 'http://img.jpg', {});
      expect(result).toBe(false);
    });

    it('should return false if fetch fails', async () => {
      vi.mocked(fetch).mockResolvedValue({ ok: false } as any);
      const result = await ollamaService.verifyImageContainsCar('Toyota', 2020, 'http://img.jpg', {});
      expect(result).toBe(false);
    });

    it('should return false on error', async () => {
      vi.mocked(fetch).mockRejectedValue(new Error('Vision error'));
      const result = await ollamaService.verifyImageContainsCar('Toyota', 2020, 'http://img.jpg', {});
      expect(result).toBe(false);
    });

    it('should handle non-Error objects in catch block', async () => {
      vi.mocked(fetch).mockRejectedValue('Vision string error');
      const result = await ollamaService.verifyImageContainsCar('Toyota', 2020, 'http://img.jpg', {});
      expect(result).toBe(false);
      expect(logger.warn).toHaveBeenCalled();
    });

    it('should reject an image when the decision response lacks the expected answers', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(8)
      } as any);

      vi.spyOn(ollamaService, 'callOllamaDecision').mockResolvedValue({
        model: 'clef-flash',
        answers: {},
        usage: { input_tokens: 1, output_tokens: 0 }
      } as any);

      const result = await ollamaService.verifyImageContainsCar('Toyota', 2020, 'http://img.jpg', {});
      expect(result).toBe(false);
      expect(logger.warn).toHaveBeenCalled();
    });
  });
});
