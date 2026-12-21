/**
 * Persistent browser session identifier (issues #224, #225, #255).
 * The server keys conversations and rate limits on the `X-Session-Id` header,
 * so the same id must be sent on find, refine and reset requests and survive
 * page reloads.
 */
export const SESSION_ID_KEY = 'cargpt_session_id';

const createSessionId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Cryptographically secure fallback for environments without randomUUID.
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
};

let memorySessionId: string | null = null;

/**
 * Returns the session id stored in localStorage, creating and persisting one
 * on first use. Falls back to a stable in-memory id when storage is
 * unavailable (private browsing, SSR, quota errors).
 */
export const getSessionId = (): string => {
  try {
    const existing = localStorage.getItem(SESSION_ID_KEY);
    if (existing) {
      return existing;
    }
    const id = createSessionId();
    localStorage.setItem(SESSION_ID_KEY, id);
    return id;
  } catch {
    memorySessionId ??= createSessionId();
    return memorySessionId;
  }
};
