import "reflect-metadata";
import { injectable } from 'inversify';
import { IConversationService } from '../container/interfaces.js';

/**
 * Service to manage in-memory conversations
 */

export interface ConversationHistoryItem {
  type: string;
  timestamp: Date;
  data: any; /* eslint-disable-line @typescript-eslint/no-explicit-any */
}

export interface Conversation {
  sessionId: string;
  createdAt: Date;
  updatedAt: Date;
  userLanguage?: string;
  requirements?: string;
  history: ConversationHistoryItem[];
}

@injectable()
export class ConversationService implements IConversationService {
  private conversations = new Map<string, Conversation>();
  private cleanupTimer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    /**
     * Clean up conversations that have not been updated for one hour (issue #230:
     * the sweep used createdAt, so an active conversation was dropped after an
     * hour even when it was still being used).
     */
    this.cleanupTimer = setInterval(() => this.cleanupExpired(), 3600000);
    // Never keep the process (or a test runner) alive just for the sweep.
    this.cleanupTimer.unref?.();
  }

  /**
   * Removes conversations whose last update is older than one hour.
   *
   * @param {Date} now - Reference time, injectable for tests
   * @returns {number} Number of conversations removed
   */
  cleanupExpired(now: Date = new Date()): number {
    let removed = 0;
    for (const [key, conv] of this.conversations.entries()) {
      const diff = now.getTime() - conv.updatedAt.getTime();
      if (diff > 3600000) { // 1 hour
        this.conversations.delete(key);
        removed++;
      }
    }
    return removed;
  }

  /**
   * Stops the periodic cleanup (called on shutdown and by tests).
   */
  stopCleanup(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
  }

  /**
   * Retrieves a conversation by session ID.
   * 
   * @param {string} sessionId - The session identifier
   * @returns {Conversation|undefined} The conversation object or undefined if not found
   */
  get(sessionId: string): Conversation | undefined {
    return this.conversations.get(sessionId);
  }

  /**
   * Retrieves or initializes a conversation for a session.
   * 
   * @param {string} sessionId - The session identifier
   * @returns {Conversation} The conversation object
   */
  getOrInitialize(sessionId: string): Conversation {
    let conversation = this.conversations.get(sessionId);
    if (!conversation) {
      conversation = {
        sessionId,
        createdAt: new Date(),
        updatedAt: new Date(),
        history: []
      };
      this.conversations.set(sessionId, conversation);
    }
    return conversation;
  }

  /**
   * Deletes a conversation by session ID.
   * 
   * @param {string} sessionId - The session identifier
   */
  delete(sessionId: string) {
    this.conversations.delete(sessionId);
  }

  /**
   * Returns all stored conversations.
   * 
   * @returns {Array<[string, Conversation]>} Array of [sessionId, conversation] entries
   */


  /**
   * Returns the count of active conversations.
   * 
   * @returns {number} The number of active conversations
   */
  count(): number {
    return this.conversations.size;
  }
}
