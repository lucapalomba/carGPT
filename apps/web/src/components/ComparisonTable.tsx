import { createContext, use, useState } from 'react';
import { Box, Button, Flex, Table, Text } from '@chakra-ui/react';
import type { Car, SearchIntent } from '@cargpt/shared';
import {
  buildPropertyFilters,
  collectPropertyRows,
  formatCarName,
  type PropertyFilterOption,
} from '../utils/carDisplay';

export type PropertyFilter = string;

interface ComparisonTableContextValue {
  cars: Car[];
  propertyRows: ReturnType<typeof collectPropertyRows>;
  filterOptions: PropertyFilterOption[];
  activeFilter: PropertyFilter;
  setActiveFilter: (filter: PropertyFilter) => void;
}

const ComparisonTableContext = createContext<ComparisonTableContextValue | null>(null);

function useComparisonTable(): ComparisonTableContextValue {
  const context = use(ComparisonTableContext);
  if (!context) {
    throw new Error('ComparisonTable components must be used within a ComparisonTable.Provider');
  }
  return context;
}

interface ComparisonTableProviderProps {
  children: React.ReactNode;
  cars: Car[];
  searchIntent?: SearchIntent | null;
}

function ComparisonTableProvider({ children, cars, searchIntent }: ComparisonTableProviderProps) {
  const [activeFilter, setActiveFilter] = useState<PropertyFilter>('all');
  const propertyRows = collectPropertyRows(cars);
  const filterOptions = buildPropertyFilters(propertyRows, searchIntent);

  return (
    <ComparisonTableContext
      value={{ cars, propertyRows, filterOptions, activeFilter, setActiveFilter }}
    >
      {children}
    </ComparisonTableContext>
  );
}

function ComparisonTableToolbar() {
  const { activeFilter, setActiveFilter, filterOptions, propertyRows } = useComparisonTable();
  const effectiveFilter =
    activeFilter === 'all' || filterOptions.some((option) => option.id === activeFilter)
      ? activeFilter
      : 'all';
  const filters: PropertyFilterOption[] = [
    { id: 'all', label: 'All' },
    ...filterOptions,
  ];

  return (
    <Flex align="center" justify="space-between" gap={4} wrap="wrap">
      <Text
        as="h2"
        fontFamily="heading"
        fontSize="24px"
        lineHeight="30px"
        letterSpacing="-0.25px"
        fontWeight={600}
        color="onSurface"
      >
        Technical specifications comparison
      </Text>
      {propertyRows.length > 0 ? (
      <Flex align="center" gap={2} role="group" aria-label="Filter specifications" wrap="wrap">
        {filters.map((filter) => {
          const active = effectiveFilter === filter.id;
          return (
            <Button
              key={filter.id}
              type="button"
              variant="plain"
              aria-pressed={active}
              onClick={() => setActiveFilter(filter.id)}
              rounded="full"
              borderWidth="1px"
              borderColor={active ? 'primary' : 'outlineVariant'}
              bg={active ? 'secondaryContainer' : 'surfaceBright'}
              color={active ? 'onSecondaryContainer' : 'onSurface'}
              _hover={{ bg: active ? 'secondaryContainer' : 'surfaceLow' }}
              _focusVisible={{
                outline: '2px solid',
                outlineColor: 'primary',
                outlineOffset: '2px',
              }}
              px={4}
              py={1.5}
              fontFamily="body"
              fontSize="13px"
              lineHeight="18px"
              letterSpacing="0.15px"
              fontWeight={600}
              cursor="pointer"
              transition="background-color 120ms ease-out"
            >
              {filter.label}
            </Button>
          );
        })}
      </Flex>
      ) : null}
    </Flex>
  );
}

function ComparisonTableRoot({ children }: { children: React.ReactNode }) {
  return (
    <Box
      w="full"
      overflowX="auto"
      rounded="lg"
      bg="surfaceBright"
      borderWidth="1px"
      borderColor="outlineVariant"
      shadow="sm"
    >
      <Table.Root size="sm" variant="line" showColumnBorder={false}>
        {children}
      </Table.Root>
    </Box>
  );
}

function ComparisonTableHeader() {
  const { cars } = useComparisonTable();
  return (
    <Table.Header>
      <Table.Row bg="surfaceLow">
        <Table.ColumnHeader
          scope="col"
          px={{ base: 4, lg: 6 }}
          py={3.5}
          borderBottomWidth="1px"
          borderColor="outlineVariant"
          fontFamily="body"
          fontSize="13px"
          lineHeight="18px"
          letterSpacing="0.15px"
          fontWeight={600}
          color="onSurfaceVariant"
          textAlign="left"
          verticalAlign="middle"
        >
          Specification
        </Table.ColumnHeader>
        {cars.map((car, index) => (
          <Table.ColumnHeader
            key={`${car.make}-${car.model}-${index}`}
            scope="col"
            px={{ base: 4, lg: 6 }}
            py={3.5}
            borderBottomWidth="1px"
            borderColor="outlineVariant"
            fontFamily="heading"
            fontSize="16px"
            lineHeight="22px"
            fontWeight={600}
            color="onSurface"
            textAlign="left"
            verticalAlign="middle"
          >
            {formatCarName(car)}
          </Table.ColumnHeader>
        ))}
      </Table.Row>
    </Table.Header>
  );
}

function ComparisonTableRows() {
  const { cars, propertyRows, filterOptions, activeFilter } = useComparisonTable();
  const effectiveFilter =
    activeFilter === 'all' || filterOptions.some((option) => option.id === activeFilter)
      ? activeFilter
      : 'all';
  const visibleRows =
    effectiveFilter === 'all'
      ? propertyRows
      : propertyRows.filter((row) => row.id === effectiveFilter);

  return (
    <Table.Body>
      {visibleRows.length === 0 ? (
        <Table.Row bg="surfaceBright">
          <Table.Cell
            colSpan={cars.length + 1}
            px={{ base: 4, lg: 6 }}
            py={6}
            fontFamily="body"
            fontSize="15px"
            lineHeight="22px"
            color="onSurfaceVariant"
            textAlign="center"
          >
            No technical data available for this filter.
          </Table.Cell>
        </Table.Row>
      ) : (
        visibleRows.map((row) => (
          <Table.Row key={row.id} bg="surfaceBright" _hover={{ bg: 'surfaceLow' }}>
            <Table.Cell
              px={{ base: 4, lg: 6 }}
              py={3.5}
              borderBottomWidth="1px"
              borderColor="outlineVariant"
              fontFamily="body"
              fontSize="13px"
              lineHeight="18px"
              letterSpacing="0.15px"
              fontWeight={600}
              color="onSurfaceVariant"
            >
              {row.label}
            </Table.Cell>
            {row.values.map((value, index) => (
              <Table.Cell
                key={index}
                px={{ base: 4, lg: 6 }}
                py={3.5}
                borderBottomWidth="1px"
                borderColor="outlineVariant"
                fontFamily="mono"
                fontSize="14px"
                lineHeight="20px"
                fontWeight={500}
                color="onSurface"
                fontVariantNumeric="tabular-nums"
              >
                {value}
              </Table.Cell>
            ))}
          </Table.Row>
        ))
      )}
    </Table.Body>
  );
}

const ComparisonTable = {
  Provider: ComparisonTableProvider,
  Toolbar: ComparisonTableToolbar,
  Root: ComparisonTableRoot,
  Header: ComparisonTableHeader,
  Rows: ComparisonTableRows,
};

export default ComparisonTable;
export { ComparisonTableProvider };
