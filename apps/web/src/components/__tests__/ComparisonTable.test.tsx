import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { Provider } from '../ui/provider.js';
import ComparisonTable from '../ComparisonTable.js';
import type { Car } from '../../hooks/useCarSearch.js';

const cars: Car[] = [
  { make: 'Fiat', model: 'Panda', year: 2020, price: '15000 EUR' } as Car,
  { make: 'Mystery', model: 'X', year: 2020, price: 'No information', budgetCheck: 'unknown' } as Car,
  { make: 'Blank', model: 'Y', year: 2020 } as Car,
];

const renderPriceRow = (list: Car[] = cars) =>
  render(
    <Provider>
      <ComparisonTable.Provider cars={list} pinnedIndices={new Set()} onTogglePin={() => {}}>
        <ComparisonTable.Root>
          <ComparisonTable.Body>
            <ComparisonTable.PriceRow />
          </ComparisonTable.Body>
        </ComparisonTable.Root>
      </ComparisonTable.Provider>
    </Provider>
  );

describe('ComparisonTable price row (issue #212)', () => {
  afterEach(() => cleanup());

  it('shows the price when known and a budget warning when unknown', () => {
    renderPriceRow();

    expect(screen.getByText('15000 EUR')).toBeInTheDocument();
    // "No information" and missing prices both render the visible marker
    expect(screen.getAllByText('Price unknown — may not fit your budget')).toHaveLength(2);
    expect(screen.queryByText('No information')).toBeNull();
  });
});

describe('ComparisonTable header provider links', () => {
  afterEach(() => cleanup());

  const renderHeader = (list: Car[]) =>
    render(
      <Provider>
        <ComparisonTable.Provider cars={list} pinnedIndices={new Set()} onTogglePin={() => {}}>
          <ComparisonTable.Root>
            <ComparisonTable.Header />
          </ComparisonTable.Root>
        </ComparisonTable.Provider>
      </Provider>
    );

  it('renders the marketplace links under each car card', () => {
    renderHeader([
      {
        make: 'Volkswagen',
        model: 'Golf',
        year: 2018,
        search_links: [
          {
            provider: 'autoscout24',
            label: 'Vedi su AutoScout24',
            url: 'https://www.autoscout24.it/lst/volkswagen/golf?atype=C&cy=I&priceto=20000&fregfrom=2018&sort=price&desc=0'
          },
          {
            provider: 'automobile-it',
            label: 'Vedi su automobile.it',
            url: 'https://www.automobile.it/vw-golf-20000?immatricolazione=2018'
          }
        ]
      } as Car
    ]);

    const as24 = screen.getByText('Vedi su AutoScout24').closest('a');
    expect(as24).toHaveAttribute('href', expect.stringContaining('autoscout24.it/lst/volkswagen/golf'));
    expect(as24).toHaveAttribute('target', '_blank');
    expect(as24).toHaveAttribute('rel', expect.stringContaining('noopener'));

    const autoIt = screen.getByText('Vedi su automobile.it').closest('a');
    expect(autoIt).toHaveAttribute('href', 'https://www.automobile.it/vw-golf-20000?immatricolazione=2018');
  });

  it('renders no provider links when the car has none', () => {
    renderHeader([{ make: 'Fiat', model: 'Panda', year: 2020 } as Car]);

    expect(screen.queryByText('Vedi su AutoScout24')).toBeNull();
    expect(screen.queryByText('Vedi su automobile.it')).toBeNull();
  });
});
