# World car catalog

Runtime data for the server: resolved from the module location by `utils/assetPaths.ts` (`resolveServerPath('data', 'catalog', ...)`) so the server works from any working directory (same convention as `prompt-templates/`).

Derived, normalized dataset behind a worldwide car recommendation: **8,747 models · 450 makes** with
official country availability, technical specs and **2.95M marketplace listings** aggregated into
used/new price bands per market.

Built by `scripts/catalog/` from pinned upstream revisions. **The dataset and the database are generated, not committed**; only the pipeline, this README and the licence files are in git:

```bash
npm run catalog:all       # fetch → build → db (the one command that fills everything)
npm run catalog:fetch     # downloads ~200 MB of raw files into apps/server/data/catalog/raw/
npm run catalog:build     # builds models.json / makes.json / unmatched.json / manifest.json (~10 s)
npm run catalog:db        # loads the JSON catalog into catalog.sqlite (~2 s)
npm run catalog:test      # unit tests for the matching rules, the build and the SQLite loader
```

All four scripts accept `--raw-dir=`, `--out-dir=` / `--catalog=`, `--out=`; fetch and build accept
`--include-nc` for the non-commercial markets (see below).

## Files

Generated (git-ignored, listed here for reference):

| File | Content |
|---|---|
| `catalog.sqlite` | **Queryable database** the server uses (schema below), 4.6 MB. |
| `models.json` | Array of model records (see schema below). Machine-readable, minified, 5.4 MB. |
| `makes.json` | One record per make: slug, name, kinds, countries, regions, markets with listings, model count, best popularity decile. |
| `unmatched.json` | Marketplace make labels that could not be mapped to the taxonomy (top 200 by listings) — the coverage gaps. |
| `manifest.json` | Sources with URL/revision/licence/rows, measured totals and match rates, `generatedAt`. |
| `raw/` | Upstream files (vehiclesdb.csv, engines.csv, 5 parquet files) downloaded by `catalog:fetch`. |

Committed: `README.md`, `LICENSES.md`, `ATTRIBUTION-VehiclesDB.md`.

## SQLite database (`catalog.sqlite`)

Built by `npm run catalog:db` with Node's built-in `node:sqlite` (no native dependency). Open it
read-only from the server through `CatalogService` (`config.catalog.dbPath`, resolved from the server
module via `resolveServerPath('data', 'catalog', 'catalog.sqlite')`), so the process working directory
does not matter.

| Table | Rows | Key columns |
|---|---|---|
| `models` | 8,747 | `id` PK (`volkswagen/golf`), `taxonomy` (`register`/`market`), `kind`, `make_slug`, `make_name`, `model_slug`, `model_name`, `body_types`, `countries`, `regions`, `aliases` (JSON arrays), `popularity_decile`, `production_start/end/status` |
| `model_specs` | 1,684 | `model_id` PK → `models.id`, `variants`, `generations` (JSON), `power_hp_min/median/max`, `torque_nm_min/median/max`, `displacement_cc_min/max`, `zero_to_100_s_min`, `top_speed_kmh_max`, `fuel_economy_l100_min/max`, `length_mm`, `width_mm`, `height_mm`, `wheelbase_mm`, `curb_weight_kg`, `fuel_types`, `transmissions`, `drivetrains` (JSON arrays) |
| `model_markets` | 7,026 | PK (`model_id`, `market`, `condition`); `listings`, `currency`, `price_p25/median/p75`, `price_eur_p25/median/p75`, `year_median`, `mileage_km_median`, `power_hp_median`, `fuel_top`, `transmission_top`, `body_top` (JSON) |
| `makes` | 450 | `slug` PK, `name`, `kinds`, `countries`, `regions`, `markets` (JSON), `model_count`, `popularity_decile` |
| `markets` | 5 | `id` PK, `country`, `currency`, `licence`, `commercial_use`, `rows`, `priced_listings`, `matched_listings`, `match_rate`, `used_listings`, `new_listings`, `listing_only_models` |
| `sources` | depends on `--include-nc` | `id` PK, `name`, `homepage`, `url`, `revision`, `version`, `licence`, `commercial_use`, `attribution`, `rows`, `matched`, `match_rate` |
| `meta` | 5 | `schemaVersion`, `catalogSchemaVersion`, `catalogGeneratedAt`, `loadedAt`, `includeNc` |

Indexes: `models(make_slug)`, `models(kind)`, `models(popularity_decile)`,
`model_markets(market, condition, price_median)`, `model_markets(model_id)`.

Example query — cheapest used UK hatchbacks with at least 50 listings and a 2020+ median year:

```sql
SELECT m.id, mm.price_median, mm.year_median
FROM models m JOIN model_markets mm ON mm.model_id = m.id
WHERE mm.market = 'uk' AND mm.condition = 'used' AND mm.listings >= 50
  AND m.body_types LIKE '%hatchback%' AND mm.year_median >= 2020
ORDER BY mm.price_median LIMIT 5;
```

The database is written to a `.tmp` file and renamed at the end, so a running server never reads a
half-loaded catalog; re-running `catalog:db` replaces it atomically.

## Model record (JSON intermediate, `models.json`)

Same data as the SQLite tables, as plain JSON records:

```jsonc
{
  "id": "volkswagen/golf",              // "<makeSlug>/<modelSlug>" — stable key
  "taxonomy": "register",               // "register" = VehiclesDB taxonomy, "market" = listing-only (not in official registers)
  "kind": "car",                        // car | van | truck (null for market-only models)
  "make": "Volkswagen", "makeSlug": "volkswagen",
  "model": "Golf", "modelSlug": "golf",
  "bodyTypes": ["hatchback", "wagon"],
  "countries": ["ar", "au", "ca", ...], // ISO-3166 alpha-2 where official registers evidence the model
  "regions": ["as", "eu", "na", ...],   // continent roll-up
  "popularityDecile": 2,                // 1 = top 10% by registrations/fleet (VehiclesDB)
  "aliases": ["Rabbit", "Golf Variant"],
  "production": { "start": 1974, "end": null, "status": "in_production" },
  "specs": {                            // engine variants grouped from gor3a engines.csv (ODbL)
    "variants": 377,
    "generations": [{ "name": "Golf 5 Doors (2024)", "start": 2024, "end": null }], // 8 most recent
    "powerHp": { "min": 45, "median": 110, "max": 245 },
    "torqueNm": { "min": 78, "median": 210, "max": 360 },
    "displacementCc": { "min": 999, "max": 2861 },
    "zeroTo100S": { "min": 7.1 }, "topSpeedKmh": { "max": 235 },
    "fuelEconomyL100": { "min": 3.8, "max": 11.1 },
    "dimensions": { "lengthMm": 4221, "widthMm": 1778, "heightMm": 1478, "wheelbaseMm": 2578, "curbWeightKg": 1271 },
    "fuelTypes": ["Diesel", "Petrol", "Hybrid", "Plug-in Hybrid", "Mild Hybrid", "CNG"],
    "transmissions": ["5-speed manual", "6-speed manual", "7-speed automatic"],
    "drivetrains": ["Front Wheel Drive", "All Wheel Drive"]
  },
  "markets": {                          // only markets where the model has listings
    "uk": {
      "used": {
        "listings": 10224,
        "price": { "currency": "GBP", "p25": 7990, "median": 13495, "p75": 20291 },
        "priceEur": { "p25": 9348, "median": 15789, "p75": 23741 },   // when the marketplace publishes EUR too
        "yearMedian": 2019, "mileageKmMedian": 89843, "powerHpMedian": 148,
        "fuelTop": [{ "value": "Petrol", "share": 0.61 }],            // top 3, shares rounded
        "transmissionTop": [{ "value": "Automatic", "share": 0.54 }], // Automatic | Manual | Semi-automatic
        "bodyTop": [{ "value": "Hatchback", "share": 0.93 }]
      },
      "new": { ... }                    // present only where the marketplace flags new listings
    }
  }
}
```

Notes on the aggregates:

- Statistics are **medians/p25/p75 over listings with a usable price**, computed per market and per
  condition (used/new). Listings outside each market's price sanity window and years outside 1900–2027
  are dropped before aggregation, so no per-listing rows are shipped.
- Fuel, gearbox and body labels are folded onto small English sets regardless of the marketplace
  language (`Gasoline` → `Petrol`, `Benzin` → `Petrol`, `Schaltgetriebe` → `Manual`, `Limousine` → `Sedan`).
- Specs keep only plausible values (outliers such as 0 s 0–100 km/h or 0.3 L/100km are discarded).

## Licences

See **`LICENSES.md`** (data licence = ODbL 1.0, obligations, attribution) and
`ATTRIBUTION-VehiclesDB.md` (verbatim upstream register notices required by CC-BY 4.0).

## Sources, coverage and licences

| Source | Rows | Licence | Notes |
|---|---|---|---|
| [VehiclesDB](https://huggingface.co/datasets/vehiclesdb/vehiclesdb) `vehicles.csv` (v2026.12.2) | 16,453 (7,628 car/van/truck models used) | **CC-BY-4.0** | Makes/models + countries of official evidence + popularity decile. Attribution: "Vehicle data by VehiclesDB", link to https://vehiclesdb.com |
| [gor3a/vehicle-makes-models](https://github.com/gor3a/vehicle-makes-models) `engines.csv` (v1.0.3) | 31,520 engine variants → 27,738 matched (88.0%) on 1,684 models | **ODbL-1.0** | Specs, generations. Derived specs data is ODbL: share-alike + attribution |
| USA — Cars.com ([KTHESAT](https://huggingface.co/datasets/KTHESAT/usa-used-car-market-cars-com)) | 1,614,161 rows · 1,605,023 priced (851,003 used / 754,020 new) · 97.7% matched | CC-BY-4.0 | USD, VIN, mileage in miles → km |
| UK — AutoTrader ([KTHESAT](https://huggingface.co/datasets/KTHESAT/uk-used-car-market-autotrader)) | 479,975 rows · 479,946 priced (464,358 used / 15,588 new) · 98.3% matched | CC-BY-4.0 | GBP + EUR |
| Japan — Carsensor ([KTHESAT](https://huggingface.co/datasets/KTHESAT/japan-used-car-market-carsensor-dec-2026)) | 515,701 rows · 515,699 priced (used) · 79.5% matched | CC-BY-4.0 | JPY + EUR; kei models often absent from the taxonomy |
| Nordics — Blocket/Finn/Nettiauto/Bilbasen/Autotalli/Bytbil ([KTHESAT](https://huggingface.co/datasets/KTHESAT/nordic-used-car-market-dataset)) | 236,702 rows · 236,697 priced (used) · 95.7% matched | CC-BY-4.0 | EUR |
| Switzerland — Autolina ([KTHESAT](https://huggingface.co/datasets/KTHESAT/switzerland-used-car-market-autolina)) | 115,222 rows · 115,094 priced (used) · 95.6% matched | CC-BY-4.0 | CHF; no fuel/body columns upstream |

Non-commercial sources (`KTHESAT/european-used-car-market-2m-listings` CC-BY-NC-SA, Germany mobile.de
CC-BY-NC, South Korea Encar CC-BY-NC) are wired into `scripts/catalog/sources.mjs` but **excluded by
default**: run `npm run catalog:fetch -- --include-nc` and `npm run catalog:build -- --include-nc`
if the project stays non-commercial. They add Europe (2.0M listings, 245,668 in Italy), Germany and Korea.

Known gaps: no open listings exist for China, India, Latin America, Africa or South-East Asia, and the
taxonomy registers cover 18 countries (no CN/IN/JP/KR/BR). `listingOnly` models (`taxonomy: "market"`)
come only from marketplace labels, so they have prices but no official specs — 1,119 such models
(mainly Japanese kei variants and trim names) are kept so suggestions can still cite real prices.

## Attribution

When using this catalog, keep the upstream notices:

- "Vehicle data by VehiclesDB (https://vehiclesdb.com)" — CC-BY 4.0
- "Vehicle data by gor3a/vehicle-makes-models" — ODbL 1.0
- "Used/new car listings by AutoMarketAPI / KTHESAT Studio (Hugging Face: KTHESAT/*)" — CC-BY 4.0

## Using the catalog from the server

### Enable it

1. From the repository root, build the database once (git-ignored, ~200 MB download on the first run):

   ```bash
   npm run catalog:all
   # → apps/server/data/catalog/catalog.sqlite (~4.6 MB)
   ```

2. Check `apps/server/.env` (`apps/server/.env.example` ships `CATALOG_MODE=tool`, but an older
   local `.env` may still have `CATALOG_MODE=off`):

   ```bash
   CATALOG_MODE=tool          # off disables the catalog, prompt pre-injects candidates
   # CATALOG_DB_PATH=         # optional override for the SQLite path
   ```

3. Restart the server after building the database or changing `.env`: the DB handle (including a
   failed open) is opened lazily once and cached for the process lifetime. When `catalog.sqlite` is
   missing, `CatalogService` logs an info message and the suggestion step logs a warning
   (`tool`/`prompt` modes) before falling back to the model's own knowledge (behaves like `off`).

| Env var | Default | Meaning |
|---|---|---|
| `CATALOG_MODE` | `tool` | `off` = ignore the catalog (baseline), `prompt` = retrieve candidates and inject them in the suggestion prompt, `tool` = expose the `search_catalog` tool to the suggestion model (unknown values fall back to `tool`) |
| `CATALOG_DB_PATH` | `data/catalog/catalog.sqlite` (resolved from the server module) | SQLite database opened read-only by `CatalogService` |

`CatalogService` (DI singleton) opens the DB lazily, degrades gracefully when the file is missing,
and offers `searchModels(filters)` (fallback ladder + country→market mapping), `getModel(id)` and
`verifyCar(make, model, { country, budgetMaxEur })`. A/B comparison of the three modes:

```bash
cd apps/server && npm run ab:catalog -- --arms off,prompt,tool --queries family-budget-it
```
