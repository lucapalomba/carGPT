import { describe, it, expect } from 'vitest';
import { OllamaConnectionPool } from '../ollamaService.js';

describe('OllamaConnectionPool (issue #252)', () => {
  it('grants at most maxConnections and wakes a waiter on release', async () => {
    const pool = new OllamaConnectionPool(2);

    const first = await pool.getConnection();
    const second = await pool.getConnection();
    expect(first.id).not.toBe(second.id);

    let thirdResolved = false;
    const third = pool.getConnection().then((connection) => {
      thirdResolved = true;
      return connection;
    });

    await Promise.resolve();
    expect(thirdResolved).toBe(false);

    pool.releaseConnection(first.id);
    const thirdConnection = await third;
    expect(thirdConnection.id).not.toBe(first.id);
    expect(thirdResolved).toBe(true);
  });

  it('tracks connections by id, not by a shared operation name', async () => {
    const pool = new OllamaConnectionPool(2);

    const a = await pool.getConnection();
    const b = await pool.getConnection();
    expect(a.id).not.toBe(b.id);

    // Releasing an unknown or already released id must not free another slot.
    pool.releaseConnection(9999);
    pool.releaseConnection(a.id);
    pool.releaseConnection(a.id);

    let extraResolved = false;
    void pool.getConnection().then(() => {
      extraResolved = true;
    });
    await Promise.resolve();
    // b still holds one slot, the extra call takes the second one.
    expect(extraResolved).toBe(true);
  });

  it('closeAll aborts active controllers and never exceeds the limit when waking waiters', async () => {
    const pool = new OllamaConnectionPool(1);
    const held = await pool.getConnection();

    let woken = 0;
    const waiters = [
      pool.getConnection().then((c) => { woken++; return c; }),
      pool.getConnection().then((c) => { woken++; return c; }),
    ];

    await Promise.resolve();
    expect(woken).toBe(0);

    pool.closeAll();
    expect(held.controller.signal.aborted).toBe(true);

    // Yield a macrotask so the woken waiters can run their continuation.
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Only one waiter can take the single slot; the other keeps waiting.
    expect(woken).toBe(1);

    const first = await waiters[0];
    pool.releaseConnection(first.id);
    await waiters[1];
    expect(woken).toBe(2);
  });
});
