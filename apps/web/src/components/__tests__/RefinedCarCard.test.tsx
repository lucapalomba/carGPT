import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { Provider } from '../ui/provider.js';
import RefinedCarCard from '../RefinedCarCard.js';
import type { Car } from '@cargpt/shared';
import { PRICE_UNKNOWN_MESSAGE } from '../../utils/carDisplay.js';

const renderCard = (
  car: Car,
  props: { index?: number; pinned?: boolean; onTogglePin?: (i: number) => void } = {}
) =>
  render(
    <Provider>
      <RefinedCarCard
        car={car}
        index={props.index ?? 0}
        pinned={props.pinned ?? false}
        onTogglePin={props.onTogglePin ?? vi.fn()}
      />
    </Provider>
  );

describe('RefinedCarCard', () => {
  afterEach(() => cleanup());

  it('renders a pinned refined card with price, reason and links', () => {
    const onTogglePin = vi.fn();
    renderCard(
      {
        make: 'Toyota',
        model: 'RAV4',
        precise_model: 'Hybrid Active',
        year: 2022,
        price: '30-33k €',
        reason: 'Mantenuta come riferimento.',
        percentage: 97,
        images: [{ url: 'https://example.com/rav4.jpg' }],
        search_links: [
          {
            provider: 'autoscout24',
            label: 'Vedi su AutoScout24',
            url: 'https://www.autoscout24.it/lst/toyota/rav4',
          },
        ],
      },
      { index: 0, pinned: true, onTogglePin }
    );

    expect(screen.getByTestId('car-name')).toHaveTextContent('Toyota RAV4');
    expect(screen.getByText('97/100')).toBeInTheDocument();
    expect(screen.getByText('Hybrid Active · 2022')).toBeInTheDocument();
    expect(screen.getByText('30-33k €')).toBeInTheDocument();
    expect(screen.getByText('Mantenuta come riferimento.')).toBeInTheDocument();
    expect(screen.getByTestId('provider-link-autoscout24')).toBeInTheDocument();

    const pin = screen.getByRole('button', { name: 'Unpin car: Toyota RAV4' });
    expect(pin).toHaveTextContent('Pinned');
    fireEvent.click(pin);
    expect(onTogglePin).toHaveBeenCalledWith(0);
  });

  it('renders a minimal unpinned card with fallbacks', () => {
    const onTogglePin = vi.fn();
    renderCard(
      { make: 'Skoda', model: 'Octavia', year: '' },
      { index: 2, onTogglePin }
    );

    expect(screen.getByText('Skoda Octavia')).toBeInTheDocument();
    expect(screen.queryByText(/\/100$/)).toBeNull();
    expect(screen.getAllByText(PRICE_UNKNOWN_MESSAGE).length).toBeGreaterThan(0);
    expect(screen.getByText('No images available')).toBeInTheDocument();
    expect(screen.queryByTestId('provider-link-autoscout24')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Pin car: Skoda Octavia' }));
    expect(onTogglePin).toHaveBeenCalledWith(2);
  });
});
