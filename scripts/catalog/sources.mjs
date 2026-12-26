/**
 * Source registry for the world car catalog.
 *
 * Every source is pinned to a revision (Hugging Face commit sha or GitHub tag)
 * so the build is reproducible. Licences are recorded here because the catalog
 * aggregates data from several upstreams and each one keeps its own terms.
 *
 * `commercialUse: false` marks CC-BY-NC upstreams: they are excluded from the
 * committed catalog unless the build is run with `--include-nc`.
 */

/** @typedef {'car'|'van'|'truck'} VehicleKind */

export const TAXONOMY_SOURCE = {
  id: 'vehiclesdb',
  name: 'VehiclesDB — open vehicle makes & models',
  homepage: 'https://vehiclesdb.com',
  url: 'https://huggingface.co/datasets/vehiclesdb/vehiclesdb/resolve/941329cb4ce6d0bbc745e4476e7133bc256cd835/vehicles.csv',
  file: 'vehiclesdb.csv',
  revision: '941329cb4ce6d0bbc745e4476e7133bc256cd835',
  version: '2026.12.2',
  licence: 'CC-BY-4.0',
  commercialUse: true,
  attribution: 'Vehicle data by VehiclesDB (https://vehiclesdb.com)',
};

export const SPECS_SOURCE = {
  id: 'gor3a-vehicle-makes-models',
  name: 'gor3a/vehicle-makes-models — engines.csv',
  homepage: 'https://github.com/gor3a/vehicle-makes-models',
  url: 'https://raw.githubusercontent.com/gor3a/vehicle-makes-models/v1.0.3/data/csv/engines.csv',
  file: 'engines.csv',
  revision: 'v1.0.3',
  licence: 'ODbL-1.0',
  commercialUse: true,
  attribution: 'Vehicle data by gor3a/vehicle-makes-models (ODbL 1.0)',
};

/**
 * Market listing sources (used-car marketplaces).
 *
 * Column names differ per marketplace, so each market carries its own column
 * map. `condition` (optional) splits used vs new listings when the marketplace
 * publishes the flag; when absent every listing is a used-vehicle listing.
 *
 * @typedef {object} MarketSource
 * @property {string} id
 * @property {string} name
 * @property {string} country ISO-3166 alpha-2 of the marketplace
 * @property {string} url
 * @property {string} file
 * @property {string} revision
 * @property {string} licence
 * @property {boolean} commercialUse
 * @property {string} currency
 * @property {string} price Price column in local currency
 * @property {string} [priceEur] Price column already converted to EUR
 * @property {number} priceMin Floor used to drop placeholder prices
 * @property {number} priceMax Ceiling used to drop placeholder prices
 * @property {string} make
 * @property {string} model
 * @property {string} [condition] Column holding used/new flag
 * @property {{used: string, new: string}} [conditionValues]
 * @property {string} year
 * @property {string} mileageKm Odometer in kilometres (or miles, see milesColumn)
 * @property {string} [mileageMiles]
 * @property {string} [powerHp]
 * @property {string} [fuel]
 * @property {string} [transmission]
 * @property {string} [bodyType]
 * @property {Record<string, Record<string, string>>} [valueMap] Localised value → English (keyed by column name)
 * @property {boolean} [listingOnly] Create market-only model records for unmatched models (default true); false for marketplaces whose model column holds engine codes
 */

const HF = 'https://huggingface.co/datasets';

/** @type {MarketSource[]} */
export const MARKET_SOURCES = [
  {
    id: 'us',
    name: 'USA — Cars.com listings',
    country: 'us',
    url: `${HF}/KTHESAT/usa-used-car-market-cars-com/resolve/eb3dc435dfdcb23eeae258bab115bd04e14a78a7/usa_used_cars_carscom_1_6m.parquet`,
    file: 'us.parquet',
    revision: 'eb3dc435dfdcb23eeae258bab115bd04e14a78a7',
    licence: 'CC-BY-4.0',
    commercialUse: true,
    currency: 'USD',
    price: 'price_usd',
    priceMin: 500,
    priceMax: 2_000_000,
    make: 'make',
    model: 'model',
    condition: 'stock_type',
    conditionValues: { used: 'Used', new: 'New' },
    year: 'year',
    mileageMiles: 'mileage_miles',
    fuel: 'fuel',
    transmission: 'transmission',
    bodyType: 'body_type',
  },
  {
    id: 'uk',
    name: 'UK — AutoTrader listings',
    country: 'gb',
    url: `${HF}/KTHESAT/uk-used-car-market-autotrader/resolve/79bb6295b7d32ae7a7290fedf27f83ee22134a21/uk_used_cars_autotrader_480k.parquet`,
    file: 'uk.parquet',
    revision: '79bb6295b7d32ae7a7290fedf27f83ee22134a21',
    licence: 'CC-BY-4.0',
    commercialUse: true,
    currency: 'GBP',
    price: 'price_gbp',
    priceEur: 'price_eur',
    priceMin: 200,
    priceMax: 2_000_000,
    make: 'make',
    model: 'model',
    condition: 'condition',
    conditionValues: { used: 'Used', new: 'New' },
    year: 'reg_year',
    mileageKm: 'mileage_km',
    mileageMiles: 'mileage_miles',
    powerHp: 'power_hp',
    fuel: 'fuel',
    transmission: 'transmission',
    bodyType: 'body_type',
  },
  {
    id: 'jp',
    name: 'Japan — Carsensor listings',
    country: 'jp',
    url: `${HF}/KTHESAT/japan-used-car-market-carsensor-dec-2026/resolve/f4936a69d889ee193beafb547808d5e08e3aa104/japan_used_cars_carsensor_dec_2026.parquet`,
    file: 'jp.parquet',
    revision: 'f4936a69d889ee193beafb547808d5e08e3aa104',
    licence: 'CC-BY-4.0',
    commercialUse: true,
    currency: 'JPY',
    price: 'price_jpy',
    priceEur: 'price_eur',
    priceMin: 50_000,
    priceMax: 200_000_000,
    make: 'make',
    model: 'model',
    year: 'reg_year',
    mileageKm: 'mileage_km',
    powerHp: 'power_hp',
    fuel: 'fuel',
    transmission: 'transmission',
    bodyType: 'body_type',
  },
  {
    id: 'nordic',
    name: 'Nordics — Blocket / Finn / Nettiauto / Bilbasen / Autotalli / Bytbil',
    country: 'nordics',
    url: `${HF}/KTHESAT/nordic-used-car-market-dataset/resolve/ec995cfba4f28e0148dafb8b75b0c1983c72a105/data/nordic_used_cars_active.parquet`,
    file: 'nordic.parquet',
    revision: 'ec995cfba4f28e0148dafb8b75b0c1983c72a105',
    licence: 'CC-BY-4.0',
    commercialUse: true,
    currency: 'EUR',
    price: 'price_eur',
    priceMin: 200,
    priceMax: 2_000_000,
    make: 'make',
    model: 'model',
    year: 'reg_year',
    mileageKm: 'mileage_km',
    powerHp: 'power_hp',
    fuel: 'fuel_raw',
    transmission: 'transmission_raw',
    bodyType: 'body_type_raw',
  },
  {
    id: 'ch',
    name: 'Switzerland — Autolina listings',
    country: 'ch',
    url: `${HF}/KTHESAT/switzerland-used-car-market-autolina/resolve/7e2041732a5b6eeead2c83371a282ac121bf36e4/switzerland_used_cars_autolina_115k.parquet`,
    file: 'ch.parquet',
    revision: '7e2041732a5b6eeead2c83371a282ac121bf36e4',
    licence: 'CC-BY-4.0',
    commercialUse: true,
    currency: 'CHF',
    price: 'price',
    priceMin: 200,
    priceMax: 2_000_000,
    make: 'make',
    model: 'model',
    year: 'first_reg_year',
    mileageKm: 'mileage',
    powerHp: 'power_hp',
    listingOnly: false,
  },
  // ---------------------------------------------------------------- NC sources
  {
    id: 'eu',
    name: 'Europe — AutoScout24 + mobile.de + Marktplaats + Willhaben (10 countries)',
    country: 'eu',
    url: `${HF}/KTHESAT/european-used-car-market-2m-listings/resolve/43efd7058a798915e955fb82dd4a44feca07aab9/data/train-00000-of-00001.parquet`,
    file: 'eu.parquet',
    revision: '43efd7058a798915e955fb82dd4a44feca07aab9',
    licence: 'CC-BY-NC-SA-4.0',
    commercialUse: false,
    currency: 'EUR',
    price: 'price_eur',
    priceMin: 200,
    priceMax: 2_000_000,
    make: 'make',
    model: 'model',
    year: 'reg_year',
    mileageKm: 'mileage_km',
    powerHp: 'power_hp',
    fuel: 'fuel',
    transmission: 'transmission',
    bodyType: 'body_type',
  },
  {
    id: 'de',
    name: 'Germany — mobile.de sample',
    country: 'de',
    url: `${HF}/KTHESAT/germany-used-car-market-mobile-de/resolve/f62409bfa7051523533085290f6ace2efb14371a/germany_mobile_de_100k_sample.parquet`,
    file: 'de.parquet',
    revision: 'f62409bfa7051523533085290f6ace2efb14371a',
    licence: 'CC-BY-NC-4.0',
    commercialUse: false,
    currency: 'EUR',
    price: 'price_eur',
    priceMin: 200,
    priceMax: 2_000_000,
    make: 'make',
    model: 'model',
    year: 'reg_year',
    mileageKm: 'mileage_km',
    powerHp: 'power_hp',
    fuel: 'fuel',
    transmission: 'transmission',
    bodyType: 'body_type',
  },
  {
    id: 'kr',
    name: 'South Korea — Encar delisted listings',
    country: 'kr',
    url: `${HF}/KTHESAT/south-korea-used-cars-encar-delisted/resolve/1ea3999bf1488f19bf7e1271cc610799c7d74ec1/south_korea_encar_delisted_249k.parquet`,
    file: 'kr.parquet',
    revision: '1ea3999bf1488f19bf7e1271cc610799c7d74ec1',
    licence: 'CC-BY-NC-4.0',
    commercialUse: false,
    currency: 'KRW',
    price: 'price_krw',
    priceEur: 'price_eur',
    priceMin: 500_000,
    priceMax: 500_000_000,
    make: 'manufacturer',
    model: 'model',
    year: 'year_month',
    mileageKm: 'mileage_km',
    fuel: 'fuel_type',
    transmission: 'transmission',
    valueMap: {
      fuel_type: { 가솔린: 'Petrol', 디젤: 'Diesel', 전기: 'Electric', '가솔린+전기': 'Hybrid' },
      transmission: { 오토: 'Automatic', 수동: 'Manual', 세미오토: 'Semi-automatic' },
    },
  },
];

/** Vehicle kinds pulled from the taxonomy into the catalog. */
export const CATALOG_KINDS = /** @type {VehicleKind[]} */ (['car', 'van', 'truck']);
