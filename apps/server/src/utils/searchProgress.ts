import type {
  SearchProgress,
  SearchProgressDetails,
  SearchProgressStage,
} from '@cargpt/shared';

type ProgressMode = 'search' | 'refine';

interface ProgressPatch {
  stage?: SearchProgressStage;
  attempt?: number;
  maxAttempts?: number;
  details?: Partial<SearchProgressDetails>;
}

const MAX_TRACKED_SESSIONS = 200;
const progressBySession = new Map<string, SearchProgress>();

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

export function getSearchProgress(sessionId: string): SearchProgress {
  return progressBySession.get(sessionId) ?? createIdleProgress();
}

export function clearSearchProgress(sessionId: string): void {
  progressBySession.delete(sessionId);
}
