import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

/** Request header the web client uses to send its persistent session id. */
export const SESSION_ID_HEADER = 'x-session-id';
/** Response header echoing the session id used for the request. */
export const SESSION_ID_RESPONSE_HEADER = 'X-Session-Id';

const MAX_SESSION_ID_LENGTH = 128;
const SESSION_ID_PATTERN = /^[A-Za-z0-9._:-]+$/;

/**
 * A session id is client supplied, so accept only short, URL-safe tokens
 * (UUIDs, `session-...` fallbacks) and reject everything else.
 */
export const isValidSessionId = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= MAX_SESSION_ID_LENGTH &&
  SESSION_ID_PATTERN.test(value);

/**
 * Resolve the conversation session id for every request (issue #224).
 * Uses the `X-Session-Id` header when it is a valid token, otherwise generates
 * a UUID. The id is attached to `req.sessionID` (used by controllers, rate
 * limiting, logging and the request queue) and echoed in the response so a
 * client without a stored id can adopt it.
 */
export const sessionIdMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const headerValue = req.headers[SESSION_ID_HEADER];
  const candidate = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  const sessionId = isValidSessionId(candidate) ? candidate : randomUUID();

  req.sessionID = sessionId;
  res.setHeader(SESSION_ID_RESPONSE_HEADER, sessionId);
  next();
};
