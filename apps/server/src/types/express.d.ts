declare global {
  namespace Express {
    interface Request {
      /**
       * Session identifier set by `sessionIdMiddleware` from the
       * `X-Session-Id` request header (or generated when missing/invalid).
       */
      sessionID: string;
    }
  }
}

export {};
