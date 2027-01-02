import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup, act } from '@testing-library/react';
import type { SearchProgress } from '@cargpt/shared';
import { Provider } from '../ui/provider.js';
import LoadingView from '../LoadingView.js';

const baseProgress: SearchProgress = {
  active: true,
  mode: 'search',
  stage: 'intent',
  startedAt: 1,
  updatedAt: 2,
  attempt: 1,
  maxAttempts: 1,
  details: {},
};

const renderLoading = (
  requirements = 'Auto familiare per 4 persone',
  variant: 'search' | 'refine' = 'search',
  progress: SearchProgress | null = null
) =>
  render(
    <Provider>
      <LoadingView requirements={requirements} variant={variant} progress={progress} />
    </Provider>
  );

describe('LoadingView', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('renders all dynamic search stages and the connecting state before progress arrives', () => {
    renderLoading();

    expect(screen.getByRole('heading', { name: 'Search in progress...' })).toBeInTheDocument();
    expect(screen.getByText('Your request')).toBeInTheDocument();
    expect(screen.getByText(/Auto familiare per 4 persone/)).toBeInTheDocument();
    expect(screen.getByText('Step 1 of 6 · connecting...')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Search progress' })).toHaveAttribute(
      'aria-valuenow',
      '17'
    );
    expect(screen.getByText('1. Analysing your request and constraints')).toBeInTheDocument();
    expect(screen.getByText('2. Finding matching new and used models')).toBeInTheDocument();
    expect(screen.getByText('3. Elaborating specs, prices and market data')).toBeInTheDocument();
    expect(
      screen.getByText('4. Translating results and building marketplace links')
    ).toBeInTheDocument();
    expect(screen.getByText('5. Finding car images')).toBeInTheDocument();
    expect(screen.getByText('6. Evaluating the recommendations')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Search progress steps' })).toBeInTheDocument();
  });

  it('falls back to a dash when the request is empty', () => {
    renderLoading('');
    expect(screen.getByText(/—/)).toBeInTheDocument();
  });

  it('shows live progress details, stage and evaluation pass from the backend snapshot', () => {
    renderLoading('family car', 'search', {
      active: true,
      mode: 'search',
      stage: 'elaboration',
      startedAt: 1,
      updatedAt: 2,
      attempt: 2,
      maxAttempts: 2,
      details: {
        country: 'ITA',
        budget: '25000 - 35000 EUR',
        candidates: 3,
        carCount: 4,
      },
    });

    expect(screen.getByText('Step 3 of 6')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Search progress' })).toHaveAttribute(
      'aria-valuenow',
      '50'
    );
    expect(screen.getByText('Market: ITA')).toBeInTheDocument();
    expect(screen.getByText('Budget: 25000 - 35000 EUR')).toBeInTheDocument();
    expect(screen.getByText('3 candidate models')).toBeInTheDocument();
    expect(screen.getByText('4 cars')).toBeInTheDocument();
    expect(screen.getByText('Evaluation pass 2/2')).toBeInTheDocument();
  });

  it('renders the refinement copy and steps for updates', () => {
    renderLoading('something cheaper', 'refine', {
      ...baseProgress,
      mode: 'refine',
      stage: 'judge',
    });

    expect(screen.getByRole('heading', { name: 'Updating results...' })).toBeInTheDocument();
    expect(screen.getByText('Your feedback')).toBeInTheDocument();
    expect(screen.getByText(/something cheaper/)).toBeInTheDocument();
    expect(screen.getByText('Step 6 of 6')).toBeInTheDocument();
    expect(
      screen.getByText('1. Reading your feedback and updating constraints')
    ).toBeInTheDocument();
    expect(
      screen.getByText('6. Evaluating the updated recommendations')
    ).toBeInTheDocument();
    expect(screen.queryByText(/Evaluation pass/)).toBeNull();
  });

  it('shows the completed state when the backend reports done', () => {
    renderLoading('family car', 'search', {
      ...baseProgress,
      active: false,
      stage: 'done',
      details: { carCount: 3 },
    });

    expect(screen.getByText('Done')).toBeInTheDocument();
    expect(screen.queryByText(/connecting/)).toBeNull();
    expect(screen.getByRole('progressbar', { name: 'Search progress' })).toHaveAttribute(
      'aria-valuenow',
      '100'
    );
  });

  it('ticks the elapsed timer every second', () => {
    vi.useFakeTimers();
    renderLoading();
    expect(screen.getByText('0s elapsed')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1100);
    });
    expect(screen.getByText('1s elapsed')).toBeInTheDocument();
  });

  it('renders the desktop heading and subtitle on large viewports', async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => {
      const match = query.match(/min-width:\s*([\d.]+)(em|px)/);
      const px = match
        ? match[2] === 'em'
          ? parseFloat(match[1]) * 16
          : parseFloat(match[1])
        : 0;
      return {
        matches: px <= 1280,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      } as MediaQueryList;
    }) as typeof window.matchMedia;

    try {
      renderLoading('family car', 'refine');
      expect(
        await screen.findByRole('heading', { name: 'The agent is updating your results' })
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByText('We are re-evaluating models and comparison scores using your feedback.')).toBeInTheDocument()
      );
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it('renders the desktop search heading on large viewports', async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => {
      const match = query.match(/min-width:\s*([\d.]+)(em|px)/);
      const px = match
        ? match[2] === 'em'
          ? parseFloat(match[1]) * 16
          : parseFloat(match[1])
        : 0;
      return {
        matches: px <= 1280,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      } as MediaQueryList;
    }) as typeof window.matchMedia;

    try {
      renderLoading();
      expect(
        await screen.findByRole('heading', { name: 'The agent is finding the best cars for you' })
      ).toBeInTheDocument();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});
