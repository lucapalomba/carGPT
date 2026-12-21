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
