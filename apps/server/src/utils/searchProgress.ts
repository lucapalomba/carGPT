import type {
  SearchProgress,
  SearchProgressDetails,
  SearchProgressStage,
} from '@cargpt/shared';

/** Kind of request tracked by the progress store. */
type ProgressMode = 'search' | 'refine';

/** Partial update applied to an active progress snapshot. */
interface ProgressPatch {
  stage?: SearchProgressStage;
  attempt?: number;
  maxAttempts?: number;
  details?: Partial<SearchProgressDetails>;
}

const MAX_TRACKED_SESSIONS = 200;
const progressBySession = new Map<string, SearchProgress>();

/** Builds the idle snapshot returned when a session has never run a request. */
export function createIdleProgress(): SearchProgress {
  return {
    active: false,
    mode: null,
    stage: 'idle',
    startedAt: 0,
    updatedAt: Date.now(),
    attempt: 0,
    maxAttempts: 0,
    details: {},
  };
}

/**
 * Starts tracking a new search/refinement for the session.
 * @param sessionId - Session identifier
 * @param mode - Request kind (`search` or `refine`)
 * @param maxAttempts - Maximum pipeline attempts (including judge re-evaluations)
 */
export function startSearchProgress(
  sessionId: string,
  mode: ProgressMode,
  maxAttempts = 1
): void {
  if (!progressBySession.has(sessionId) && progressBySession.size >= MAX_TRACKED_SESSIONS) {
    const oldest = progressBySession.keys().next().value as string | undefined;
    if (oldest) progressBySession.delete(oldest);
  }
  const now = Date.now();
  progressBySession.set(sessionId, {
    active: true,
    mode,
    stage: 'intent',
    startedAt: now,
    updatedAt: now,
    attempt: 1,
    maxAttempts: Math.max(1, maxAttempts),
    details: {},
  });
}

/**
 * Applies a stage/details patch to an active snapshot; no-op when idle/missing.
 * @param sessionId - Session identifier
 * @param patch - Stage, attempt or details update
 */
export function updateSearchProgress(sessionId: string, patch: ProgressPatch): void {
  const current = progressBySession.get(sessionId);
  if (!current || !current.active) return;

  progressBySession.set(sessionId, {
    ...current,
    ...patch,
    details: { ...current.details, ...patch.details },
    updatedAt: Date.now(),
  });
}

/**
 * Marks the tracked request as successfully completed with the resulting car count.
 * @param sessionId - Session identifier
 * @param carCount - Number of cars returned by the pipeline
 */
export function completeSearchProgress(sessionId: string, carCount: number): void {
  const current = progressBySession.get(sessionId);
  if (!current) return;

  progressBySession.set(sessionId, {
    ...current,
    active: false,
    stage: 'done',
    updatedAt: Date.now(),
    details: { ...current.details, carCount },
  });
}

/**
 * Marks the tracked request as failed.
 * @param sessionId - Session identifier
 */
export function failSearchProgress(sessionId: string): void {
  const current = progressBySession.get(sessionId);
  if (!current) return;

  progressBySession.set(sessionId, {
    ...current,
    active: false,
    stage: 'error',
    updatedAt: Date.now(),
  });
}

/**
 * Returns the latest progress snapshot for the session (idle when none exists).
 * @param sessionId - Session identifier
 */
export function getSearchProgress(sessionId: string): SearchProgress {
  return progressBySession.get(sessionId) ?? createIdleProgress();
}

/**
 * Removes the session's progress snapshot (called on conversation reset).
 * @param sessionId - Session identifier
 */
export function clearSearchProgress(sessionId: string): void {
  progressBySession.delete(sessionId);
}
