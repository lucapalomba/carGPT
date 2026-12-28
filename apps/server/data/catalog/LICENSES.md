# Data licences and attribution

The CarGPT **code** is MIT (root `LICENSE`). The files in this directory are a **derived database**
built by `scripts/catalog/` from the sources below, and carry their terms — not the MIT licence.

## Licence of this derived database: ODbL 1.0

Because `models.json` / `makes.json` incorporate specs derived from `gor3a/vehicle-makes-models`
(ODbL 1.0, share-alike), the derived database as a whole is offered under the
**Open Database License (ODbL) v1.0** — https://opendatacommons.org/licenses/odbl/1-0/

That means: you may use, share and adapt it (commercially too), provided you

1. **attribute** each source listed below (and keep this file and `ATTRIBUTION-VehiclesDB.md`
   with the data),
2. **indicate changes** — CarGPT normalised labels, matched listings to the taxonomy and
   aggregated them into medians/quartiles,
3. **share-alike**: if you publicly use an adapted version of this database, offer your adapted
   database under the ODbL as well.

## Sources and their required credits

| Source | Licence | Required credit |
|---|---|---|
| VehiclesDB `vehicles.csv` v2026.12.2 — https://vehiclesdb.com | CC-BY 4.0 | "Vehicle data by VehiclesDB (https://vehiclesdb.com)" + the upstream register notices reproduced verbatim in `ATTRIBUTION-VehiclesDB.md` (OGL v3, CC-BY, dl-de/by-2-0, OGL-Canada …), which apply to every consumer of this data |
| gor3a/vehicle-makes-models `engines.csv` v1.0.3 — https://github.com/gor3a/vehicle-makes-models | ODbL 1.0 (data) | Credit the "vehicle-makes-models" project and autoevolution.com as upstream source of make/model/generation/engine data, link the repository, indicate that CarGPT changed the data (grouped variants, dropped outliers, translated labels) |
| KTHESAT / AutoMarketAPI listing datasets (used/new price aggregates) — USA `KTHESAT/usa-used-car-market-cars-com`, UK `KTHESAT/uk-used-car-market-autotrader`, Japan `KTHESAT/japan-used-car-market-carsensor-dec-2026`, Nordics `KTHESAT/nordic-used-car-market-dataset`, Switzerland `KTHESAT/switzerland-used-car-market-autolina` | CC-BY 4.0 | "Used/new car listings by AutoMarketAPI / KTHESAT Studio (Hugging Face: KTHESAT/*)" — see `manifest.json` for the pinned revision of each dataset |

Non-commercial datasets (KTHESAT European 2M, Germany mobile.de, South Korea Encar — CC-BY-NC /
CC-BY-NC-SA) are **not** part of this database. They are only pulled in when the pipeline is run
explicitly with `--include-nc`, which makes the result non-commercial.

## Provenance caveats

- VehiclesDB is built from official registers; each upstream licence text is pinned by SHA-256 in
  its repository and the required statements are reproduced in `ATTRIBUTION-VehiclesDB.md`.
- The specs (`gor3a`) and listings (`KTHESAT`) are third-party compilations of facts scraped from
  autoevolution.com and from car marketplaces (Cars.com, AutoTrader, Carsensor, Blocket, …).
  Their publishers licence them as ODbL / CC-BY 4.0, but a scraper cannot grant rights beyond what
  the original sites' terms allow: if you plan a commercial launch, review that risk or use live
  marketplace APIs instead of the static aggregates.
