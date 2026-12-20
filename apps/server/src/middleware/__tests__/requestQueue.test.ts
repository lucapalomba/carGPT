import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Request, Response } from 'express';

const mockLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
};

const queueConfig = {
  concurrency: 1,
  timeout: 50,
  maxQueueSize: 1,
};

vi.mock('../../config/index.js', () => ({
  config: {
    rateLimit: {
      ollamaQueue: queueConfig,
    },
  },
}));

vi.mock('../../utils/logger.js', () => ({
  default: mockLogger,
}));

const makeReq = (overrides: Partial<Request> = {}): Request => ({
  ip: '127.0.0.1',
  sessionID: 'session-1',
  originalUrl: '/api/find-cars',
  ...overrides,
} as unknown as Request);

type EmittingRes = Response & { emit: (event: string) => void };

const makeRes = (): EmittingRes => {
  const listeners = new Map<string, Set<() => void>>();
  const res: any = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    headersSent: false,
    writableEnded: false,
    destroyed: false,
    once: vi.fn((event: string, cb: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(cb);
      return res;
    }),
    off: vi.fn((event: string, cb: () => void) => {
      listeners.get(event)?.delete(cb);
      return res;
    }),
    emit: (event: string) => {
      // Mirror Node's ServerResponse: finish implies writableEnded, close implies destroyed
      if (event === 'finish') res.writableEnded = true;
      if (event === 'close') res.destroyed = true;
      for (const cb of [...(listeners.get(event) ?? [])]) cb();
    },
  };
  return res as EmittingRes;
};

describe('requestQueue middleware', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  afterEach(() => {
    // Ensure prototype spies from the timeout/error tests never leak
    vi.restoreAllMocks();
    queueConfig.concurrency = 1;
    queueConfig.timeout = 50;
    queueConfig.maxQueueSize = 1;
  });

  it('runs the task, attaches queue info and calls next on success', async () => {
    const { queueOllamaRequest } = await import('../requestQueue.js');
    const req = makeReq();
    const res = makeRes();
    const next = vi.fn();

    queueOllamaRequest(req, res, next);

    await vi.waitFor(() => expect(next).toHaveBeenCalled(), { timeout: 1000 });
    expect(req.queueInfo).toBeDefined();
    expect(req.queueInfo?.queuedAt).toBeTypeOf('number');
    res.emit('finish');
  });

  it('rejects with 503 when the queue is over the configured size', async () => {
    const { queueOllamaRequest } = await import('../requestQueue.js');
    const { config } = await import('../../config/index.js');
    (config.rateLimit.ollamaQueue as { maxQueueSize: number }).maxQueueSize = -1;

    const res = makeRes();
    const next = vi.fn();
    queueOllamaRequest(makeReq(), res, next);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, retryAfter: '30 seconds' })
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('holds the concurrency slot until the response finishes (issue #226)', async () => {
    const { queueOllamaRequest } = await import('../requestQueue.js');

    const res1 = makeRes();
    const next1 = vi.fn();
    queueOllamaRequest(makeReq(), res1, next1);
    await vi.waitFor(() => expect(next1).toHaveBeenCalled(), { timeout: 1000 });

    // First request is still in flight: with concurrency 1 the second must wait.
    const res2 = makeRes();
    const next2 = vi.fn();
    queueOllamaRequest(makeReq(), res2, next2);

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(next2).not.toHaveBeenCalled();

    // Finishing the first response releases the slot for the second request.
    res1.emit('finish');
    await vi.waitFor(() => expect(next2).toHaveBeenCalled(), { timeout: 1000 });
    res2.emit('finish');
  });

  it('releases the slot when the client disconnects', async () => {
    const { queueOllamaRequest } = await import('../requestQueue.js');

    const res1 = makeRes();
    const next1 = vi.fn();
    queueOllamaRequest(makeReq(), res1, next1);
    await vi.waitFor(() => expect(next1).toHaveBeenCalled(), { timeout: 1000 });

    const res2 = makeRes();
    const next2 = vi.fn();
    queueOllamaRequest(makeReq(), res2, next2);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(next2).not.toHaveBeenCalled();

    res1.emit('close');
    await vi.waitFor(() => expect(next2).toHaveBeenCalled(), { timeout: 1000 });
    res2.emit('finish');
  });

  it('aborts a queued request when the client disconnects while waiting', async () => {
    const { queueOllamaRequest } = await import('../requestQueue.js');

    const res1 = makeRes();
    const next1 = vi.fn();
    queueOllamaRequest(makeReq(), res1, next1);
    await vi.waitFor(() => expect(next1).toHaveBeenCalled(), { timeout: 1000 });

    const res2 = makeRes();
    const next2 = vi.fn();
    queueOllamaRequest(makeReq(), res2, next2);
    await new Promise((resolve) => setTimeout(resolve, 20));

    // Client goes away before the request starts
    res2.emit('close');

    // Free the first slot: the aborted request must not run nor answer
    res1.emit('finish');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(next2).not.toHaveBeenCalled();
    expect(res2.status).not.toHaveBeenCalled();

    // The queue is not stuck: a new request starts normally
    const res3 = makeRes();
    const next3 = vi.fn();
    queueOllamaRequest(makeReq(), res3, next3);
    await vi.waitFor(() => expect(next3).toHaveBeenCalled(), { timeout: 1000 });
    res3.emit('finish');
  });

  it('skips the handler when the response already ended before its slot opened', async () => {
    const { queueOllamaRequest } = await import('../requestQueue.js');

    const res1 = makeRes();
    const next1 = vi.fn();
    queueOllamaRequest(makeReq(), res1, next1);
    await vi.waitFor(() => expect(next1).toHaveBeenCalled(), { timeout: 1000 });

    const res2 = makeRes();
    const next2 = vi.fn();
    queueOllamaRequest(makeReq(), res2, next2);
    await new Promise((resolve) => setTimeout(resolve, 20));

    // Response already ended elsewhere before the slot opened
    (res2 as unknown as { writableEnded: boolean }).writableEnded = true;
    res1.emit('finish');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(next2).not.toHaveBeenCalled();

    // Slot was released immediately: the next request starts
    const res3 = makeRes();
    const next3 = vi.fn();
    queueOllamaRequest(makeReq(), res3, next3);
    await vi.waitFor(() => expect(next3).toHaveBeenCalled(), { timeout: 1000 });
    res3.emit('finish');
  });

  it('returns 504 when a queued request waits longer than the timeout', async () => {
    const { queueOllamaRequest } = await import('../requestQueue.js');

    // Occupy the single slot with a request that never finishes during the test.
    const res1 = makeRes();
    const next1 = vi.fn();
    queueOllamaRequest(makeReq(), res1, next1);
    await vi.waitFor(() => expect(next1).toHaveBeenCalled(), { timeout: 1000 });

    // Second request waits behind it and should time out (queue timeout is 50ms).
    const res2 = makeRes();
    const next2 = vi.fn();
    queueOllamaRequest(makeReq(), res2, next2);

    await vi.waitFor(() => expect(res2.status).toHaveBeenCalledWith(504), { timeout: 2000 });
    expect(res2.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, retryAfter: '60 seconds' })
    );
    expect(next2).not.toHaveBeenCalled();

    res1.emit('finish');
  });

  it('forwards non-timeout errors to next', async () => {
    const { queueOllamaRequest } = await import('../requestQueue.js');
    const PQueue = (await import('p-queue')).default;

    const addSpy = vi.spyOn(PQueue.prototype, 'add').mockRejectedValue(new Error('boom'));

    const res = makeRes();
    const next = vi.fn();
    queueOllamaRequest(makeReq(), res, next);

    await vi.waitFor(() => expect(next).toHaveBeenCalledWith(expect.any(Error)), { timeout: 2000 });
    expect(res.status).not.toHaveBeenCalled();

    addSpy.mockRestore();
  });

  it('reports queue stats', async () => {
    const { getQueueStats } = await import('../requestQueue.js');
    const stats = getQueueStats();

    expect(stats).toHaveProperty('size');
    expect(stats).toHaveProperty('pending');
    expect(stats).toHaveProperty('isPaused');
  });
});
