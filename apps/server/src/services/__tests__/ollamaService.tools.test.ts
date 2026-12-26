import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { OllamaService } from '../ollamaService.js';
import { OllamaError } from '../../utils/AppError.js';
import logger from '../../utils/logger.js';
import { config } from '../../config/index.js';
import { CATALOG_TOOL } from '../../utils/catalogFilters.js';

const FinalSchema = z.object({ choices: z.array(z.any()) });

const okJson = (body: unknown) => ({
  ok: true,
  status: 200,
  statusText: 'OK',
  json: async () => body,
  text: async () => JSON.stringify(body)
});

const toolCallResponse = (name: string, args: unknown) =>
  okJson({
    message: { role: 'assistant', content: '', tool_calls: [{ function: { name, arguments: args } }] },
    eval_count: 1,
    prompt_eval_count: 1
  });

const plainResponse = (content = '') =>
  okJson({ message: { role: 'assistant', content }, eval_count: 1, prompt_eval_count: 1 });

describe('OllamaService.callOllamaWithTools', () => {
  let service: OllamaService;

  beforeEach(() => {
    vi.clearAllMocks();
    config.ollama.cloudEnabled = false;
    vi.stubGlobal('fetch', vi.fn());
    vi.spyOn(logger, 'info').mockImplementation(() => logger);
    vi.spyOn(logger, 'error').mockImplementation(() => logger);
    vi.spyOn(logger, 'warn').mockImplementation(() => logger);
    vi.spyOn(logger, 'debug').mockImplementation(() => logger);
    service = new OllamaService();
  });

  it('executes tool calls, feeds results back and returns the structured answer', async () => {
    const executeTool = vi.fn().mockResolvedValue({ candidates: [{ id: 'volkswagen/golf' }] });
    vi.mocked(fetch)
      .mockResolvedValueOnce(toolCallResponse('search_catalog', { country: 'ITA' }) as any)
      .mockResolvedValueOnce(plainResponse() as any)
      .mockResolvedValueOnce(okJson({ message: { content: '{"choices":[]}' }, eval_count: 5, prompt_eval_count: 3 }) as any);

    const result = await service.callOllamaWithTools(
      [{ role: 'user', content: 'family car' }],
      FinalSchema,
      [CATALOG_TOOL],
      executeTool,
      undefined,
      'car_suggestions'
    );

    expect(result.result).toEqual({ choices: [] });
    expect(result.toolCalls).toEqual([
      { name: 'search_catalog', arguments: { country: 'ITA' }, resultBytes: expect.any(Number) }
    ]);
    expect(executeTool).toHaveBeenCalledWith('search_catalog', { country: 'ITA' });

    // First chat request carries the tool definition.
    const firstBody = JSON.parse((vi.mocked(fetch).mock.calls[0][1] as any).body);
    expect(firstBody.tools).toHaveLength(1);
    expect(firstBody.tools[0].function.name).toBe('search_catalog');
    expect(firstBody.format).toBeUndefined();

    // Final structured request includes the tool result and the JSON schema hint.
    const finalBody = JSON.parse((vi.mocked(fetch).mock.calls[2][1] as any).body);
    expect(finalBody.format).toBeDefined();
    const toolMessage = finalBody.messages.find((m: any) => m.role === 'tool');
    expect(toolMessage.tool_name).toBe('search_catalog');
    expect(JSON.parse(toolMessage.content)).toEqual({ candidates: [{ id: 'volkswagen/golf' }] });
    expect(finalBody.messages.at(-1).content).toContain('Produce the final answer now');
  });

  it('parses tool arguments passed as a JSON string and tolerates invalid JSON', async () => {
    const executeTool = vi.fn().mockResolvedValue({ ok: true });
    vi.mocked(fetch)
      .mockResolvedValueOnce(toolCallResponse('search_catalog', '{"market":"uk","limit":5}') as any)
      .mockResolvedValueOnce(toolCallResponse('search_catalog', 'not-json') as any)
      .mockResolvedValueOnce(plainResponse() as any)
      .mockResolvedValueOnce(okJson({ message: { content: '{"choices":[]}' } }) as any);

    const result = await service.callOllamaWithTools(
      [{ role: 'user', content: 'test' }],
      FinalSchema,
      [CATALOG_TOOL],
      executeTool
    );

    expect(executeTool).toHaveBeenNthCalledWith(1, 'search_catalog', { market: 'uk', limit: 5 });
    expect(executeTool).toHaveBeenNthCalledWith(2, 'search_catalog', {});
    expect(result.toolCalls).toHaveLength(2);
  });

  it('reports tool execution errors back to the model instead of failing', async () => {
    const executeTool = vi.fn().mockRejectedValue(new Error('db locked'));
    vi.mocked(fetch)
      .mockResolvedValueOnce(toolCallResponse('search_catalog', {}) as any)
      .mockResolvedValueOnce(plainResponse() as any)
      .mockResolvedValueOnce(okJson({ message: { content: '{"choices":[]}' } }) as any);

    await service.callOllamaWithTools([{ role: 'user', content: 'x' }], FinalSchema, [CATALOG_TOOL], executeTool);

    const finalBody = JSON.parse((vi.mocked(fetch).mock.calls[2][1] as any).body);
    const toolMessage = finalBody.messages.find((m: any) => m.role === 'tool');
    expect(JSON.parse(toolMessage.content)).toEqual({ error: 'db locked' });
  });

  it('stops after the round budget and still returns a structured answer', async () => {
    const executeTool = vi.fn().mockResolvedValue({});
    vi.mocked(fetch)
      .mockResolvedValueOnce(toolCallResponse('search_catalog', {}) as any)
      .mockResolvedValueOnce(toolCallResponse('search_catalog', {}) as any)
      .mockResolvedValueOnce(toolCallResponse('search_catalog', {}) as any)
      .mockResolvedValueOnce(toolCallResponse('search_catalog', {}) as any)
      .mockResolvedValueOnce(okJson({ message: { content: '{"choices":[]}' } }) as any);

    const result = await service.callOllamaWithTools([{ role: 'user', content: 'x' }], FinalSchema, [CATALOG_TOOL], executeTool);

    expect(result.toolCalls).toHaveLength(4);
    expect(result.result).toEqual({ choices: [] });
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(5);
  });

  it('throws OllamaError when a chat call fails', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
      json: async () => ({}),
      text: async () => 'boom'
    } as any);

    await expect(
      service.callOllamaWithTools([{ role: 'user', content: 'x' }], FinalSchema, [CATALOG_TOOL], vi.fn())
    ).rejects.toBeInstanceOf(OllamaError);
  });
});
