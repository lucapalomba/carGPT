import type { Car, SearchIntent } from '@cargpt/shared';

export type PropertyCategory = 'space' | 'power' | 'other';

const SPACE_PROPERTY_PATTERN =
  /(bagagliaio|volume|dimension|lunghezza|larghezza|altezza|passo|spazio|trunk|boot|luggage|length|width|height|wheelbase|posti|seats)/i;
const POWER_PROPERTY_PATTERN =
  /(consumo|fuel|motore|engine|cilindrata|emission|potenza|power|coppia|torque|trazione|drivetrain|cambio|transmission|autonomia|range|km\/l|kw|cv|hp|co2)/i;
const TRUNK_PROPERTY_PATTERN = /(bagagliaio|volume|trunk|boot|luggage|capacit)/i;
const CONSUMPTION_PROPERTY_PATTERN = /(consumo|fuel|km\/l|efficien|consumption)/i;

export const PRICE_UNKNOWN_MESSAGE =
  'Price unknown — may not fit your budget';

export type ScoreTone = 'success' | 'tertiary' | 'error';

export interface DisplayPrice {
  text: string;
  shortText: string;
  unknown: boolean;
}

export interface CarStats {
  price: string;
  trunkVolume: string;
  consumption: string;
}

export interface PropertyRow {
  id: string;
  label: string;
  category: PropertyCategory;
  values: string[];
}

export interface PropertyFilterOption {
  id: string;
  label: string;
}

const MAX_PROPERTY_FILTERS = 4;

export function classifyPropertyCategory(label: string): PropertyCategory {
  if (SPACE_PROPERTY_PATTERN.test(label)) return 'space';
  if (POWER_PROPERTY_PATTERN.test(label)) return 'power';
  return 'other';
}

export function getDisplayPrice(car: Pick<Car, 'price'>): DisplayPrice {
  const price = car.price?.trim();
  const unknown = !price || price.toLowerCase() === 'no information';
  if (unknown) {
    return { text: PRICE_UNKNOWN_MESSAGE, shortText: 'N/A', unknown: true };
  }
  return { text: price, shortText: price, unknown: false };
}

export function formatCarName(car: Pick<Car, 'make' | 'model'>): string {
  return `${car.make} ${car.model}`;
}

export function formatCarSubtitle(
  car: Pick<Car, 'precise_model' | 'configuration' | 'year'>
): string {
  const trim = car.precise_model?.trim() || car.configuration?.trim();
  const year = String(car.year ?? '').trim();
  return [trim, year].filter(Boolean).join(' · ');
}

export function findVehicleProperty(
  car: Pick<Car, 'vehicle_properties'>,
  pattern: RegExp
): string | undefined {
  const properties = car.vehicle_properties;
  if (!properties) return undefined;

  for (const [key, property] of Object.entries(properties)) {
    if (pattern.test(property.translatedLabel) || pattern.test(key)) {
      const value = property.value?.trim();
      if (value) return value;
    }
  }
  return undefined;
}

export function getCarStats(car: Pick<Car, 'price' | 'vehicle_properties'>): CarStats {
  const price = getDisplayPrice(car);
  return {
    price: price.shortText,
    trunkVolume: findVehicleProperty(car, TRUNK_PROPERTY_PATTERN) ?? '—',
    consumption: findVehicleProperty(car, CONSUMPTION_PROPERTY_PATTERN) ?? '—',
  };
}

export function getScoreTone(percentage: number): ScoreTone {
  if (percentage >= 80) return 'success';
  if (percentage >= 50) return 'tertiary';
  return 'error';
}

export function collectPropertyRows(
  cars: Pick<Car, 'vehicle_properties'>[]
): PropertyRow[] {
  const propertyIds = Array.from(
    new Set(
      cars.flatMap((car) =>
        car.vehicle_properties ? Object.keys(car.vehicle_properties) : []
      )
    )
  );

  return propertyIds.map((id) => {
    const label =
      cars.find((car) => car.vehicle_properties?.[id]?.translatedLabel)?.vehicle_properties?.[id]
        ?.translatedLabel || id;
    return {
      id,
      label,
      category: classifyPropertyCategory(label),
      values: cars.map((car) => car.vehicle_properties?.[id]?.value?.trim() || '-'),
    };
  });
}

function propertyKeyMatches(rowId: string, requestedKey: string): boolean {
  const normalizedRow = rowId.toLowerCase();
  const normalizedKey = requestedKey.toLowerCase();
  if (normalizedRow === normalizedKey) return true;
  const rowPrefix = normalizedRow.split('_').slice(0, 2).join('_');
  const keyPrefix = normalizedKey.split('_').slice(0, 2).join('_');
  return rowPrefix.length > 0 && rowPrefix === keyPrefix;
}

/**
 * Builds the comparison-table filter chips from the searched properties
 * (`searchIntent.interesting_properties`), falling back to the property rows
 * available in the cars so the chips always reflect the current comparison.
 */
export function buildPropertyFilters(
  rows: PropertyRow[],
  searchIntent?: SearchIntent | null
): PropertyFilterOption[] {
  if (rows.length === 0) return [];

  const orderedIds: string[] = [];
  const interestingProperties = searchIntent?.interesting_properties ?? [];
  for (const entry of interestingProperties) {
    if (!entry || typeof entry !== 'object') continue;
    for (const key of Object.keys(entry)) {
      const match = rows.find(
        (row) => !orderedIds.includes(row.id) && propertyKeyMatches(row.id, key)
      );
      if (match) orderedIds.push(match.id);
      if (orderedIds.length >= MAX_PROPERTY_FILTERS) break;
    }
    if (orderedIds.length >= MAX_PROPERTY_FILTERS) break;
  }

  for (const row of rows) {
    if (orderedIds.length >= MAX_PROPERTY_FILTERS) break;
    if (!orderedIds.includes(row.id)) orderedIds.push(row.id);
  }

  return orderedIds.map((id) => {
    const row = rows.find((candidate) => candidate.id === id);
    return { id, label: row?.label ?? id };
  });
}

export function buildConstraintChips(searchIntent?: SearchIntent | null): string[] {
  const constraints = searchIntent?.constraints;
  if (!constraints) return [];

  const chips: string[] = [];
  const budget = constraints.budget?.trim();
  if (budget) {
    chips.push(`Budget ${budget}`);
  }

  const items = [...(constraints.must_have ?? []), ...(constraints.preferred ?? [])];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const label = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
    if (!chips.some((chip) => chip.toLowerCase() === label.toLowerCase())) {
      chips.push(label);
    }
  }

  return chips;
}

export function formatRefinedSummary(pinnedCount: number, totalCount: number): string {
  const newCount = Math.max(totalCount - pinnedCount, 0);
  if (pinnedCount > 0) {
    const pinnedLabel = pinnedCount === 1 ? '1 pinned' : `${pinnedCount} pinned`;
    const newLabel = newCount === 1 ? '1 new suggestion' : `${newCount} new suggestions`;
    return `${pinnedLabel} + ${newLabel}`;
  }
  return newCount === 1 ? '1 new suggestion' : `${newCount} new suggestions`;
}

export function formatPinnedNames(cars: Pick<Car, 'make' | 'model'>[]): string {
  return cars.map(formatCarName).join(', ');
}
