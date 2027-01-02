import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('react-hot-toast', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
  Toaster: () => null,
}));

vi.mock('../services/CarSearchService.js', () => ({
  carSearchService: {
    findCars: vi.fn(),
    refineSearch: vi.fn(),
    resetConversation: vi.fn().mockResolvedValue(undefined),
    validateSearchRequirements: vi.fn().mockReturnValue(true),
    validateFeedback: vi.fn().mockReturnValue(true),
    updateConversationData: vi.fn().mockResolvedValue(undefined),
    getSearchProgress: vi.fn().mockResolvedValue(null),
  },
}));

import { carSearchService } from '../services/CarSearchService.js';
import { Provider } from '../components/ui/provider.js';
import App from '../App.js';
import type { Car } from '../hooks/useCarSearch.js';

const sampleCars: Car[] = [
  {
    make: 'Tesla',
    model: 'Model 3',
    precise_model: 'Long Range',
    year: 2023,
    type: 'Sedan',
    price: '$42,000',
    strengths: ['Fast', 'Efficient'],
    weaknesses: ['Pricey'],
    reason: 'Great EV for the money',
    pinned: false,
    percentage: 85,
    vehicle_properties: {
      range: { value: '358 mi', translatedLabel: 'Range' },
    },
    images: [{ url: 'https://example.com/tesla.jpg' }],
    search_links: [
      { provider: 'autoscout24', label: 'Vedi su AutoScout24', url: 'https://example.com/as24' },
    ],
  } as unknown as Car,
  {
    make: 'BMW',
    model: 'i4',
    precise_model: 'eDrive40',
    year: 2024,
    type: 'Sedan',
    price: '$55,000',
    strengths: ['Refined'],
    weaknesses: ['Heavy'],
    reason: 'Premium EV sport sedan',
    pinned: false,
    percentage: 60,
    vehicle_properties: {},
    images: [],
  } as unknown as Car,
];

const renderApp = () =>
  render(
    <Provider>
      <App />
    </Provider>
  );

describe('App', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    (carSearchService.resetConversation as any).mockResolvedValue(undefined);
    (carSearchService.updateConversationData as any).mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders the redesigned search form on first load', () => {
    renderApp();
    expect(screen.getByRole('heading', { name: /Describe the car you're looking for/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Find my perfect cars/i })).toBeInTheDocument();
    expect(screen.getByText('New & Used', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('Reliable family car')).toBeInTheDocument();
  });

  it('shows the desktop market badge on large viewports', async () => {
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
      renderApp();
      expect(await screen.findByText('Italian market · EUR')).toBeInTheDocument();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it('submits the form, calls findCars and shows the results view', async () => {
    const user = userEvent.setup();
    (carSearchService.findCars as any).mockResolvedValue({
      cars: sampleCars,
      analysis: 'Initial analysis of your needs',
      searchIntent: {
        user_country: 'ITA',
        primary_focus: 'family',
        constraints: {
          budget: '25.000-35.000 EUR',
          must_have: ['hybrid'],
          preferred: ['spacious'],
        },
      },
    });

    renderApp();

    const textarea = screen.getByRole('textbox', { name: /Describe your requirements/i });
    await user.type(textarea, 'I need a family electric car with good range');
    await user.click(screen.getByRole('button', { name: /Find my perfect cars/i }));

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Recommended models|Quick comparison/i })).toBeInTheDocument()
    );

    expect(carSearchService.findCars).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { name: /Initial analysis/i })).toBeInTheDocument();
    expect(screen.getByText('Initial analysis of your needs')).toBeInTheDocument();
    const carNames = screen.getAllByTestId('car-name');
    expect(carNames.map((node) => node.textContent)).toEqual(['Tesla Model 3', 'BMW i4']);
  });

  it('shows the loading state while searching and cancels back to the form', async () => {
    const user = userEvent.setup();
    let resolveFind: ((value: unknown) => void) | undefined;
    (carSearchService.findCars as any).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFind = resolve;
        })
    );

    renderApp();
    await user.type(
      screen.getByRole('textbox', { name: /Describe your requirements/i }),
      'I need a family electric car with good range'
    );
    await user.click(screen.getByRole('button', { name: /Find my perfect cars/i }));

    expect(screen.getByRole('heading', { name: /Search in progress|The agent is finding/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Cancel/i }));

    expect(screen.getByRole('heading', { name: /Describe the car you're looking for/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Describe your requirements/i })).toHaveValue(
      'I need a family electric car with good range'
    );

    await act(async () => {
      resolveFind?.({ cars: sampleCars, analysis: 'Late response' });
    });

    expect(screen.getByRole('heading', { name: /Describe the car you're looking for/i })).toBeInTheDocument();
  });

  it('pins a car and refines the results keeping the pinned car', async () => {
    const user = userEvent.setup();
    (carSearchService.findCars as any).mockResolvedValue({
      cars: sampleCars,
      analysis: 'Initial analysis',
    });
    const refinedCars: Car[] = [
      { ...sampleCars[0], pinned: true, reason: 'Still a good fit' } as unknown as Car,
      {
        make: 'Audi',
        model: 'e-tron',
        precise_model: 'GT',
        year: 2024,
        type: 'SUV',
        price: '$70,000',
        strengths: ['Luxurious'],
        weaknesses: ['Cost'],
        reason: 'Luxury EV',
        pinned: false,
        percentage: 55,
        vehicle_properties: {},
        images: [],
      } as unknown as Car,
    ];
    (carSearchService.refineSearch as any).mockResolvedValue({
      cars: refinedCars,
      analysis: 'Refined analysis',
      searchIntent: {
        user_country: 'ITA',
        primary_focus: 'family',
        constraints: { budget: '28.000 EUR', must_have: ['automatic'] },
      },
    });

    renderApp();

    await user.type(
      screen.getByRole('textbox', { name: /Describe your requirements/i }),
      'I need a family electric car with good range'
    );
    await user.click(screen.getByRole('button', { name: /Find my perfect cars/i }));
    await waitFor(() => expect(screen.getAllByTestId('car-name')).toHaveLength(2));

    const pinButton = screen.getByRole('button', { name: 'Pin car: Tesla Model 3' });
    await user.click(pinButton);
    expect(
      screen.getByRole('button', { name: 'Unpin car: Tesla Model 3' })
    ).toHaveAttribute('aria-pressed', 'true');

    await user.type(
      screen.getByLabelText('Enter feedback to refine search results'),
      'something cheaper'
    );
    await user.click(screen.getByRole('button', { name: /Update results/i }));

    await waitFor(() => expect(screen.getByText(/Refinement #1/i)).toBeInTheDocument());
    expect(carSearchService.refineSearch).toHaveBeenCalledWith(
      'something cheaper',
      expect.arrayContaining([expect.objectContaining({ make: 'Tesla' })]),
      expect.any(String)
    );
    // The refinement summary exposes the active constraints returned by the API.
    expect(screen.getByText('Active constraints:')).toBeInTheDocument();
    expect(screen.getByText('Budget 28.000 EUR')).toBeInTheDocument();
    expect(screen.getByText('Automatic')).toBeInTheDocument();

    // Remove one constraint chip and expand the history.
    await user.click(screen.getByRole('button', { name: 'Remove constraint Budget 28.000 EUR' }));
    expect(screen.queryByText('Budget 28.000 EUR')).toBeNull();
    await user.click(screen.getByRole('button', { name: /Show history/i }));
    expect(screen.getAllByText('Initial analysis')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: /Hide history/i }));
    expect(screen.queryByText('Initial analysis')).toBeNull();
  });

  it('shows the loading view while refining and restores results when cancelled', async () => {
    const user = userEvent.setup();
    (carSearchService.findCars as any).mockResolvedValue({
      cars: sampleCars,
      analysis: 'Initial analysis',
    });
    let resolveRefine: ((value: unknown) => void) | undefined;
    (carSearchService.refineSearch as any).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRefine = resolve;
        })
    );

    renderApp();

    await user.type(
      screen.getByRole('textbox', { name: /Describe your requirements/i }),
      'I need a family electric car with good range'
    );
    await user.click(screen.getByRole('button', { name: /Find my perfect cars/i }));
    await waitFor(() => expect(screen.getAllByTestId('car-name')).toHaveLength(2));

    await user.type(
      screen.getByLabelText('Enter feedback to refine search results'),
      'something cheaper'
    );
    await user.click(screen.getByRole('button', { name: /Update results/i }));

    expect(
      screen.getByRole('heading', { name: /Updating results|The agent is updating your results/i })
    ).toBeInTheDocument();
    expect(screen.getByText('Your feedback')).toBeInTheDocument();
    expect(screen.getByText(/something cheaper/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Cancel/i }));

    expect(screen.getAllByTestId('car-name')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: /Initial analysis/i })).toBeInTheDocument();

    await act(async () => {
      resolveRefine?.({ cars: [], analysis: 'Late refined analysis' });
    });

    expect(screen.getAllByTestId('car-name')).toHaveLength(2);
    expect(screen.queryByText('Late refined analysis')).toBeNull();
  });

  it('opens the new-search dialog with pinned cars and resets after confirming', async () => {
    const user = userEvent.setup();
    (carSearchService.findCars as any).mockResolvedValue({
      cars: sampleCars,
      analysis: 'Initial analysis',
    });
    const { toast } = await import('react-hot-toast');

    renderApp();

    await user.type(
      screen.getByRole('textbox', { name: /Describe your requirements/i }),
      'I need a family electric car with good range'
    );
    await user.click(screen.getByRole('button', { name: /Find my perfect cars/i }));
    await waitFor(() => expect(screen.getAllByTestId('car-name')).toHaveLength(2));

    await user.click(screen.getByRole('button', { name: 'Pin car: Tesla Model 3' }));
    await user.click(screen.getByRole('button', { name: /New search/i }));

    expect(await screen.findByText('Start a new search?')).toBeInTheDocument();
    expect(screen.getByText(/pinned cars \(Tesla Model 3\)/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Yes, start over' }));

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Describe the car you're looking for/i })).toBeInTheDocument()
    );
    expect(carSearchService.resetConversation).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Search reset successfully');
  });

  it('keeps the current results when the new-search dialog is cancelled', async () => {
    const user = userEvent.setup();
    (carSearchService.findCars as any).mockResolvedValue({
      cars: sampleCars,
      analysis: 'Initial analysis',
    });

    renderApp();

    await user.type(
      screen.getByRole('textbox', { name: /Describe your requirements/i }),
      'I need a family electric car with good range'
    );
    await user.click(screen.getByRole('button', { name: /Find my perfect cars/i }));
    await waitFor(() => expect(screen.getAllByTestId('car-name')).toHaveLength(2));

    await user.click(screen.getByRole('button', { name: /New search/i }));
    expect(await screen.findByText('Start a new search?')).toBeInTheDocument();
    expect(screen.getByText(/You will lose the current results and your refinements/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getAllByTestId('car-name')).toHaveLength(2);
    expect(carSearchService.resetConversation).not.toHaveBeenCalled();
  });

  it('shows a toast when refining with empty feedback', async () => {
    const { toast } = await import('react-hot-toast');
    const user = userEvent.setup();
    (carSearchService.findCars as any).mockResolvedValue({
      cars: sampleCars,
      analysis: 'Initial analysis',
    });

    renderApp();

    await user.type(
      screen.getByRole('textbox', { name: /Describe your requirements/i }),
      'I need a family electric car with good range'
    );
    await user.click(screen.getByRole('button', { name: /Find my perfect cars/i }));
    await waitFor(() => expect(screen.getAllByTestId('car-name')).toHaveLength(2));

    await user.click(screen.getByRole('button', { name: /Update results/i }));

    expect(toast.error).toHaveBeenCalledWith('Please enter some feedback to refine the search.');
  });

  it('blocks submission of a too-short requirements string with an inline alert', async () => {
    const user = userEvent.setup();
    renderApp();

    await user.type(screen.getByRole('textbox', { name: /Describe your requirements/i }), 'short');
    await user.click(screen.getByRole('button', { name: /Find my perfect cars/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Please describe your requirements in more detail (at least 10 characters)'
    );
    expect(carSearchService.findCars).not.toHaveBeenCalled();

    // Typing again clears the validation alert.
    await user.type(screen.getByRole('textbox', { name: /Describe your requirements/i }), ' more text');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('fills the textarea from a scenario card', async () => {
    const user = userEvent.setup();
    renderApp();

    const scenario = screen.getByRole('button', { name: /Nimble city compact/i });
    await user.click(scenario);

    const textarea = screen.getByRole('textbox', { name: /Describe your requirements/i });
    expect((textarea as HTMLTextAreaElement).value).toContain(
      'Need a compact car for city driving'
    );
    await waitFor(() => expect(scenario).toHaveAttribute('aria-pressed', 'true'));
    expect(textarea).toHaveFocus();
  });

  it('stays on the form and logs when findCars fails', async () => {
    const user = userEvent.setup();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    (carSearchService.findCars as any).mockRejectedValue(new Error('boom'));

    renderApp();
    await user.type(
      screen.getByRole('textbox', { name: /Describe your requirements/i }),
      'I need a family electric car with good range'
    );
    await user.click(screen.getByRole('button', { name: /Find my perfect cars/i }));

    await waitFor(() => expect(errorSpy).toHaveBeenCalled());
    expect(screen.getByRole('heading', { name: /Describe the car you're looking for/i })).toBeInTheDocument();
  });

  it('logs when a refinement request fails and keeps the results', async () => {
    const user = userEvent.setup();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    (carSearchService.findCars as any).mockResolvedValue({
      cars: sampleCars,
      analysis: 'Initial analysis',
    });
    (carSearchService.refineSearch as any).mockRejectedValue(new Error('refine boom'));

    renderApp();
    await user.type(
      screen.getByRole('textbox', { name: /Describe your requirements/i }),
      'I need a family electric car with good range'
    );
    await user.click(screen.getByRole('button', { name: /Find my perfect cars/i }));
    await waitFor(() => expect(screen.getAllByTestId('car-name')).toHaveLength(2));

    await user.type(
      screen.getByLabelText('Enter feedback to refine search results'),
      'something cheaper'
    );
    await user.click(screen.getByRole('button', { name: /Update results/i }));

    await waitFor(() => expect(errorSpy).toHaveBeenCalled());
    expect(screen.getAllByTestId('car-name')).toHaveLength(2);
  });

  it('supports submitting the form with a keyboard shortcut via form submit', () => {
    renderApp();
    const textarea = screen.getByRole('textbox', { name: /Describe your requirements/i });
    fireEvent.change(textarea, { target: { value: 'I need a family electric car with good range' } });
    fireEvent.submit(textarea.closest('form')!);
    expect(carSearchService.findCars).toHaveBeenCalledTimes(1);
  });
});
