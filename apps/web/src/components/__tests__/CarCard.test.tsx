import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { Provider } from '../ui/provider.js';
import CarCard from '../CarCard.js';
import type { Car } from '@cargpt/shared';
import { PRICE_UNKNOWN_MESSAGE } from '../../utils/carDisplay.js';

const fullCar: Car = {
  make: 'Toyota',
  model: 'RAV4',
  precise_model: 'Hybrid Active',
  year: 2022,
  type: 'SUV',
  price: '30.000 - 33.000 €',
  reason: 'Equilibrio ideale per la famiglia.',
  strengths: ['Bagagliaio da 580 L', 'Full Hybrid affidabile'],
  weaknesses: ["Prezzo d'ingresso vicino al limite"],
  percentage: 97,
  images: [{ url: 'https://example.com/rav4.jpg' }],
  vehicle_properties: {
    trunk: { translatedLabel: 'Volume bagagliaio', value: '580 litri' },
    consumption: { translatedLabel: 'Consumo combinato', value: '18 km/l' },
  },
  search_links: [
    {
      provider: 'autoscout24',
      label: 'Vedi su AutoScout24',
      url: 'https://www.autoscout24.it/lst/toyota/rav4',
    },
    {
      provider: 'automobile-it',
      label: 'Vedi su automobile.it',
      url: 'https://www.automobile.it/toyota-rav4',
    },
  ],
};

const renderCard = (car: Car, props: { index?: number; pinned?: boolean; onTogglePin?: (i: number) => void } = {}) =>
  render(
    <Provider>
      <CarCard
        car={car}
        index={props.index ?? 0}
        pinned={props.pinned ?? false}
        onTogglePin={props.onTogglePin ?? vi.fn()}
      />
    </Provider>
  );

describe('CarCard', () => {
  afterEach(() => cleanup());

  it('renders the full car card with strengths, weaknesses, stats and provider links', () => {
    const onTogglePin = vi.fn();
    renderCard(fullCar, { index: 1, onTogglePin });

    expect(screen.getByTestId('car-name')).toHaveTextContent('Toyota RAV4');
    expect(screen.getByText('97/100')).toBeInTheDocument();
    expect(screen.getByText('SUV')).toBeInTheDocument();
    expect(screen.getByText('Hybrid Active · 2022')).toBeInTheDocument();
    expect(screen.getAllByText('30.000 - 33.000 €').length).toBeGreaterThan(0);
    expect(screen.getByText('Equilibrio ideale per la famiglia.')).toBeInTheDocument();
    expect(screen.getByText('Strengths')).toBeInTheDocument();
    expect(screen.getByText('Bagagliaio da 580 L')).toBeInTheDocument();
    expect(screen.getByText('Weaknesses')).toBeInTheDocument();
    expect(screen.getByText("Prezzo d'ingresso vicino al limite")).toBeInTheDocument();
    expect(screen.getByText('Boot')).toBeInTheDocument();
    expect(screen.getByText('580 litri')).toBeInTheDocument();
    expect(screen.getByText('Consumption')).toBeInTheDocument();
    expect(screen.getByText('18 km/l')).toBeInTheDocument();

    const link = screen.getByTestId('provider-link-autoscout24');
    expect(link.tagName).toBe('A');
    expect(link).toHaveAttribute('href', 'https://www.autoscout24.it/lst/toyota/rav4');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveTextContent('View on AutoScout24');
    expect(screen.getByTestId('provider-link-automobile-it')).toHaveTextContent(
      'View on automobile.it'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Pin car: Toyota RAV4' }));
    expect(onTogglePin).toHaveBeenCalledWith(1);
  });

  it('renders the pinned state and toggles it off', () => {
    const onTogglePin = vi.fn();
    renderCard(fullCar, { pinned: true, onTogglePin });

    const button = screen.getByRole('button', { name: 'Unpin car: Toyota RAV4' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).toHaveTextContent('Pinned');
    fireEvent.click(button);
    expect(onTogglePin).toHaveBeenCalledWith(0);
  });

  it('handles missing optional fields and shows the price warning', () => {
    renderCard({
      make: 'Mystery',
      model: 'X',
      year: '',
      percentage: 60,
    });

    expect(screen.getByText('60/100')).toBeInTheDocument();
    expect(screen.getAllByText(PRICE_UNKNOWN_MESSAGE).length).toBeGreaterThan(0);
    expect(screen.getAllByText('N/A').length).toBeGreaterThan(0);
    expect(screen.getByText('No images available')).toBeInTheDocument();
    expect(screen.queryByText('Strengths')).toBeNull();
    expect(screen.queryByText('Weaknesses')).toBeNull();
    expect(screen.queryByTestId('provider-link-autoscout24')).toBeNull();
    expect(screen.getAllByText('—')).toHaveLength(2);
  });

  it('omits the score badge when the percentage is missing', () => {
    renderCard({ make: 'Fiat', model: 'Panda', year: 2020, price: '10.000 €' });

    expect(screen.queryByText(/\/100$/)).toBeNull();
    expect(screen.getByText('Fiat Panda')).toBeInTheDocument();
  });
});
