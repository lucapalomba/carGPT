import { useState, useCallback, useRef, useEffect } from 'react';
import { toast } from 'react-hot-toast';
import { carSearchService } from '../services/CarSearchService';
import { getSessionId } from '../utils/sessionId';
import { conversationRepository } from '../repositories/ConversationRepository';
import type { Car, SearchIntent, SearchProgress, SearchResponse } from '@cargpt/shared';

// Legacy export for backward compatibility
export type { Car, SearchResponse };

export const FINAL_STEP_PAUSE_MS = 2000;

function isFinalStepPauseEnabled(): boolean {
  return import.meta.env.MODE !== 'test';
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const useCarSearch = () => {
  const [currentCars, setCurrentCars] = useState<Car[]>([]);
  const [analysisHistory, setAnalysisHistory] = useState<string[]>([]);
  const [searchIntent, setSearchIntent] = useState<SearchIntent | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [refineQuery, setRefineQuery] = useState('');
  const [progress, setProgress] = useState<SearchProgress | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [view, setView] = useState<'form' | 'results'>('form');

  // Track pending requests to prevent memory leaks
  const pendingRequestsRef = useRef<Set<string>>(new Set());
  const pausePollingRef = useRef(false);
  const requestStartedAtRef = useRef(0);
  const pollingErrorLoggedRef = useRef(false);

  const finishRequest = useCallback((requestId: string) => {
    pendingRequestsRef.current.delete(requestId);
    if (pendingRequestsRef.current.size === 0) {
      setIsSearching(false);
    }
  }, []);

  const handleSearch = useCallback(async (requirements: string) => {
    const requestId = `search-${Date.now()}`;
    const sessionId = getSessionId(); // Reuse the persistent browser session id
    pendingRequestsRef.current.add(requestId);

    setSearchQuery(requirements);
    requestStartedAtRef.current = Date.now();
    pollingErrorLoggedRef.current = false;
    setProgress(null);
    setIsSearching(true);
    try {
      // Validate requirements before sending
      if (!carSearchService.validateSearchRequirements(requirements)) {
        throw new Error('Please provide valid search requirements (10-1000 characters)');
      }

      const data = await carSearchService.findCars(requirements, sessionId);

      // Check if request is still valid (not cancelled)
      if (pendingRequestsRef.current.has(requestId)) {
        if (data) {
          // Keep the final loading step visible for a moment so the user can read it.
          if (isFinalStepPauseEnabled()) {
            setProgress((previous) => ({
              active: true,
              mode: 'search',
              stage: 'judge',
              startedAt: previous?.startedAt ?? Date.now(),
              updatedAt: Date.now(),
              attempt: previous?.attempt ?? 1,
              maxAttempts: previous?.maxAttempts ?? 1,
              details: { ...(previous?.details ?? {}), carCount: data.cars.length },
            }));
            pausePollingRef.current = true;
            await delay(FINAL_STEP_PAUSE_MS);
            pausePollingRef.current = false;
          }

          if (pendingRequestsRef.current.has(requestId)) {
            setCurrentCars(data.cars);
            setAnalysisHistory([data.analysis]);
            setSearchIntent(data.searchIntent ?? null);
            setView('results');

            // Update conversation data
            const newHistory = [data.analysis];
            carSearchService.updateConversationData(
              sessionId,
              data.cars,
              newHistory,
              new Set()
            );
          }
        }
      }
    } catch (error) {
      if (pendingRequestsRef.current.has(requestId)) {
        console.error('Search error:', error);
        throw error; // Re-throw for component to handle
      }
    } finally {
      finishRequest(requestId);
    }
  }, [finishRequest]);

  const refineSearch = useCallback(async (feedback: string, pinnedCars: Car[] = []) => {
    const requestId = `refine-${Date.now()}`;
    const sessionId = getSessionId(); // Reuse the persistent browser session id
    pendingRequestsRef.current.add(requestId);

    setRefineQuery(feedback);
    requestStartedAtRef.current = Date.now();
    pollingErrorLoggedRef.current = false;
    setProgress(null);
    setIsSearching(true);
    try {
      // Validate feedback before sending
      if (!carSearchService.validateFeedback(feedback)) {
        throw new Error('Please provide valid feedback (3-500 characters)');
      }

      const data = await carSearchService.refineSearch(feedback, pinnedCars, sessionId);

      // Check if request is still valid (not cancelled)
      if (pendingRequestsRef.current.has(requestId)) {
        if (data) {
          // Keep the final loading step visible for a moment so the user can read it.
          if (isFinalStepPauseEnabled()) {
            setProgress((previous) => ({
              active: true,
              mode: 'refine',
              stage: 'judge',
              startedAt: previous?.startedAt ?? Date.now(),
              updatedAt: Date.now(),
              attempt: previous?.attempt ?? 1,
              maxAttempts: previous?.maxAttempts ?? 1,
              details: { ...(previous?.details ?? {}), carCount: data.cars.length },
            }));
            pausePollingRef.current = true;
            await delay(FINAL_STEP_PAUSE_MS);
            pausePollingRef.current = false;
          }

          if (pendingRequestsRef.current.has(requestId)) {
            setCurrentCars(data.cars);
            setAnalysisHistory(prev => [...prev, data.analysis]);
            if (data.searchIntent) {
              setSearchIntent(data.searchIntent);
            }

            // Update conversation data
            const newHistory = [...analysisHistory, data.analysis];
            carSearchService.updateConversationData(
              sessionId,
              data.cars,
              newHistory,
              new Set()
            );
          }
        }
      }
    } catch (error) {
      if (pendingRequestsRef.current.has(requestId)) {
        console.error('Refine error:', error);
        throw error; // Re-throw for component to handle
      }
    } finally {
      finishRequest(requestId);
    }
  }, [analysisHistory, finishRequest]);

  const resetSearch = useCallback(async () => {
    // Cancel all pending requests
    pendingRequestsRef.current.clear();

    try {
      await carSearchService.resetConversation(getSessionId());

      // Reset all states
      setView('form');
      setCurrentCars([]);
      setAnalysisHistory([]);
      setSearchIntent(null);
      setSearchQuery('');
      setRefineQuery('');
      setIsSearching(false);

      toast.success('Search reset successfully');
    } catch (error) {
      console.error('Reset error:', error);
      toast.error('Failed to reset search');
    }
  }, []);

  const cancelSearch = useCallback(() => {
    // Discard the in-flight response but keep the current view: cancelling an
    // initial search stays on the form, cancelling a refinement restores results.
    pendingRequestsRef.current.clear();
    setIsSearching(false);
  }, []);

  // Poll the backend progress endpoint while a search or refinement is running.
  useEffect(() => {
    if (!isSearching) return;

    let cancelled = false;
    const poll = async () => {
      if (pausePollingRef.current) return;
      try {
        const next = await carSearchService.getSearchProgress();
        // Ignore stale snapshots left over from the previous request while this
        // request is still queued/waiting for the controller to start tracking it.
        if (
          !cancelled &&
          next &&
          (next.active || next.startedAt >= requestStartedAtRef.current)
        ) {
          setProgress(next);
        }
      } catch (error) {
        if (!pollingErrorLoggedRef.current) {
          pollingErrorLoggedRef.current = true;
          console.error('Progress polling error:', error);
        }
      }
    };

    void poll();
    const timer = setInterval(() => {
      void poll();
    }, 700);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isSearching]);

  // Rehydrate the last conversation stored for this browser session on mount (#255)
  useEffect(() => {
    let cancelled = false;

    const restoreConversation = async () => {
      try {
        const conversations = await conversationRepository.findBySessionId(getSessionId());
        const latest = conversations.find((conversation) => conversation.currentCars?.length);
        if (!cancelled && latest?.currentCars?.length) {
          setCurrentCars(latest.currentCars);
          if (latest.analysisHistory?.length) {
            setAnalysisHistory(latest.analysisHistory);
          }
          setView('results');
        }
      } catch (error) {
        console.error('Failed to restore conversation:', error);
      }
    };

    void restoreConversation();
    return () => {
      cancelled = true;
    };
  }, []);

  // Cleanup function to cancel pending requests on unmount
  useEffect(() => {
    const currentPendingRequests = pendingRequestsRef.current;
    return () => {
      currentPendingRequests.clear();
    };
  }, []);

  return {
    currentCars,
    analysisHistory,
    searchIntent,
    searchQuery,
    refineQuery,
    progress,
    isSearching,
    view,
    handleSearch,
    refineSearch,
    resetSearch,
    cancelSearch,
    setCurrentCars
  };
};
