import { describe, it, expect, beforeEach } from 'vitest';
import {
  clearSearchProgress,
  completeSearchProgress,
  createIdleProgress,
  failSearchProgress,
  getSearchProgress,
  startSearchProgress,
  updateSearchProgress,
} from '../searchProgress.js';

describe('searchProgress store', () => {
  beforeEach(() => {
    for (let i = 0; i < 5; i++) clearSearchProgress(`progress-test-${i}`);
  });

  it('returns an idle snapshot when nothing ran for the session', () => {
    const idle = getSearchProgress('unknown-session');
    expect(idle).toMatchObject({
      active: false,
      mode: null,
      stage: 'idle',
      attempt: 0,
      maxAttempts: 0,
      details: {},
    });
    expect(createIdleProgress().stage).toBe('idle');
  });

  it('tracks stages, details, attempts and completion', () => {
    startSearchProgress('progress-test-0', 'search', 2);
    expect(getSearchProgress('progress-test-0')).toMatchObject({
      active: true,
      mode: 'search',
      stage: 'intent',
      attempt: 1,
      maxAttempts: 2,
    });

    updateSearchProgress('progress-test-0', {
      stage: 'suggestion',
      attempt: 2,
      details: { country: 'ITA', budget: '25000-35000 EUR' },
    });
    updateSearchProgress('progress-test-0', {
      stage: 'elaboration',
      details: { candidates: 3 },
    });
    expect(getSearchProgress('progress-test-0')).toMatchObject({
      stage: 'elaboration',
      attempt: 2,
      details: { country: 'ITA', budget: '25000-35000 EUR', candidates: 3 },
    });

    completeSearchProgress('progress-test-0', 4);
    expect(getSearchProgress('progress-test-0')).toMatchObject({
      active: false,
      stage: 'done',
      details: { carCount: 4 },
    });
  });

  it('normalises maxAttempts to at least 1 and marks failures', () => {
    startSearchProgress('progress-test-1', 'refine', 0);
    expect(getSearchProgress('progress-test-1').maxAttempts).toBe(1);

    failSearchProgress('progress-test-1');
    expect(getSearchProgress('progress-test-1')).toMatchObject({
      active: false,
      stage: 'error',
    });
  });

  it('ignores updates/completion for missing, inactive or cleared sessions', () => {
    updateSearchProgress('missing-session', { stage: 'judge' });
    completeSearchProgress('missing-session', 1);
    failSearchProgress('missing-session');
    expect(getSearchProgress('missing-session').stage).toBe('idle');

    startSearchProgress('progress-test-2', 'search');
    completeSearchProgress('progress-test-2', 2);
    updateSearchProgress('progress-test-2', { stage: 'judge' });
    expect(getSearchProgress('progress-test-2').stage).toBe('done');

    clearSearchProgress('progress-test-2');
    expect(getSearchProgress('progress-test-2').stage).toBe('idle');
  });

  it('prunes the oldest tracked session when the store is full', () => {
    for (let i = 0; i < 200; i++) {
      startSearchProgress(`bulk-session-${i}`, 'search');
    }
    startSearchProgress('bulk-session-new', 'search');
    expect(getSearchProgress('bulk-session-0').stage).toBe('idle');
    expect(getSearchProgress('bulk-session-1').stage).toBe('intent');
    expect(getSearchProgress('bulk-session-new').stage).toBe('intent');
    for (let i = 1; i < 200; i++) clearSearchProgress(`bulk-session-${i}`);
    clearSearchProgress('bulk-session-new');
  });
});
