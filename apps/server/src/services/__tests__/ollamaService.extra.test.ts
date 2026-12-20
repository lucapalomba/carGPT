import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { z } from 'zod';

const TestSchema = z.object({ test: z.boolean() });

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));

vi.mock('../../utils/logger.js', () => ({ default: mockLogger }));

const mockGeneration = vi.hoisted(() => vi.fn());
vi.mock('../../utils/langfuse.js', () => ({
  default: { generation: mockGeneration, trace: vi.fn() },
  langfuse: { generation: mockGeneration, trace: vi.fn() },
}));

vi.mock('../../utils/langfuseUtils.js', () => ({
  forceFlushLangfuse: vi.fn().mockResolvedValue(undefined),
}));

import { OllamaService } from '../ollamaService.js';
import { config } from '../../config/index.js';

const buildService = () => {
  return new OllamaService();
};

describe('OllamaService extra coverage', () => {
  // Deep copy so nested objects (models, etc.) are restored too.
  const originalCloud = structuredClone(config.ollama);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn());
    Object.assign(config.ollama, structuredClone(originalCloud));
  });

  afterEach(() => {
    Object.assign(config.ollama, structuredClone(originalCloud));
    vi.unstubAllGlobals();
  });

  describe('convenience wrappers', () => {
    it('analyzeIntent delegates to callOllamaStructured with a model override', async () => {
      const service = buildService();
      const spy = vi.spyOn(service, 'callOllamaStructured').mockResolvedValue({ ok: true });

      await service.analyzeIntent('find a car', undefined, 'custom-model');

      expect(spy).toHaveBeenCalledWith(
        [{ role: 'user', content: 'Analyze the user intent: find a car' }],
        expect.anything(),
        undefined,
        'intent_analysis',
        'custom-model'
      );
    });

    it('generateSuggestions, elaborateContent and evaluateDecision forward their inputs', async () => {
      const service = buildService();
      const spy = vi.spyOn(service, 'callOllamaStructured').mockResolvedValue({ ok: true });

      await service.generateSuggestions('ctx');
      await service.elaborateContent('summary', 'ctx');
      await service.evaluateDecision({ a: 1 }, { c: 2 });

      expect(spy).toHaveBeenNthCalledWith(1, expect.any(Array), expect.anything(), undefined, 'suggestion_generation', undefined);
      expect(spy).toHaveBeenNthCalledWith(2, expect.any(Array), expect.anything(), undefined, 'content_elaboration', undefined);
      expect(spy).toHaveBeenNthCalledWith(3, expect.any(Array), expect.anything(), undefined, 'decision_evaluation', undefined);
    });
  });

  describe('cloud configuration', () => {
    it('returns true when cloud is disabled', async () => {
      const service = buildService();
      config.ollama.cloudEnabled = false;

      await expect(service.verifyCloudConfiguration()).resolves.toBe(true);
    });

    it('returns false when the cloud api key is missing', async () => {
      const service = buildService();
      config.ollama.cloudEnabled = true;
      config.ollama.cloudApiKey = undefined;
      config.ollama.cloudUrl = 'https://cloud.example.com';

      await expect(service.verifyCloudConfiguration()).resolves.toBe(false);
      expect(mockLogger.warn).toHaveBeenCalled();
    });

    it('returns false when the cloud url is missing', async () => {
      const service = buildService();
      config.ollama.cloudEnabled = true;
      config.ollama.cloudApiKey = 'key';
      config.ollama.cloudUrl = undefined;

      await expect(service.verifyCloudConfiguration()).resolves.toBe(false);
    });

    it('uses cloud headers and returns response.ok for a configured cloud', async () => {
      const service = buildService();
      config.ollama.cloudEnabled = true;
      config.ollama.cloudApiKey = 'secret';
      config.ollama.cloudUrl = 'https://cloud.example.com';
      vi.mocked(fetch).mockResolvedValue({ ok: true } as any);

      await expect(service.verifyCloudConfiguration()).resolves.toBe(true);
      expect(fetch).toHaveBeenCalledWith(
        'https://cloud.example.com/api/tags',
        expect.objectContaining({ headers: { Authorization: 'Bearer secret' } })
      );
    });

    it('returns false when the cloud request throws', async () => {
      const service = buildService();
      config.ollama.cloudEnabled = true;
      config.ollama.cloudApiKey = 'secret';
      config.ollama.cloudUrl = 'https://cloud.example.com';
      vi.mocked(fetch).mockRejectedValue(new Error('network'));

      await expect(service.verifyCloudConfiguration()).resolves.toBe(false);
    });

    it('routes structured calls through the cloud endpoint when enabled', async () => {
      const service = buildService();
      config.ollama.cloudEnabled = true;
      config.ollama.cloudApiKey = 'secret';
      config.ollama.cloudUrl = 'https://cloud.example.com';
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: async () => ({ message: { content: '{"test": true}' } }),
      } as any);

      await service.callOllamaStructured([{ role: 'user', content: 'hi' }], TestSchema, undefined, 'op');

      const [url, options] = vi.mocked(fetch).mock.calls[0];
      expect(url).toBe('https://cloud.example.com/api/chat');
      expect((options as any).headers.Authorization).toBe('Bearer secret');
    });
  });

  describe('callOllamaStructured option parsing', () => {
    it('throws an OllamaError when OLLAMA_OPTIONS is invalid JSON', async () => {
      const service = buildService();
      config.ollama.options = 'not-json';

      await expect(
        service.callOllamaStructured([{ role: 'user', content: 'hi' }], TestSchema)
      ).rejects.toThrow('Ollama API no configuration');
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  describe('connection pool lifecycle', () => {
    it('closeConnections aborts and clears active operations', async () => {
      const service = buildService();
      vi.mocked(fetch).mockImplementation(() => new Promise(() => {}));

      // Kick off a request without awaiting it so a connection stays active
      service.callOllamaStructured([{ role: 'user', content: 'hi' }], TestSchema, undefined, 'slow');
      await Promise.resolve();

      expect(() => service.closeConnections()).not.toThrow();
      expect(mockLogger.debug).toHaveBeenCalled();
    });

    it('waits for a free slot once the pool is saturated, then proceeds', async () => {
      const service = buildService();
      let call = 0;
      vi.mocked(fetch).mockImplementation(() => {
        call++;
        if (call <= 5) return new Promise(() => {});
        return Promise.resolve({
          ok: true,
          json: async () => ({ message: { content: '{"test": true}' } }),
        } as any);
      });

      // Saturate the pool (max 5) with hung requests
      for (let i = 0; i < 5; i++) {
        service.callOllamaStructured([{ role: 'user', content: 'hi' }], TestSchema, undefined, `hang-${i}`);
      }
      await Promise.resolve();

      // A 6th request must wait for a free connection; closing the pool resets
      // activeConnections so the waiter can proceed.
      const sixth = service.callOllamaStructured(
        [{ role: 'user', content: 'hi' }],
        TestSchema,
        undefined,
        'waiter'
      );

      await new Promise(resolve => setTimeout(resolve, 250));
      service.closeConnections();

      await expect(sixth).resolves.toEqual({ test: true });
    });
  });

  describe('parseJsonResponse', () => {
    it('parses bare arrays and fenced blocks without a language tag', async () => {
      const service = buildService();
      expect(service.parseJsonResponse('```\n[1,2,3]\n```')).toEqual([1, 2, 3]);
      expect(service.parseJsonResponse('[{"a":1}]')).toEqual([{ a: 1 }]);
    });
  });

  describe('model and operation routing', () => {
    it('routes vision operations to the vision model', async () => {
      const service = buildService();
      config.ollama.models.vision = 'vision-model';
      config.ollama.model = 'default-model';
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: async () => ({ message: { content: '{"test": true}' } }),
      } as any);

      await service.callOllamaStructured([{ role: 'user', content: 'hi' }], TestSchema, undefined, 'image_analysis');

      const body = JSON.parse((vi.mocked(fetch).mock.calls[0][1] as any).body);
      expect(body.model).toBe('vision-model');
    });

    it.each([
      ['translate_car', 'translation'],
      ['intent_check', 'intent_determination'],
      ['suggestion_pass', 'suggestion_generation'],
      ['elaborate_now', 'car_elaboration'],
      ['vision_pass', 'image_verification'],
      ['unknown_op', 'general'],
    ])('maps operation "%s" to type "%s"', async (operationName, expectedType) => {
      const service = buildService();
      mockGeneration.mockClear();
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: async () => ({ message: { content: '{"test": true}' }, usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 } }),
      } as any);

      await service.callOllamaStructured([{ role: 'user', content: 'hi' }], TestSchema, { id: 't' }, operationName);

      // getOperationType is only observable through the Langfuse generation metadata
      expect(mockGeneration).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: expect.objectContaining({ operationType: expectedType })
        })
      );
    });

    it('prefers an explicit model override', async () => {
      const service = buildService();
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: async () => ({ message: { content: '{"test": true}' } }),
      } as any);

      await service.callOllamaStructured([{ role: 'user', content: 'hi' }], TestSchema, undefined, 'op', 'override-model');

      const body = JSON.parse((vi.mocked(fetch).mock.calls[0][1] as any).body);
      expect(body.model).toBe('override-model');
    });

    it('turns the last system message into a user turn for all-system cloud prompts', async () => {
      const service = buildService();
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: async () => ({ message: { content: '{"test": true}' } }),
      } as any);

      await service.callOllamaStructured(
        [
          { role: 'system', content: 'first' },
          { role: 'system', content: 'last' },
        ],
        TestSchema,
        undefined,
        'elaborate_car',
        'glm-5.3-flash:cloud'
      );

      const body = JSON.parse((vi.mocked(fetch).mock.calls[0][1] as any).body);
      expect(body.messages).toEqual([
        { role: 'system', content: 'first' },
        { role: 'user', content: 'last' },
      ]);
      expect(body.keep_alive).toBe(config.ollama.keepAlive);
    });

    it('keeps messages unchanged for local models or when a user turn exists', async () => {
      const service = buildService();
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: async () => ({ message: { content: '{"test": true}' } }),
      } as any);

      const systemOnly = [{ role: 'system', content: 'only' }];
      await service.callOllamaStructured(systemOnly, TestSchema, undefined, 'op', 'local-model');
      const localBody = JSON.parse((vi.mocked(fetch).mock.calls[0][1] as any).body);
      expect(localBody.messages).toEqual(systemOnly);

      const withUser = [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'question' },
      ];
      await service.callOllamaStructured(withUser, TestSchema, undefined, 'op', 'glm-5.3-flash:cloud');
      const cloudBody = JSON.parse((vi.mocked(fetch).mock.calls[1][1] as any).body);
      expect(cloudBody.messages).toEqual(withUser);
    });
  });

  describe('verifyOllama cloud branches', () => {
    it('queries the cloud tags endpoint and matches by partial name', async () => {
      const service = buildService();
      config.ollama.cloudEnabled = true;
      config.ollama.cloudApiKey = 'secret';
      config.ollama.cloudUrl = 'https://cloud.example.com';
      config.ollama.model = 'llama';
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: async () => ({ models: [{ name: 'family/llama:latest' }] }),
      } as any);

      await expect(service.verifyOllama()).resolves.toBe(true);
      expect(fetch).toHaveBeenCalledWith(
        'https://cloud.example.com/api/tags',
        expect.objectContaining({ headers: { Authorization: 'Bearer secret' } })
      );
    });

    it('returns false when the cloud tags endpoint is not ok', async () => {
      const service = buildService();
      config.ollama.cloudEnabled = true;
      config.ollama.cloudUrl = 'https://cloud.example.com';
      vi.mocked(fetch).mockResolvedValue({ ok: false, status: 401 } as any);

      await expect(service.verifyOllama()).resolves.toBe(false);
    });
  });

  describe('error response handling', () => {
    it('tolerates an unreadable error body', async () => {
      const service = buildService();
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        text: async () => {
          throw new Error('cannot read');
        },
      } as any);

      await expect(
        service.callOllamaStructured([{ role: 'user', content: 'hi' }], TestSchema)
      ).rejects.toThrow('Unable to read error response body');
    });

    it('does not flush Langfuse on every structured call (issue #253)', async () => {
      const service = buildService();
      const langfuseUtils = await import('../../utils/langfuseUtils.js');
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: async () => ({ message: { content: '{"test": true}' } }),
      } as any);

      await expect(
        service.callOllamaStructured([{ role: 'user', content: 'hi' }], TestSchema)
      ).resolves.toEqual({ test: true });
      expect(langfuseUtils.forceFlushLangfuse).not.toHaveBeenCalled();
    });

    it('rejects a payload that does not match the Zod schema (issue #227)', async () => {
      const service = buildService();
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: async () => ({ message: { content: '{"test": "not-a-boolean"}' } }),
      } as any);

      await expect(
        service.callOllamaStructured([{ role: 'user', content: 'hi' }], TestSchema, undefined, 'intent_analysis')
      ).rejects.toThrow(/failed schema validation/);
      expect(mockLogger.error).toHaveBeenCalledWith(
        'Ollama structured output failed schema validation',
        expect.objectContaining({ operationName: 'intent_analysis' })
      );
    });

    it('reports schemaValidation as failed in the Langfuse generation (issue #227)', async () => {
      const service = buildService();
      mockGeneration.mockClear();
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: async () => ({ message: { content: '{"wrong": 1}' } }),
      } as any);

      await expect(
        service.callOllamaStructured([{ role: 'user', content: 'hi' }], TestSchema)
      ).rejects.toThrow();

      const failureCall = mockGeneration.mock.calls.find(
        ([gen]) => gen?.metadata?.schemaValidation === 'failed'
      );
      expect(failureCall).toBeDefined();
    });
  });

  describe('callOllamaDecision', () => {
    const questions = {
      flag: { type: 'noul' as const, instructions: 'Is it true?' }
    };
    const okResponse = {
      model: 'nimble',
      answers: { flag: { type: 'noul', noul: 0.9 } },
      usage: { input_tokens: 10, output_tokens: 1 }
    };

    it('posts to /v1/systemone, validates and records the generation', async () => {
      const service = buildService();
      vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => okResponse } as any);

      const result = await service.callOllamaDecision(
        { a: 1 },
        questions,
        { model: 'nimble', operationName: 'judge_evaluation', trace: { id: 'trace-1' } }
      );

      expect(result).toEqual(okResponse);
      const [url, options] = vi.mocked(fetch).mock.calls[0];
      expect(url).toBe(`${config.ollama.url}/v1/systemone`);
      expect((options as any).headers).toEqual({ 'Content-Type': 'application/json' });
      const body = JSON.parse((options as any).body);
      expect(body).toEqual({
        model: 'nimble',
        state: { a: 1 },
        questions,
        keep_alive: config.ollama.keepAlive
      });
      expect(mockGeneration).toHaveBeenCalledWith(expect.objectContaining({
        model: 'nimble',
        traceId: 'trace-1',
        usage: { input: 10, output: 1, total: 11 },
        metadata: expect.objectContaining({
          operationType: 'judge_evaluation',
          decisionModel: true,
          responseModel: 'nimble'
        })
      }));
    });

    it('routes vision operations to the vision decision model and forwards images', async () => {
      const service = buildService();
      config.ollama.decisionModels.vision = 'clef-flash';
      vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => okResponse } as any);

      await service.callOllamaDecision('state', questions, {
        images: ['base64-image'],
        operationName: 'vision_verification'
      });

      const body = JSON.parse((vi.mocked(fetch).mock.calls[0][1] as any).body);
      expect(body.model).toBe('clef-flash');
      expect(body.images).toEqual(['base64-image']);
    });

    it('routes judge operations to the judge decision model by default', async () => {
      const service = buildService();
      config.ollama.decisionModels.judge = 'nimble';
      vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => okResponse } as any);

      await service.callOllamaDecision('state', questions, { operationName: 'judge_evaluation' });

      const body = JSON.parse((vi.mocked(fetch).mock.calls[0][1] as any).body);
      expect(body.model).toBe('nimble');
      expect(body.images).toBeUndefined();
    });

    it('falls back to the default model for unknown operations', async () => {
      const service = buildService();
      config.ollama.model = 'default-model';
      vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => okResponse } as any);

      await service.callOllamaDecision('state', questions);

      const body = JSON.parse((vi.mocked(fetch).mock.calls[0][1] as any).body);
      expect(body.model).toBe('default-model');
    });

    it('uses the cloud endpoint with bearer auth when cloud is enabled', async () => {
      const service = buildService();
      config.ollama.cloudEnabled = true;
      config.ollama.cloudApiKey = 'secret';
      config.ollama.cloudUrl = 'https://cloud.example.com';
      vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => okResponse } as any);

      await service.callOllamaDecision('state', questions, { model: 'nimble' });

      const [url, options] = vi.mocked(fetch).mock.calls[0];
      expect(url).toBe('https://cloud.example.com/v1/systemone');
      expect((options as any).headers.Authorization).toBe('Bearer secret');
    });

    it('does not put base64 images into the Langfuse input', async () => {
      const service = buildService();
      mockGeneration.mockClear();
      vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => okResponse } as any);

      await service.callOllamaDecision('state', questions, {
        model: 'nimble',
        images: ['base64-image'],
        operationName: 'vision_verification'
      });

      const input = mockGeneration.mock.calls[0][0].input;
      expect(input.imageCount).toBe(1);
      expect(input.images).toBeUndefined();
    });

    it('throws OllamaError when the decision API returns an error status', async () => {
      const service = buildService();
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 400,
        statusText: 'Bad Request',
        text: async () => 'model not found'
      } as any);

      await expect(
        service.callOllamaDecision('state', questions, { model: 'nimble' })
      ).rejects.toThrow('Ollama decision API error: 400 Bad Request. Details: model not found');
    });

    it('tolerates an unreadable error body', async () => {
      const service = buildService();
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        text: async () => {
          throw new Error('cannot read');
        }
      } as any);

      await expect(
        service.callOllamaDecision('state', questions, { model: 'nimble' })
      ).rejects.toThrow('Unable to read error response body');
    });

    it('rejects a decision payload that fails schema validation', async () => {
      const service = buildService();
      vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ answers: {} }) } as any);

      await expect(
        service.callOllamaDecision('state', questions, { model: 'nimble', operationName: 'judge_evaluation' })
      ).rejects.toThrow(/failed schema validation/);
      expect(mockLogger.error).toHaveBeenCalledWith(
        'Ollama decision output failed schema validation',
        expect.objectContaining({ operationName: 'judge_evaluation' })
      );
    });

    it('wraps network errors in an OllamaError and records an error generation', async () => {
      const service = buildService();
      mockGeneration.mockClear();
      vi.mocked(fetch).mockRejectedValue(new Error('network down'));

      await expect(
        service.callOllamaDecision('state', questions, { model: 'nimble', operationName: 'judge_evaluation' })
      ).rejects.toThrow('Ollama Problem. network down');

      expect(mockGeneration).toHaveBeenCalledWith(expect.objectContaining({
        level: 'ERROR',
        statusMessage: 'network down'
      }));
    });

    it('wraps non-Error rejections as well', async () => {
      const service = buildService();
      vi.mocked(fetch).mockRejectedValue('string failure');

      await expect(
        service.callOllamaDecision('state', questions, { model: 'nimble' })
      ).rejects.toThrow('Ollama Problem. string failure');
    });
  });

  describe('warmUpModels', () => {
    it('preloads the chat model and the judge decision model', async () => {
      const service = buildService();
      config.ollama.model = 'ministral-3:3b';
      config.ollama.decisionModels.judge = 'nimble';
      vi.mocked(fetch).mockResolvedValue({ ok: true } as any);

      await service.warmUpModels();

      expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2);
      const [chatUrl, chatInit] = vi.mocked(fetch).mock.calls[0];
      expect(chatUrl).toBe(`${config.ollama.url}/api/chat`);
      expect(JSON.parse((chatInit as any).body)).toEqual({
        model: 'ministral-3:3b',
        messages: [],
        stream: false,
        keep_alive: config.ollama.keepAlive
      });
      const [judgeUrl, judgeInit] = vi.mocked(fetch).mock.calls[1];
      expect(judgeUrl).toBe(`${config.ollama.url}/v1/systemone`);
      const judgeBody = JSON.parse((judgeInit as any).body);
      expect(judgeBody.model).toBe('nimble');
      expect(judgeBody.questions.ready.type).toBe('noul');
      expect(judgeBody.keep_alive).toBe(config.ollama.keepAlive);
    });

    it('skips the judge preload when it is the same model as the chat model', async () => {
      const service = buildService();
      config.ollama.model = 'same-model';
      config.ollama.decisionModels.judge = 'same-model';
      vi.mocked(fetch).mockResolvedValue({ ok: true } as any);

      await service.warmUpModels();

      expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    });

    it('logs warnings instead of throwing when warm-up returns an error status', async () => {
      const service = buildService();
      config.ollama.model = 'ministral-3:3b';
      config.ollama.decisionModels.judge = 'nimble';
      vi.mocked(fetch)
        .mockResolvedValueOnce({ ok: false, status: 404 } as any)
        .mockResolvedValueOnce({ ok: false, status: 404 } as any);

      await expect(service.warmUpModels()).resolves.toBeUndefined();
      expect(mockLogger.warn).toHaveBeenCalledWith(
        'Ollama chat model warm-up failed',
        expect.objectContaining({ status: 404 })
      );
      expect(mockLogger.warn).toHaveBeenCalledWith(
        'Ollama judge model warm-up failed',
        expect.objectContaining({ status: 404 })
      );
    });

    it('logs a warning when a warm-up request rejects', async () => {
      const service = buildService();
      config.ollama.model = 'ministral-3:3b';
      config.ollama.decisionModels.judge = 'nimble';
      vi.mocked(fetch)
        .mockRejectedValueOnce(new Error('network down'))
        .mockRejectedValueOnce('boom');

      await expect(service.warmUpModels()).resolves.toBeUndefined();
      expect(mockLogger.warn).toHaveBeenCalledWith(
        'Ollama chat model warm-up failed',
        expect.objectContaining({ error: 'network down' })
      );
      expect(mockLogger.warn).toHaveBeenCalledWith(
        'Ollama judge model warm-up failed',
        expect.objectContaining({ error: 'boom' })
      );
    });
  });
});
