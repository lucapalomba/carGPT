import 'reflect-metadata';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConversationService } from '../conversationService.js';

describe('ConversationService', () => {
  let conversationService: ConversationService;
  const sessionId = 'test-session-123';

  beforeEach(() => {
    conversationService = new ConversationService();
  });

  it('should initialize a new conversation if it does not exist', () => {
    const conversation = conversationService.getOrInitialize(sessionId);

    expect(conversation).toBeDefined();
    expect(conversation.sessionId).toBe(sessionId);
    expect(conversation.history).toEqual([]);
    expect(conversation.createdAt).toBeInstanceOf(Date);
  });

  it('should return an existing conversation', () => {
    const first = conversationService.getOrInitialize(sessionId);
    first.requirements = 'family car';
    
    const second = conversationService.getOrInitialize(sessionId);
    
    expect(second).toBe(first);
    expect(second.requirements).toBe('family car');
  });

  it('should return undefined for a non-existent conversation', () => {
    const conversation = conversationService.get(sessionId);
    expect(conversation).toBeUndefined();
  });

  it('should delete a conversation', () => {
    conversationService.getOrInitialize(sessionId);
    expect(conversationService.get(sessionId)).toBeDefined();
    
    conversationService.delete(sessionId);
    expect(conversationService.get(sessionId)).toBeUndefined();
  });



  it('should return the correct count', () => {
    const initialCount = conversationService.count();
    conversationService.getOrInitialize('count-test');
    expect(conversationService.count()).toBe(initialCount + 1);
    conversationService.delete('count-test');
  });

  describe('stale conversation cleanup', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('removes conversations not updated for more than one hour on the cleanup interval', () => {
      const service = new ConversationService();
      const stale = service.getOrInitialize('stale');
      service.getOrInitialize('fresh');

      // Age the idle conversation beyond the 1-hour threshold
      stale.updatedAt = new Date(Date.now() - 2 * 3600000);

      vi.advanceTimersByTime(3600000);

      expect(service.get('stale')).toBeUndefined();
      expect(service.get('fresh')).toBeDefined();
    });

    it('keeps a conversation created long ago but updated recently', () => {
      const service = new ConversationService();
      const active = service.getOrInitialize('active');
      const now = new Date();
      active.createdAt = new Date(now.getTime() - 3 * 3600000);
      active.updatedAt = new Date(now.getTime() - 30 * 60_000);

      // 50 minutes after the last update: createdAt is 3h old, but the idle time is under the TTL
      expect(service.cleanupExpired(new Date(now.getTime() + 20 * 60_000))).toBe(0);
      expect(service.get('active')).toBeDefined();
    });

    it('reports how many conversations cleanupExpired removed', () => {
      const service = new ConversationService();
      const a = service.getOrInitialize('a');
      const b = service.getOrInitialize('b');
      a.updatedAt = new Date(Date.now() - 2 * 3600000);
      b.updatedAt = new Date(Date.now() - 2 * 3600000);

      expect(service.cleanupExpired()).toBe(2);
      expect(service.count()).toBe(0);
    });

    it('stops removing conversations after stopCleanup', () => {
      const service = new ConversationService();
      const stale = service.getOrInitialize('stale');
      service.stopCleanup();

      stale.updatedAt = new Date(Date.now() - 2 * 3600000);
      vi.advanceTimersByTime(2 * 3600000);

      expect(service.get('stale')).toBeDefined();
    });
  });
});
