import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getSessionId, SESSION_ID_KEY } from '../sessionId.js';

describe('getSessionId (issues #225, #255)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('creates a UUID, persists it and returns the same id on later calls', () => {
    const first = getSessionId();
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    expect(localStorage.getItem(SESSION_ID_KEY)).toBe(first);
    expect(getSessionId()).toBe(first);
  });

  it('reuses an id already stored in localStorage', () => {
    localStorage.setItem(SESSION_ID_KEY, 'stored-session-id');
    expect(getSessionId()).toBe('stored-session-id');
  });

  it('falls back to a stable in-memory id when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled');
    });

    const first = getSessionId();
    expect(first).toBeTruthy();
    expect(getSessionId()).toBe(first);
  });

  it('builds the id from crypto.getRandomValues when randomUUID is unavailable', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array) => {
        for (let i = 0; i < bytes.length; i++) bytes[i] = i + 1;
        return bytes;
      }
    });

    const id = getSessionId();
    expect(id).toBe('0102030405060708090a0b0c0d0e0f10');
    vi.unstubAllGlobals();
  });
});
