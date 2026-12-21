import { describe, it, expect, vi } from 'vitest';
import type { Request, Response } from 'express';
import {
  SESSION_ID_HEADER,
  SESSION_ID_RESPONSE_HEADER,
  isValidSessionId,
  sessionIdMiddleware
} from '../session.js';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const makeReq = (headers: Record<string, unknown> = {}): Request =>
  ({ headers } as unknown as Request);

const makeRes = () => ({ setHeader: vi.fn() } as unknown as Response & { setHeader: ReturnType<typeof vi.fn> });

describe('sessionIdMiddleware (issue #224)', () => {
  it('uses the X-Session-Id request header when it is valid and echoes it', () => {
    const req = makeReq({ [SESSION_ID_HEADER]: 'session-1234-uuid-like' });
    const res = makeRes();
    const next = vi.fn();

    sessionIdMiddleware(req, res, next);

    expect(req.sessionID).toBe('session-1234-uuid-like');
    expect(res.setHeader).toHaveBeenCalledWith(SESSION_ID_RESPONSE_HEADER, 'session-1234-uuid-like');
    expect(next).toHaveBeenCalled();
  });

  it('generates a UUID when the header is missing', () => {
    const req = makeReq();
    const res = makeRes();

    sessionIdMiddleware(req, res, vi.fn());

    expect(req.sessionID).toMatch(UUID_V4);
    expect(res.setHeader).toHaveBeenCalledWith(SESSION_ID_RESPONSE_HEADER, req.sessionID);
  });

  it('rejects malformed, empty and oversized session ids', () => {
    expect(isValidSessionId('')).toBe(false);
    expect(isValidSessionId('a'.repeat(129))).toBe(false);
    expect(isValidSessionId('bad id with spaces')).toBe(false);
    expect(isValidSessionId('bad/id')).toBe(false);
    expect(isValidSessionId(undefined)).toBe(false);
    expect(isValidSessionId(['abc'])).toBe(false);
    expect(isValidSessionId('abc_DEF-123.x:y')).toBe(true);
  });

  it('generates a new id when the header is invalid or repeated', () => {
    const invalid = makeReq({ [SESSION_ID_HEADER]: 'not valid!' });
    sessionIdMiddleware(invalid, makeRes(), vi.fn());
    expect(invalid.sessionID).toMatch(UUID_V4);

    const repeated = makeReq({ [SESSION_ID_HEADER]: ['first-valid-id', 'second-valid-id'] });
    sessionIdMiddleware(repeated, makeRes(), vi.fn());
    expect(repeated.sessionID).toBe('first-valid-id');
  });
});
