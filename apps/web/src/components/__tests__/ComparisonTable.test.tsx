import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import type { Car, SearchIntent } from '@cargpt/shared';
import { Provider } from '../ui/provider.js';
import ComparisonTable from '../ComparisonTable.js';

const cars: Car[] = [
  {
    make: 'Toyota',
    model: 'RAV4',
    year: 2022,
    vehicle_properties: {
      trunk: { translatedLabel: 'Volume bagagliaio', value: '580 litri' },
      consumption: { translatedLabel: 'Consumo combinato', value: '18 km/l' },
      ncap: { translatedLabel: 'Sicurezza Euro NCAP', value: '5 stelle' },
      dimensions: { translatedLabel: 'Dimensioni (L × P × A)', value: '4600 × 1855 × 1685 mm' },
    },
  },
  {
    make: 'Kia',
    model: 'Niro',
    year: 2022,
    vehicle_properties: {
      trunk: { translatedLabel: 'Volume bagagliaio', value: '451 litri' },
      consumption: { translatedLabel: 'Consumo combinato', value: '22 km/l' },
      dimensions: { translatedLabel: 'Dimensioni (L × P × A)', value: '4355 × 1805 × 1560 mm' },
    },
  },
];

const renderTable = (list: Car[] = cars, searchIntent?: SearchIntent | null) =>
  render(
    <Provider>
      <ComparisonTable.Provider cars={list} searchIntent={searchIntent}>
        <ComparisonTable.Toolbar />
        <ComparisonTable.Root>
          <ComparisonTable.Header />
          <ComparisonTable.Rows />
        </ComparisonTable.Root>
      </ComparisonTable.Provider>
    </Provider>
  );

describe('ComparisonTable', () => {
  afterEach(() => cleanup());

  it('throws when compound parts are rendered outside the provider', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <Provider>
          <ComparisonTable.Toolbar />
        </Provider>
      )
    ).toThrow(/must be used within a ComparisonTable.Provider/);
    errorSpy.mockRestore();
  });

  it('renders the technical specs matrix for all cars', () => {
    renderTable();

    expect(
      screen.getByRole('heading', { name: 'Technical specifications comparison' })
    ).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('Toyota RAV4')).toBeInTheDocument();
    expect(within(table).getByText('Kia Niro')).toBeInTheDocument();
    expect(within(table).getByText('Volume bagagliaio')).toBeInTheDocument();
    expect(within(table).getByText('580 litri')).toBeInTheDocument();
    expect(within(table).getByText('451 litri')).toBeInTheDocument();
    expect(within(table).getByText('Sicurezza Euro NCAP')).toBeInTheDocument();
    expect(within(table).getByText('5 stelle')).toBeInTheDocument();
    // Kia Niro has no Euro NCAP property, so the cell falls back to '-'.
    expect(within(table).getAllByText('-')).toHaveLength(1);
  });

  it('builds dynamic filter chips from the car properties and filters rows', () => {
    renderTable();

    const allButton = screen.getByRole('button', { name: 'All' });
    const trunkButton = screen.getByRole('button', { name: 'Volume bagagliaio' });
    const consumptionButton = screen.getByRole('button', { name: 'Consumo combinato' });

    expect(allButton).toHaveAttribute('aria-pressed', 'true');
    expect(trunkButton).toHaveAttribute('aria-pressed', 'false');
    expect(
      screen.queryByRole('button', { name: 'Space & dimensions' })
    ).toBeNull();

    const table = screen.getByRole('table');
    fireEvent.click(trunkButton);
    expect(trunkButton).toHaveAttribute('aria-pressed', 'true');
    expect(within(table).getByText('Volume bagagliaio')).toBeInTheDocument();
    expect(within(table).getByText('580 litri')).toBeInTheDocument();
    expect(within(table).queryByText('Consumo combinato')).toBeNull();
    expect(within(table).queryByText('Sicurezza Euro NCAP')).toBeNull();

    fireEvent.click(consumptionButton);
    expect(consumptionButton).toHaveAttribute('aria-pressed', 'true');
    expect(within(table).getByText('Consumo combinato')).toBeInTheDocument();
    expect(within(table).queryByText('Volume bagagliaio')).toBeNull();

    fireEvent.click(allButton);
    expect(within(table).getByText('Sicurezza Euro NCAP')).toBeInTheDocument();
    expect(within(table).getByText('Consumo combinato')).toBeInTheDocument();
  });

  it('prioritises the searched properties from the search intent in chip order', () => {
    renderTable(cars, {
      user_country: 'ITA',
      primary_focus: 'family',
      constraints: {},
      interesting_properties: [
        { consumption: 'km/l' },
        { trunk: 'liters' },
      ],
    });

    const filterGroup = screen.getByRole('group', { name: 'Filter specifications' });
    const labels = Array.from(filterGroup.querySelectorAll('button')).map(
      (button) => button.textContent
    );
    expect(labels.slice(0, 3)).toEqual([
      'All',
      'Consumo combinato',
      'Volume bagagliaio',
    ]);
  });

  it('matches interesting property keys by shared prefix', () => {
    renderTable(
      [
        {
          make: 'Toyota',
          model: 'RAV4',
          year: 2022,
          vehicle_properties: {
            fuel_efficiency_combined: {
              translatedLabel: 'Consumo medio di carburante',
              value: '18 km/l',
            },
          },
        },
      ],
      {
        user_country: 'ITA',
        primary_focus: 'family',
        constraints: {},
        interesting_properties: [{ fuel_efficiency_city: 'km/l' }],
      }
    );

    expect(
      screen.getByRole('button', { name: 'Consumo medio di carburante' })
    ).toHaveAttribute('aria-pressed', 'false');
  });

  it('ignores invalid interesting property entries and falls back to car rows', () => {
    renderTable(cars, {
      user_country: 'ITA',
      primary_focus: 'family',
      constraints: {},
      interesting_properties: [{}, { unknown_property: 'x' }],
    });

    expect(screen.getByRole('button', { name: 'Volume bagagliaio' })).toBeInTheDocument();
  });

  it('shows an empty state when cars have no technical properties', () => {
    renderTable([
      { make: 'Fiat', model: 'Panda', year: 2020 },
      { make: 'Lancia', model: 'Ypsilon', year: 2021 },
    ]);

    expect(screen.getByText('Fiat Panda')).toBeInTheDocument();
    expect(screen.getByText('Lancia Ypsilon')).toBeInTheDocument();
    expect(
      screen.queryByRole('group', { name: 'Filter specifications' })
    ).toBeNull();
    expect(
      screen.getByText('No technical data available for this filter.')
    ).toBeInTheDocument();
  });

  it('falls back to all rows when the active property filter no longer exists', () => {
    const { rerender } = render(
      <Provider>
        <ComparisonTable.Provider cars={cars}>
          <ComparisonTable.Toolbar />
          <ComparisonTable.Root>
            <ComparisonTable.Header />
            <ComparisonTable.Rows />
          </ComparisonTable.Root>
        </ComparisonTable.Provider>
      </Provider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Volume bagagliaio' }));
    expect(within(screen.getByRole('table')).queryByText('Consumo combinato')).toBeNull();

    const replacementCars: Car[] = [
      {
        make: 'Fiat',
        model: 'Panda',
        year: 2020,
        vehicle_properties: {
          ncap: { translatedLabel: 'Sicurezza Euro NCAP', value: '4 stelle' },
        },
      },
    ];
    rerender(
      <Provider>
        <ComparisonTable.Provider cars={replacementCars}>
          <ComparisonTable.Toolbar />
          <ComparisonTable.Root>
            <ComparisonTable.Header />
            <ComparisonTable.Rows />
          </ComparisonTable.Root>
        </ComparisonTable.Provider>
      </Provider>
    );

    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByRole('table')).getByText('Sicurezza Euro NCAP')).toBeInTheDocument();
  });
});
