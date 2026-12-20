import { Request, Response, NextFunction } from 'express';
import PQueue from 'p-queue';
import { config } from '../config/index.js';
import logger from '../utils/logger.js';

let ollamaQueue: PQueue;

const initializeQueue = () => {
  if (!ollamaQueue) {
    ollamaQueue = new PQueue({
      concurrency: config.rateLimit.ollamaQueue.concurrency
    });

    ollamaQueue.addEventListener('active', () => {
      logger.debug('Ollama queue request started', {
        size: ollamaQueue.size,
        pending: ollamaQueue.pending
      });
    });

    ollamaQueue.addEventListener('idle', () => {
      logger.debug('Ollama queue is idle');
    });

    logger.info('Ollama request queue initialized', {
      concurrency: config.rateLimit.ollamaQueue.concurrency,
      timeout: config.rateLimit.ollamaQueue.timeout,
      maxQueueSize: config.rateLimit.ollamaQueue.maxQueueSize
    });
  }
  return ollamaQueue;
};

export interface QueueInfo {
  queuedAt: number;
  position: number;
}

// Augment Express Request type
declare module 'express' {
  interface Request {
    queueInfo?: QueueInfo;
  }
}

/**
 * Middleware to queue Ollama requests to prevent overload (#226).
 *
 * A queue slot is held for the whole request — from the moment the handler
 * starts until the response finishes or the client disconnects — so
 * `OLLAMA_QUEUE_CONCURRENCY` really bounds the number of concurrent
 * Ollama-backed requests, and `OLLAMA_QUEUE_MAX_SIZE` bounds the waiting queue.
 * `OLLAMA_QUEUE_TIMEOUT` limits the time spent *waiting* in the queue: a
 * request that does not start within the timeout answers 504. A client that
 * disconnects while still queued is aborted and never starts the handler.
 */
export const queueOllamaRequest = (req: Request, res: Response, next: NextFunction) => {
  const queue = initializeQueue();
  const { timeout, maxQueueSize } = config.rateLimit.ollamaQueue;

  if (queue.size >= maxQueueSize) {
    logger.warn('Ollama queue full', {
      size: queue.size,
      pending: queue.pending,
      ip: req.ip
    });

    res.status(503).json({
      success: false,
      error: 'Server is busy processing requests. Please try again in a moment.',
      retryAfter: '30 seconds'
    });
    return;
  }

  // Abort the queued task if it is still waiting when the timeout expires or
  // the client disconnects before the request starts.
  const controller = new AbortController();
  const waitTimer = setTimeout(() => controller.abort(), timeout);
  waitTimer.unref?.();

  let started = false;
  const onClientClose = () => {
    if (!started) controller.abort();
  };
  res.once('close', onClientClose);

  queue
    .add(
      async () => {
        started = true;
        clearTimeout(waitTimer);
        res.off('close', onClientClose);

        // The client may have gone away while the request was queued: releasing
        // the slot immediately avoids running AI work nobody is waiting for.
        if (res.writableEnded || res.destroyed) {
          logger.info('Skipping queued Ollama request, client disconnected', {
            sessionId: req.sessionID,
            url: req.originalUrl
          });
          return;
        }

        req.queueInfo = {
          queuedAt: Date.now(),
          position: queue.pending
        };

        logger.info('Processing queued Ollama request', {
          sessionId: req.sessionID,
          url: req.originalUrl,
          queueSize: queue.size
        });

        next();

        // Hold the slot until the response has been sent (or the client left).
        await new Promise<void>((resolve) => {
          const done = () => {
            res.off('finish', done);
            res.off('close', done);
            resolve();
          };
          res.once('finish', done);
          res.once('close', done);
        });
      },
      { signal: controller.signal }
    )
    .catch((error: Error) => {
      clearTimeout(waitTimer);
      res.off('close', onClientClose);
      if (error?.name === 'AbortError' || error?.name === 'TimeoutError') {
        logger.error('Ollama request timeout', {
          sessionId: req.sessionID,
          url: req.originalUrl
        });
        // No 504 if the client disconnected or the response already started.
        if (!res.headersSent && !res.writableEnded && !res.destroyed) {
          res.status(504).json({
            success: false,
            error: 'Request timed out. The AI is taking too long to respond.',
            retryAfter: '60 seconds'
          });
        }
      } else {
        logger.error('Ollama queue error', { error: error.message });
        next(error);
      }
    });
};

/**
 * Get queue statistics
 */
export const getQueueStats = () => {
  const queue = initializeQueue();
  return {
    size: queue.size,
    pending: queue.pending,
    isPaused: queue.isPaused
  };
};
