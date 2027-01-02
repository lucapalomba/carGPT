import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

vi.mock('react-hot-toast', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('../../services/CarSearchService.js', () => ({
  carSearchService: {
    findCars: vi.fn(),
    refineSearch: vi.fn(),
    resetConversation: vi.fn(),
    validateSearchRequirements: vi.fn(),
    validateFeedback: vi.fn(),
    updateConversationData: vi.fn().mockResolvedValue(undefined),
    getSearchProgress: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock('../../repositories/ConversationRepository.js', () => ({
  conversationRepository: {
    findBySessionId: vi.fn().mockResolvedValue([]),
  },
}));

import { carSearchService } from '../../services/CarSearchService.js';
import { conversationRepository } from '../../repositories/ConversationRepository.js';
import { useCarSearch } from '../useCarSearch.js';
import type { Car } from '../useCarSearch.js';

const cars: Car[] = [{ make: 'Tesla', model: '3', year: 2023 } as Car];

const searchIntent = {
  user_country: 'ITA',
  primary_focus: 'family',
  constraints: { budget: '25.000-35.000 EUR', must_have: ['hybrid'] },
};

describe('useCarSearch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    (carSearchService.updateConversationData as any).mockResolvedValue(undefined);
    (carSearchService.getSearchProgress as any).mockResolvedValue(null);
    (conversationRepository.findBySessionId as any).mockResolvedValue([]);
  });

  it('rehydrates the last stored conversation for this session on mount (issue #255)', async () => {
    (conversationRepository.findBySessionId as any).mockResolvedValue([
      {
        id: 'conv-1',
        sessionId: 'stored-session',
        currentCars: cars,
        analysisHistory: ['saved analysis'],
        messages: [],
      },
    ]);

    const { result } = renderHook(() => useCarSearch());

    await waitFor(() => expect(result.current.view).toBe('results'));
    expect(result.current.currentCars).toEqual(cars);
    expect(result.current.analysisHistory).toEqual(['saved analysis']);
  });

  it('does not restore anything when the stored conversation has no cars', async () => {
    (conversationRepository.findBySessionId as any).mockResolvedValue([
      { id: 'conv-1', sessionId: 'stored-session', currentCars: [], analysisHistory: [], messages: [] },
    ]);

    const { result } = renderHook(() => useCarSearch());

    await waitFor(() => expect(conversationRepository.findBySessionId).toHaveBeenCalled());
    expect(result.current.view).toBe('form');
  });

  it('logs and stays on the form when restoring the conversation fails', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    (conversationRepository.findBySessionId as any).mockRejectedValue(new Error('storage boom'));

    const { result } = renderHook(() => useCarSearch());

    await waitFor(() => expect(errorSpy).toHaveBeenCalled());
    expect(result.current.view).toBe('form');
    errorSpy.mockRestore();
  });

  it('sends the same persisted session id on search, refine and reset (issue #225)', async () => {
    (carSearchService.validateSearchRequirements as any).mockReturnValue(true);
    (carSearchService.validateFeedback as any).mockReturnValue(true);
    (carSearchService.findCars as any).mockResolvedValue({ cars, analysis: 'initial' });
    (carSearchService.refineSearch as any).mockResolvedValue({ cars, analysis: 'refined' });
    (carSearchService.resetConversation as any).mockResolvedValue(undefined);

    const { result } = renderHook(() => useCarSearch());

    await act(async () => {
      await result.current.handleSearch('I need a car');
    });
    await act(async () => {
      await result.current.refineSearch('cheaper', []);
    });
    await act(async () => {
      await result.current.resetSearch();
    });

    const searchSession = (carSearchService.findCars as any).mock.calls[0][1];
    const refineSession = (carSearchService.refineSearch as any).mock.calls[0][2];
    const resetSession = (carSearchService.resetConversation as any).mock.calls[0][0];
    expect(searchSession).toBeTruthy();
    expect(refineSession).toBe(searchSession);
    expect(resetSession).toBe(searchSession);
    expect(localStorage.getItem('cargpt_session_id')).toBe(searchSession);
  });

  it('starts on the form view with no cars', () => {
    const { result } = renderHook(() => useCarSearch());
    expect(result.current.view).toBe('form');
    expect(result.current.currentCars).toEqual([]);
    expect(result.current.analysisHistory).toEqual([]);
    expect(result.current.searchQuery).toBe('');
    expect(result.current.refineQuery).toBe('');
    expect(result.current.searchIntent).toBeNull();
    expect(result.current.isSearching).toBe(false);
  });

  it('handleSearch moves to results and stores cars, analysis, query and intent on success', async () => {
    (carSearchService.validateSearchRequirements as any).mockReturnValue(true);
    (carSearchService.findCars as any).mockResolvedValue({
      cars,
      analysis: 'initial analysis',
      searchIntent,
    });

    const { result } = renderHook(() => useCarSearch());

    await act(async () => {
      await result.current.handleSearch('I need a car');
    });

    expect(result.current.view).toBe('results');
    expect(result.current.currentCars).toEqual(cars);
    expect(result.current.analysisHistory).toEqual(['initial analysis']);
    expect(result.current.searchQuery).toBe('I need a car');
    expect(result.current.searchIntent).toEqual(searchIntent);
    expect(result.current.isSearching).toBe(false);
  });

  it('handleSearch stores a null intent when the response has none', async () => {
    (carSearchService.validateSearchRequirements as any).mockReturnValue(true);
    (carSearchService.findCars as any).mockResolvedValue({ cars, analysis: 'initial' });

    const { result } = renderHook(() => useCarSearch());
    await act(async () => {
      await result.current.handleSearch('I need a car');
    });

    expect(result.current.searchIntent).toBeNull();
  });

  it('handleSearch throws and stays on the form when validation fails', async () => {
    (carSearchService.validateSearchRequirements as any).mockReturnValue(false);

    const { result } = renderHook(() => useCarSearch());

    await expect(act(async () => {
      await result.current.handleSearch('ab');
    })).rejects.toThrow(/valid search requirements/);

    expect(result.current.view).toBe('form');
    expect(result.current.isSearching).toBe(false);
  });

  it('handleSearch throws when findCars fails', async () => {
    (carSearchService.validateSearchRequirements as any).mockReturnValue(true);
    (carSearchService.findCars as any).mockRejectedValue(new Error('boom'));

    const { result } = renderHook(() => useCarSearch());

    await expect(act(async () => {
      await result.current.handleSearch('I need a car');
    })).rejects.toThrow('boom');

    expect(result.current.view).toBe('form');
  });

  it('cancelSearch ignores a late response and returns to the form', async () => {
    (carSearchService.validateSearchRequirements as any).mockReturnValue(true);
    let resolveFind: ((value: unknown) => void) | undefined;
    (carSearchService.findCars as any).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFind = resolve;
        })
    );

    const { result } = renderHook(() => useCarSearch());

    let searchPromise: Promise<void> | undefined;
    act(() => {
      searchPromise = result.current.handleSearch('I need a car');
    });
    expect(result.current.isSearching).toBe(true);
    expect(result.current.searchQuery).toBe('I need a car');

    act(() => {
      result.current.cancelSearch();
    });
    expect(result.current.isSearching).toBe(false);
    expect(result.current.view).toBe('form');

    await act(async () => {
      resolveFind?.({ cars, analysis: 'late' });
      await searchPromise;
    });

    expect(result.current.view).toBe('form');
    expect(result.current.currentCars).toEqual([]);
  });

  it('polls backend progress while a search is running', async () => {
    (carSearchService.validateSearchRequirements as any).mockReturnValue(true);
    let resolveFind: ((value: unknown) => void) | undefined;
    (carSearchService.findCars as any).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFind = resolve;
        })
    );
    const progressSnapshot = {
      active: true,
      mode: 'search',
      stage: 'elaboration',
      startedAt: 1,
      updatedAt: 2,
      attempt: 1,
      maxAttempts: 2,
      details: { country: 'ITA', candidates: 3 },
    };
    (carSearchService.getSearchProgress as any).mockResolvedValue(progressSnapshot);

    const { result, unmount } = renderHook(() => useCarSearch());
    let searchPromise: Promise<void> | undefined;
    act(() => {
      searchPromise = result.current.handleSearch('I need a car');
    });

    await waitFor(() => expect(carSearchService.getSearchProgress).toHaveBeenCalled());
    await waitFor(() => expect(result.current.progress).toEqual(progressSnapshot));

    act(() => {
      result.current.cancelSearch();
    });
    await act(async () => {
      resolveFind?.({ cars, analysis: 'done' });
      await searchPromise;
    });
    unmount();
  });

  it('ignores stale done progress snapshots from a previous request', async () => {
    (carSearchService.validateSearchRequirements as any).mockReturnValue(true);
    let resolveFind: ((value: unknown) => void) | undefined;
    (carSearchService.findCars as any).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFind = resolve;
        })
    );
    const staleDone = {
      active: false,
      mode: 'refine',
      stage: 'done',
      startedAt: 1,
      updatedAt: 2,
      attempt: 1,
      maxAttempts: 1,
      details: { carCount: 3 },
    };
    (carSearchService.getSearchProgress as any).mockResolvedValue(staleDone);

    const { result, unmount } = renderHook(() => useCarSearch());
    let searchPromise: Promise<void> | undefined;
    act(() => {
      searchPromise = result.current.handleSearch('I need a car');
    });

    await waitFor(() => expect(carSearchService.getSearchProgress).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.progress).toBeNull();

    const freshProgress = {
      ...staleDone,
      active: true,
      mode: 'search',
      stage: 'intent',
      startedAt: Date.now() + 1000,
      updatedAt: Date.now() + 1000,
    };
    (carSearchService.getSearchProgress as any).mockResolvedValue(freshProgress);
    await waitFor(() => expect(result.current.progress).toEqual(freshProgress), {
      timeout: 10000,
    });

    act(() => {
      result.current.cancelSearch();
    });
    await act(async () => {
      resolveFind?.({ cars, analysis: 'done' });
      await searchPromise;
    });
    unmount();
  });

  it('logs progress polling failures without breaking the search', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    (carSearchService.validateSearchRequirements as any).mockReturnValue(true);
    let resolveFind: ((value: unknown) => void) | undefined;
    (carSearchService.findCars as any).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFind = resolve;
        })
    );
    (carSearchService.getSearchProgress as any).mockRejectedValue(new Error('poll boom'));

    const { result, unmount } = renderHook(() => useCarSearch());
    let searchPromise: Promise<void> | undefined;
    act(() => {
      searchPromise = result.current.handleSearch('I need a car');
    });

    await waitFor(() => expect(errorSpy).toHaveBeenCalled());
    act(() => {
      result.current.cancelSearch();
    });
    await act(async () => {
      resolveFind?.({ cars, analysis: 'done' });
      await searchPromise;
    });
    unmount();
    errorSpy.mockRestore();
  });

  it('keeps the final loading step visible for 2 seconds before showing results', async () => {
    vi.useFakeTimers();
    vi.stubEnv('MODE', 'development');
    (carSearchService.validateSearchRequirements as any).mockReturnValue(true);
    (carSearchService.findCars as any).mockResolvedValue({ cars, analysis: 'done' });
    (carSearchService.getSearchProgress as any).mockResolvedValue(null);

    const { result, unmount } = renderHook(() => useCarSearch());
    let searchPromise: Promise<void> | undefined;
    act(() => {
      searchPromise = result.current.handleSearch('I need a car');
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(result.current.isSearching).toBe(true);
    expect(result.current.view).toBe('form');
    expect(result.current.progress).toMatchObject({
      active: true,
      mode: 'search',
      stage: 'judge',
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    await act(async () => {
      await searchPromise;
    });

    expect(result.current.isSearching).toBe(false);
    expect(result.current.view).toBe('results');
    vi.unstubAllEnvs();
    vi.useRealTimers();
    unmount();
  });

  it('can cancel while the final loading step pause is running', async () => {
    vi.useFakeTimers();
    vi.stubEnv('MODE', 'development');
    (carSearchService.validateSearchRequirements as any).mockReturnValue(true);
    (carSearchService.findCars as any).mockResolvedValue({ cars, analysis: 'done' });
    (carSearchService.getSearchProgress as any).mockResolvedValue(null);

    const { result, unmount } = renderHook(() => useCarSearch());
    let searchPromise: Promise<void> | undefined;
    act(() => {
      searchPromise = result.current.handleSearch('I need a car');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(result.current.progress?.stage).toBe('judge');

    act(() => {
      result.current.cancelSearch();
    });
    expect(result.current.isSearching).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
      await searchPromise;
    });
    expect(result.current.view).toBe('form');
    expect(result.current.currentCars).toEqual([]);
    vi.unstubAllEnvs();
    vi.useRealTimers();
    unmount();
  });

  it('refineSearch appends analysis, replaces cars and keeps the previous intent', async () => {
    (carSearchService.validateSearchRequirements as any).mockReturnValue(true);
    (carSearchService.validateFeedback as any).mockReturnValue(true);
    (carSearchService.findCars as any).mockResolvedValue({
      cars,
      analysis: 'initial',
      searchIntent,
    });
    const refinedCars: Car[] = [{ make: 'BMW', model: 'i4', year: 2024 } as Car];
    (carSearchService.refineSearch as any).mockResolvedValue({
      cars: refinedCars,
      analysis: 'refined',
    });

    const { result } = renderHook(() => useCarSearch());

    await act(async () => {
      await result.current.handleSearch('I need a car');
    });
    await act(async () => {
      await result.current.refineSearch('cheaper', []);
    });

    expect(result.current.currentCars).toEqual(refinedCars);
    expect(result.current.analysisHistory).toEqual(['initial', 'refined']);
    expect(result.current.searchIntent).toEqual(searchIntent);
    expect(result.current.refineQuery).toBe('cheaper');
  });

  it('cancelSearch during a refinement keeps the results view and ignores the late response', async () => {
    (carSearchService.validateSearchRequirements as any).mockReturnValue(true);
    (carSearchService.validateFeedback as any).mockReturnValue(true);
    (carSearchService.findCars as any).mockResolvedValue({
      cars,
      analysis: 'initial',
    });
    let resolveRefine: ((value: unknown) => void) | undefined;
    (carSearchService.refineSearch as any).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRefine = resolve;
        })
    );

    const { result } = renderHook(() => useCarSearch());

    await act(async () => {
      await result.current.handleSearch('I need a car');
    });

    let refinePromise: Promise<void> | undefined;
    act(() => {
      refinePromise = result.current.refineSearch('cheaper', []);
    });
    expect(result.current.isSearching).toBe(true);
    expect(result.current.refineQuery).toBe('cheaper');
    expect(result.current.view).toBe('results');

    act(() => {
      result.current.cancelSearch();
    });
    expect(result.current.isSearching).toBe(false);
    expect(result.current.view).toBe('results');

    await act(async () => {
      resolveRefine?.({ cars: [], analysis: 'late refined' });
      await refinePromise;
    });

    expect(result.current.view).toBe('results');
    expect(result.current.currentCars).toEqual(cars);
    expect(result.current.analysisHistory).toEqual(['initial']);
  });

  it('refineSearch updates the intent when the response provides a new one', async () => {
    (carSearchService.validateSearchRequirements as any).mockReturnValue(true);
    (carSearchService.validateFeedback as any).mockReturnValue(true);
    (carSearchService.findCars as any).mockResolvedValue({
      cars,
      analysis: 'initial',
    });
    const updatedIntent = {
      ...searchIntent,
      constraints: { budget: '28.000 EUR', must_have: ['automatic'] },
    };
    (carSearchService.refineSearch as any).mockResolvedValue({
      cars,
      analysis: 'refined',
      searchIntent: updatedIntent,
    });

    const { result } = renderHook(() => useCarSearch());

    await act(async () => {
      await result.current.handleSearch('I need a car');
    });
    await act(async () => {
      await result.current.refineSearch('cheaper', []);
    });

    expect(result.current.searchIntent).toEqual(updatedIntent);
  });

  it('refineSearch throws when feedback validation fails', async () => {
    (carSearchService.validateFeedback as any).mockReturnValue(false);

    const { result } = renderHook(() => useCarSearch());

    await expect(act(async () => {
      await result.current.refineSearch('ab');
    })).rejects.toThrow(/valid feedback/);
  });

  it('resetSearch returns to the form immediately and clears state', async () => {
    (carSearchService.resetConversation as any).mockResolvedValue(undefined);
    (carSearchService.validateSearchRequirements as any).mockReturnValue(true);
    (carSearchService.findCars as any).mockResolvedValue({ cars, analysis: 'a', searchIntent });

    const { result } = renderHook(() => useCarSearch());
    await act(async () => {
      await result.current.handleSearch('I need a car');
    });

    await act(async () => {
      await result.current.resetSearch();
    });

    await waitFor(() => expect(result.current.view).toBe('form'));
    expect(result.current.currentCars).toEqual([]);
    expect(result.current.analysisHistory).toEqual([]);
    expect(result.current.searchQuery).toBe('');
    expect(result.current.refineQuery).toBe('');
    expect(result.current.searchIntent).toBeNull();
    expect(carSearchService.resetConversation).toHaveBeenCalled();
  });

  it('resetSearch shows an error toast when resetConversation fails', async () => {
    const { toast } = await import('react-hot-toast');
    (carSearchService.resetConversation as any).mockRejectedValue(new Error('boom'));

    const { result } = renderHook(() => useCarSearch());

    await act(async () => {
      await result.current.resetSearch();
    });

    expect(toast.error).toHaveBeenCalledWith('Failed to reset search');
  });
});
