# Changelog

All notable changes to CarGPT will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### 📚 Documentation
- **README consistency rule and audit**: added rule 9 to `agents.md` requiring a README consistency check after every change and wired the check into `@docs-auditor`; aligned `README.md` with the implementation (judge thresholds `JUDGE_MIN_SCORE`/`JUDGE_MAX_REEVALUATIONS`, per-step model overrides, `OLLAMA_OPTIONS`, optional Google keys, Langfuse host/placeholder values, `clef-flash` size, removed the stale debug-API mention, fixed the benchmark row) and synced `.env.example` (added `AI_RETRY_COUNT`/`OLLAMA_OPTIONS`, emptied the placeholder Google credentials so missing keys are treated as not configured).
- **Car catalog activation guide**: documented how to enable `CATALOG_MODE` end to end — `npm run catalog:all` to build `apps/server/data/catalog/catalog.sqlite`, the `CATALOG_MODE` values (`tool` default, `prompt`, `off`), `CATALOG_DB_PATH`, restart and graceful fallback when the database is missing — in `README.md`, `QUICKSTART.md`, `docs/DEPLOYMENT.md` (with production/service-user notes), `apps/server/data/catalog/README.md`, `apps/server/.env.example` comments and troubleshooting entries.
- **Documentation and badge refresh**: updated the README tech badges to the actual stack (React 19.3, Vite 8.4, Chakra UI v3, Express 5.3, TypeScript 7.1, Ollama 0.40.9+) and added badges for Express and TypeScript; rewrote the AI-Driven Development section around running multiple models side by side with a local-first preference for small models (also aligned in `agents.md`). Fixed config/docs drift: added `GOOGLE_CX` and aligned `CAROUSEL_IMAGES_LENGTH=1` and the Ollama version in `.env.example`, refreshed `QUICKSTART.md` for the default cloud model, local `d3:2b` decision model and local-first workflow, removed stale statements from `SECURITY.md` (supported versions, session secret, rate limiting/body limits/CSP, no-database claim) and `docs/API.md` (Ollama Cloud support, removed non-existent conversation message cap), updated `swagger.json` descriptions from cookies to the `X-Session-Id` header, refreshed `docs/MODEL_REVIEWS.md` (default judge `d3:2b` and current local recipe), `docs/DEPLOYMENT.md` (decision model pull/env), `apps/server/LOGGING.md` (removed non-existent debug API), `CONTRIBUTING.md` (progress checklist and env path) and the catalog README path resolution note.

### 🧪 Testing & CI
- **Catalog tool-usage integration test**: new `catalogToolUsage.test.ts` wires the real `SuggestionService` + `OllamaService` + `CatalogService` against a temporary SQLite catalog and a stubbed Ollama transport, proving that a `search_catalog` tool call really queries the dataset and feeds the returned rows back to the suggestion model, and that `CATALOG_MODE=off` never exposes the tool or touches the database; a config test also pins `tool` as the default `CATALOG_MODE`. Fixed `npm run catalog:test` on Node 24 by passing a glob pattern to `node --test`.

### 🎨 UI/UX Redesign
- **Stitch redesign implemented in `apps/web`**: responsive English-language interface matching the five Stitch flows (desktop + mobile) — editorial two-column search form with scenario cards and inline validation, agent loading screen with pipeline steps, skeleton preview and cancel action, results view with analysis/refine card, compatibility cards (desktop quick comparison + mobile stat grid), collapsible refinement history, removable active-constraint chips, pinned-card states, provider links and a filterable technical-specs table, plus an accessible in-app confirmation dialog for starting a new search that names the pinned cars at risk.
- **Design system refresh**: new Chakra theme tokens for the Stitch palette (primary `#0037B0`, surfaces, success/tertiary/error containers), typography (Outfit, Source Sans 3, JetBrains Mono), pill buttons, responsive breakpoint-aware copy, and English UI copy/aria labels.
- **Search state & cancellation**: `useCarSearch` now stores the active query, latest refinement feedback and latest `searchIntent` (driving constraint chips), exposes `cancelSearch` to ignore late responses and restore the previous view (prefilled form for a search, existing results for a refinement), tracks concurrent requests without clearing `isSearching` early, and `resetSearch` no longer owns the confirmation UI. Refining results now shows the same agent loading screen with refinement-specific copy and steps, and marketplace link buttons use fixed English labels ("View on AutoScout24" / "View on automobile.it") regardless of the backend payload language.
- **Dynamic loading feedback + rich text + smart spec filters**: the agent loading screen now polls a new `GET /api/search-progress` endpoint (shared `SearchProgressSchema`) while a search or refinement runs, showing real pipeline stages (`intent` → `suggestion` → `elaboration` → `translation` → `images` → `judge`), a progress bar, elapsed time and live details reported by the server (`Market`, `Budget`, candidate/car counts, re-evaluation pass). The final loading step stays visible for 2 seconds before results render so the user can read it. The comparison-table filter chips are now generated from the properties the user searched for (`searchIntent.interesting_properties`, falling back to the car property rows) instead of the fixed category filters, and analysis/reason/strength/weakness text renders markdown `**bold**` markers as real `<strong>` elements.
- **Tests & docs**: web suite expanded to 206 tests (97% statements / 89% branches), server suite to 504 tests and shared to 27 tests, covering the new components/helpers and progress contract; Playwright e2e selectors, `swagger.json`, `docs/API.md`, `docs/RATE_LIMITING.md` and `ARCHITECTURE.md` updated for the new contract/architecture.

## [v2.6.2] - 2026-12-30

### 🔧 Technical
- **Single source of truth for the API contract (#326)**: `packages/shared` is now a real workspace package (`index.ts` → compiled `dist/`) that exports the Zod schemas for the API contract — `CarSchema`, `SearchResponseSchema`, `JudgeResultSchema`, `SearchIntentSchema`, `CarSuggestionsSchema`, `FindCarsRequestSchema`, `RefineSearchRequestSchema`, `PinnedCarSchema` — and derives the TypeScript types (`Car`, `SearchResponse`, `JudgeResult`, …) with `z.infer`, so types and runtime validation can no longer diverge. The hand-written `index.d.ts`, the duplicate Zod definitions in `apps/server/src/utils/schemas.ts` and the server request schemas now re-export the shared definitions (the LLM-only `CarOutputSchema` stays server-side). `Car` no longer carries an open `[key: string]: unknown` index signature; the never-produced `userLanguage`/`user_market`/`ui_suggestions`/`auto` response fields were removed (with the dead `result.userLanguage` branch in the controller and its test), and `success`, `analysis` and `cars` are required on `SearchResponse`. The web client validates every find/refine response with `SearchResponseSchema` before using it (`CarSearchService.parseSearchResponse`) and types its request bodies with the shared request types; the local `SearchResponse` override in `useCarSearch.ts` is gone. `swagger.json` now declares `search_links` inside `Car.properties` (it was a stray key outside `properties`) and marks `analysis` required; a new contract-shape test compares the `Car`/`SearchResponse` field sets and required fields of `swagger.json` with the shared schemas. `packages/shared` has its own vitest suite (25 tests, 100% coverage); root scripts: `npm run build` builds shared → server → web, `prepare` builds the shared package on install, `test:unit` runs shared + server + web, and CI builds the shared package explicitly before lint/tests.

## [v2.6.1] - 2026-12-30

### 🐛 Bug Fixes
- **Docs and config drift (#330)**: removed the non-existent Docker deployment path from `docs/DEPLOYMENT.md` (systemd + nginx instructions now build `dist/server.js`, document the `gpt-oss:120b-cloud` default and the local `ministral-3:3b` fallback), rewrote `ARCHITECTURE.md` around `AIService` and the `services/ai/` step services, aligned model examples in `docs/API.md`, `docs/MODEL_REVIEWS.md`, `QUICKSTART.md`, `swagger.json` and the README production build command, made the server fail fast when `APP_ENV` or `NODE_ENV` is `production` and `ALLOWED_ORIGINS` is unset (including `getCorsConfig`) and documented it in `docs/API.md`, and resolved `swagger.json` and `prompt-templates/` from `import.meta.url` (`utils/assetPaths.ts`) so the server works from any working directory.

## [v2.6] - 2026-12-28

### 🚀 Features
- **Tolerant car-suggestions schema**: fields a tool-calling model may omit (`constraints_satisfaction`, `percentage`, `configuration`, `precise_model`, `pinned`, `year`, `pinned_cars`) now default in `CarSuggestionsSchema` instead of failing validation for the whole suggestion step; the `default` keyword is stripped from the JSON Schema hint sent to Ollama. Fixes cloud models that returned choices without those fields after the tool loop.
- **Smarter catalog fallback + share-aware candidate hints**: the fallback ladder now tries a ±25% price window before dropping fuel/body filters and keeps the rows that satisfy every requested filter at the top; `compactCandidate` sends the listing share for fuels and bodies (`fuel: ["Petrol 94%", "Hybrid 6%"]`, `bodyMix`) so the model can tell a 6% hybrid trim from a real hybrid; the tool prompt now tells the model to derive the market from language/currency (EUR requests → `uk` rather than `us`), to skip relaxed candidates and to prefer fuels with a meaningful share.
- **Catalog tool mode by default with wider candidates**: `CATALOG_MODE` now defaults to `tool` (the suggestion model calls `search_catalog` itself; `off`/`prompt` remain for A/B runs) because both the 3B local model and `gpt-oss:120b-cloud` grounded 100% of suggestions in the catalog and mostly on current 2025+ models, at the cost of one extra tool round. The tool now returns up to 40 candidates (ladder target 15 instead of 10) and the tool prompt asks for up to 3 cars, filling with the closest candidates when strict matches are fewer, so narrow queries no longer collapse to a single suggestion.
- **Catalog A/B accuracy metrics + judge state compaction**: the harness now scores every suggested car against the catalog evidence — price plausibility vs the market median in EUR (`suggestedPrice` parsed with currency symbols, 0.65x–1.55x band), requested fuel/body type match from the query keywords, year plausibility vs production start — and the report shows per-arm grounding %, price-plausible %, constraint issues and per-car flags (`price 2.4x`, `fuel`, `body`, `year`). `JudgeService` now sends a deterministically compacted state (`utils/judgeState.ts`, ~7K chars cap with trimmed/minimal fallbacks) so the 4K-context `d3:2b` decision model no longer fails with "Context size has been exceeded"; `--model` in `ab:catalog` switches every per-operation model (intent/suggestion/elaboration/translation/vision), not only the base model.
- **Catalog wired into the suggestion step + catalog A/B harness**: `CatalogService` (Inversify singleton, read-only `node:sqlite` on `data/catalog/catalog.sqlite`, lazy open, graceful degradation when the DB is missing) exposes `searchModels` with a deterministic fallback ladder (drops transmission → fuel → body → year/mileage/power → widens price ±20% → drops budget → popularity ranking; maps `user_country` ISO-3/2 to a market and reports the reference market used), `getModel`, `verifyCar` (existence, alias/prefix match, price band) and search metrics. `SuggestionService` switches behaviour through `CATALOG_MODE` (`off` baseline, `prompt` pre-retrieval block, `tool` LLM tool-calling via new `OllamaService.callOllamaWithTools` loop with Zod-validated `search_catalog` arguments, max 4 rounds) and `catalog-tool.md` prompt; tool args are sanitized (null/empty noise removed, body/fuel synonyms folded) and the span records catalog mode/tool calls. New `npm run ab:catalog -w server` (`scripts/ab-catalog.ts`) runs `off`/`prompt`/`tool` arms on the fixed query set and writes `docs/ab-catalog/<ts>/report.md` with grounding rate (suggested cars found in catalog), judge vote, latency and catalog searches per arm. Unit tests cover the service, filters/tool contract, tool loop and report (server suite 432 tests, coverage above floors).
- **World car catalog (`scripts/catalog/` + `apps/server/data/catalog/`)**: reproducible pipeline (`npm run catalog:fetch`, `catalog:build`, `catalog:db`, `catalog:all`, `catalog:test`) that downloads pinned open datasets — VehiclesDB taxonomy (CC-BY-4.0), gor3a engine specs (ODbL-1.0), KTHESAT marketplace listings (CC-BY-4.0: USA, UK, Japan, Nordics, Switzerland) — and builds a normalized worldwide catalog: **8,747 models, 450 makes**, country availability + popularity decile, technical specs for 1,684 models, and used/new price bands per market from **2.95M listings** (US 97.7% / UK 98.3% / JP 79.5% / Nordics 95.7% / CH 95.6% matched). Fuel, gearbox and body labels are folded onto English sets; listing-only models keep real prices for models missing from the taxonomy. Non-commercial sources (EU 2M, Germany, South Korea) are registered but excluded unless `--include-nc` is passed. The JSON catalog is then loaded into `catalog.sqlite` (Node built-in `node:sqlite`, atomic replace: tables `models`, `model_specs`, `model_markets`, `makes`, `markets`, `sources`, `meta`) by `catalog:db`; the generated dataset and database are git-ignored and rebuilt locally — only the commands, docs, licences and attribution live in git (`apps/server/data/catalog/README.md`, `LICENSES.md`).

## [v2.5] - 2026-12-26

### 🚀 Features
- **Verify-on-marketplace links (#319)**: each suggested car now carries deterministic `search_links` to the live AutoScout24 and automobile.it listing searches, prefilled with the car's make/model, the user's budget and the suggested registration year. The links are built server-side after translation (never by the LLM), the price filter is the user's budget rather than the model's estimate, and the web comparison table shows one button per provider under each car card.
  - **Slug resolution**: marketplace slugs are site-specific (`vw`, `alfa_romeo`, `Ioniq 5` → `ioniq`); candidates are probed with a cached HEAD check (exact model slug → first-word slug → make-level page) and fall back to the primary link when offline.
  - **Country normalisation**: intent country codes are accepted as ISO alpha-3 (`ITA`), alpha-2 (`IT`) or country names.
  - **Contract**: `search_links` added to the shared `Car` type and to `swagger.json`.
- **Judge feedback loop (#106)**: the judge can request a re-evaluation with improvement notes; the pipeline re-runs the workflow with them instead of returning the first answer.
- **Local decision models by default**: judge and image verification default to `d3:2b` through the System One decision API, with `gpt-oss:120b-cloud` documented as the cloud base model.
- **Price-only elaboration retry**: when elaboration returns an unparseable price, a cheaper follow-up pass asks for a numeric estimate instead of giving up.
- **Deterministic budget enforcement (#76)**: suggestions above the parsed budget are excluded, and cars without a parseable price are kept and flagged in the UI.
- **Local model A/B harness**: script to compare pipeline models and produce a markdown report.

### 🛡️ Security & Hardening
- Security headers via `helmet` (Swagger UI kept usable), restricted CORS origins and a capped JSON body size.
- Request bodies validated with Zod, including an allowlist for pinned cars; matching scores normalised to numbers.
- Stable session id persisted by the web client and resolved from `X-Session-Id`; secure random fallback.
- Request queue replaced the polling connection pool (promise semaphore, concurrency/timeout honoured, aborts on client disconnect).
- Conversation expiry by last update; Langfuse flushed on shutdown; dependency registration made idempotent.
- Dependency security overrides (`shell-quote`, `esbuild`, `brace-expansion`).

### 🧪 Testing & CI
- Server and web unit suites with a coverage gate in CI, HTTP find→refine→reset session flow test, Swagger contract test guarding every routed endpoint, and Playwright e2e refinement flows.

## [v2.4] - 2026-03-07

### 📟 Agent Collaboration & Governance
- **Enhanced Agent Architecture**: Transformed `agents.md` into a comprehensive architecture document with formal role definitions for specialized AI agents (Intent, Suggestion, Elaboration, Vision, Judge, Translation).
- **Collaboration Manual**: Blended project-wide governance rules with AI persona documentation to facilitate human-AI pairing.
- **Component-Specific Rules**: Introduced specialized `agents.md` files in `apps/server` and `apps/web` to codify module-specific architectural patterns (DI, Service Layer, React 19 composition).
- **Audit & Alignment**: Conducted a full audit of the rules hierarchy to ensured consistency across the monorepo.
- **Development Methodology**: Updated documentation to reflect the dual-AI development strategy using **Gemini (Antigravity)** and **OpenCode (BigPickle)**.
- **Improvement Analysis**: Performed a deep-dive audit of both `apps/server` and `apps/web`, generating comprehensive improvement reports in `docs/improve-analysis.md`.

### 🔧 Technical Improvements
- **Linting Excellence**: Resolved 15 `preserve-caught-error` violations across `apps/server` and `apps/web`.
- **Enhanced Error Tracking**: Updated `AppError` hierarchy in the server to support the `cause` property for better debugging.
- **Agent Rules**: Implemented mandatory auto-skill execution and Windows command format rules in `agents.md`.

## [v2.3] - 2026-02-17

### 🎨 UI/UX Refactoring & Excellence
- **Compound Component Refactor**: Refactored `InitialForm` into compound components (`Root`, `Header`, `Input`, `Examples`, `Submit`) for better scalability and flexibility.
- **Web Interface Excellence**: 
  - Fixed **Cumulative Layout Shift (CLS)** by adding explicit dimensions to the logo.
  - Improved **Accessibility** with explicit button types and `touch-action: manipulation`.
  - Refined **Typography** using proper ellipsis character `…` and `tabular-nums` for data alignment.
  - Enhanced **Image Carousel** with better keyboard navigation and screen reader support.

## [v2.2.1] - 2026-01-31

### 🚀 Features
- **Sequential Promise Execution**: Added a `SEQUENTIAL_PROMISE_EXECUTION` environment variable to enforce sequential promise execution. This can improve performance and precision with smaller, local LLMs.

## [v2.2] - 2026-01-28

### 🚀 Features
- **UI Suggestions**: Added `ui_suggestions` field to API response to guide frontend visualization.
- **Port Update**: Development server now defaults to port 3001.

### 🗑️ Removals
- **API Cleanup**: Removed deprecated endpoints (`askAboutCar`, `getAlternatives`, `compareCars`).
- **Documentation**: Updated Swagger and API docs to reflect current feature set.

## [v2.1] - 2026-01-22

### 🚀 Major Enhancements
- **Comprehensive testing framework** with unit tests, coverage, and e2e testing
- **Cross-environment validation** with secure cookies for production
- **Repository pattern** for conversation storage and retrieval
- **Service connection pool** for Ollama integration
- **Agent connection definitions** for improved AI service management

### ⚡ Performance & Architecture
- **Parallel processing** for car elaboration and API calls
- **Light caching and serialization** for optimized responses
- **Refactored backend** with divided responsibilities
- **Extracted business logic** into dedicated modules
- **Configuration providers** using configuration abstraction

### 🎨 UI/UX Improvements
- **Migration to Chakra v3** from Tailwind CSS
- **Brand theme application** with consistent styling
- **Optimized loading states** and refresh renders
- **Improved prompt workflows** with markdown formatting

### 🔧 Technical Improvements
- **Multiple model support** - each Ollama call can use different models
- **Centralized error handling** and logging structure
- **Type-safe shared types** instead of duplicate implementations
- **Strict parameter validation** and boundary checks
- **Comprehensive test coverage** with CI/CD integration

### 🐛 Bug Fixes
- **Translation flow fixes** to keep LLM focused
- **Response determinism** enforcement
- **Memory management** improvements
- **Node.js version compatibility** fixes

---

## [v2] - 2026-01-12

### 🧠 AI & Language Processing
- **Refined search workflow** using long-term conversation context
- **Divided principal prompt** into structured workflow
- **Enhanced translation step** for better localization
- **Pinned car elaboration** system for consistent results
- **Parallel car processing** to maintain LLM focus

### 🔄 API Improvements
- **Separated Search Intent** from search prompt
- **Improved JSON response structure** and validation
- **User country determination** instead of inference
- **Refactored helpers, controllers, and services**
- **Enhanced prompt engineering** with better focus

### 🌍 Localization
- **Hardened translation vocabulary** for consistency
- **Improved prompt language** for better AI understanding
- **Documentation updates** with corrected schemas
- **Multilingual response improvements**

---

## [v1] - 2026-01-04

### 🎉 Initial Release

#### Added
- **Natural language input** for car requirements
- **AI-powered suggestions** using Ollama + Ministral
- **3 personalized car recommendations** based on user needs
- **Comparative table** with detailed specifications
- **Detailed comparison** between any two suggested cars
  - Performance comparison
  - Fuel consumption
  - Space and practicality
  - Reliability
  - Maintenance costs
- **Interactive Q&A** system for specific questions about each car
- **Similar alternatives** finder
- **Responsive UI** for mobile and desktop
- **Session management** for maintaining conversation context
- **Health check endpoint** for monitoring Ollama connection
- **Example prompts** to help users get started
- **Loading states** and spinner animations
- **Error handling** for common issues
- **Modal dialogs** for detailed comparisons and alternatives

#### Features
- 100% free (uses local Ollama)
- 100% private (all processing local)
- No API keys required
- No rate limits
- Offline capable (after model download)
- Italian language interface and responses
- Clean, modern UI with gradients and animations

#### Technical
- Node.js + Express backend
- Vanilla JavaScript frontend (no framework dependencies)
- Ollama integration for AI processing
- Session-based conversation storage
- JSON-based communication with AI model
- Automatic conversation cleanup after 1 hour

### Known Issues
- Occasional JSON parsing errors from Ollama (retry usually works)
- Model responses can take 10-30 seconds depending on hardware
- No persistence across server restarts

---

## [Unreleased]

### 🚀 Features
- **Local decision models for vision filter and judge (issue #302)**: `verifyImageContainsCar` and `JudgeService` now call local Ollama decision models through the System One API (`POST /v1/systemone`) instead of generating structured JSON with a chat model. `OLLAMA_MODEL_DECISION_VISION` (default `clef-flash`, multimodal) answers two yes/no questions (car match, overlaid text) whose probabilities are compared with the existing vision thresholds; `OLLAMA_MODEL_DECISION_JUDGE` (default `nimble`, text-only) replaces the free-form judge prompt with a ten-band quality score plus yes/no rubric questions (requirements, analysis consistency, structure, budget) and still returns `{ verdict, vote }` to the orchestrator and Langfuse. `callOllamaDecision` validates the System One response with Zod, records a Langfuse generation without base64 images, and keeps the per-operation model mapping; the now-unused `judge.md` and `verify-car.md` prompt templates were removed.
- **Rate Limiting (Issue #13)**: Implemented comprehensive rate limiting using `express-rate-limit` and `express-slow-down` middleware
  - Per-endpoint rate limits (find-cars: 10/15min, compare-cars: 20/15min, ask-about-car: 30/15min, etc.)
  - Global rate limit protection (100 requests/15 min)
  - Slow down middleware for gradual response delay
  - Ollama request queue to prevent AI service overload
  - Standard rate limit headers (RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset)
  - HTTP 429, 503, and 504 error responses with retry information

### 🐛 Bug Fixes
- **Structured LLM output is validated (issue #227)**: `callOllamaStructured` now runs `schema.safeParse` on the model payload; an invalid shape raises `OllamaError` (so `withRetry` can retry) and the failure is recorded once in Langfuse — same shape as the success generation (input, output, timing, usage) plus `schemaValidation: 'failed'` and the issue list — instead of always reporting "passed". `percentage` accepts string or number and the elaboration fields the pipeline does not need are optional, so a tolerated variation cannot void a whole search; the legacy `{ car: {...} }` wrapper is no longer accepted.
- **Routes and error handlers mounted synchronously (issue #229)**: `serverSetup` imports `routes/api`, `notFoundHandler`/`errorHandler` and the shutdown dependencies statically, and `setupRoutes` mounts them synchronously in order, so no request can reach Express before the 404/error handlers are registered.
- **Conversation cleanup (issue #230)**: the hourly sweep expires conversations one hour after their last `updatedAt` (previously `createdAt`, which dropped active conversations); the timer is stored, `unref()`'d and cleared on shutdown via `stopCleanup()`.
- **`budgetCheck` survives translation (issue #233)**: `attachBudgetCheck` re-applies the deterministic flag to translated cars (matched by make/model/year, position as fallback) in `findCarsWithImages` and `refineCarsWithImages`.
- **Image field naming (issue #232)**: `ImageSearchService` returns `thumbnailUrl` (was `thumbnail`), consistent with the `Car` type, `CarSchema`, `ImageCarousel`, the vision filter and the `docs/API.md` response examples.
- **Manual health script (issue #250)**: `apps/server/tests/test-image-search.js` calls `/api/health` on port 3001 (was `/health` on 3000) and checks `status === 'ok'` per the controller contract; `swagger.json` now documents `GET /api/health` and `docs/API.md` shows the `googleSearchConfigured` field.
- **Langfuse flush (issue #253)**: removed the `flushAsync()` after every structured call (a network round-trip per AI step); the SDK batches traces on its own interval and `flushLangfuse()` runs during graceful shutdown.
- **Idempotent DI registration**: `registerDependencies()` now skips already-bound identifiers via `container.isBound`, preventing duplicate/ambiguous bindings on repeated calls.
- **Elaboration keeps the car identity (issue #241)**: `ElaborationService.mergeElaboration` forces `make`, `model`, `year`, `configuration`, `precise_model` and `pinned` back to the suggested values after merging the model output, so the elaboration model can no longer rename the car or change its year/trim.
- **Real Ollama request queue (issue #226)**: `queueOllamaRequest` now holds a `p-queue` slot until the response finishes (or the client disconnects) instead of releasing it the moment the handler starts, so `OLLAMA_QUEUE_CONCURRENCY` really bounds concurrent Ollama requests and `OLLAMA_QUEUE_MAX_SIZE` bounds the waiting queue (503 when full). `OLLAMA_QUEUE_TIMEOUT` bounds the time spent waiting in the queue (504 via `AbortController`); `docs/RATE_LIMITING.md` documents the semantics.
- **Matching score is a number (issue #231)**: new `toPercentageNumber` helper clamps and parses the model score (number, `"97"` or `"97%"`) to a 0-100 integer; `SuggestionService` normalizes `choices`/`pinned_cars` and the elaboration merge keeps the suggestion score. The Zod schemas still accept both input shapes, `docs/API.md` examples show a numeric `percentage`.
- **Per-operation Ollama models honoured (issue #237)**: `callOllamaStructured` now resolves `OLLAMA_MODEL_INTENT`, `OLLAMA_MODEL_SUGGESTION`, `OLLAMA_MODEL_ELABORATION` and `OLLAMA_MODEL_TRANSLATION` from the operation name instead of silently using the default model; an explicit `modelOverride` still wins.
- **Security headers, restricted CORS and body limit (issue #239)**: `helmet` adds the standard security headers, CORS allows only the origins listed in `ALLOWED_ORIGINS` (development defaults: the local Vite dev server origins and `http://localhost:3000`; production fallback `http://localhost:3000`), and JSON bodies are capped at 100kb. `ALLOWED_ORIGINS` is documented in `.env.example` and `docs/API.md`.
- **Dead features removed (issue #228)**: deleted the unused `Alternatives`, `DetailedComparison` and `QASection` web components (they called endpoints removed in v2.2), their tests and the server rate limiters/config for `compare-cars`, `ask-about-car` and `get-alternatives`; `docs/RATE_LIMITING.md` and `.env.example` list only live limits.
- **Sessions tracked by X-Session-Id (issues #224, #225, #255)**: a new server middleware accepts a valid `X-Session-Id` header (or generates a UUID) and sets `req.sessionID` for controllers, rate limiting, logging and the request queue, echoing the id in the response; the unused `express-session` dependency/type and `SESSION_SECRET` docs were removed. The web client persists one UUID in `localStorage` (`cargpt_session_id`), sends it with `credentials: 'include'` on every request, reuses it for find/refine/reset and rehydrates the last stored conversation on mount.
- **Connection pool is a promise semaphore (issue #252)**: `OllamaConnectionPool` keys slots by a unique connection id instead of the operation name, wakes waiters on release (no `setTimeout` polling), ignores unknown/duplicate releases and caps woken waiters after `closeAll`.
- **Request bodies are validated (issue #240)**: Zod schemas validate `find-cars` (requirements 10–1000 chars after trimming) and `refine-search` (feedback up to 500 chars), strip unknown fields and allowlist `pinnedCars` entries (max 20, non-array normalised to `[]`); invalid payloads return `400`.
- **Judge feedback and re-evaluation (issue #106)**: `JudgeService` now returns a structured `JudgeResult` — 0–100 quality `vote`, deterministic `completeness` score (percentage of expected response/car fields present, with a list of missing/unparseable ones via `evaluateCompleteness`), `passed` (no failed rubric criterion and `vote >= JUDGE_MIN_SCORE`, default 70), `problems`, actionable `improvementNotes` and `reevaluateRequested`. The result is attached to the search response as `judge` and recorded in Langfuse (verdict, score, completeness, passed, attempts, problems). When the judge requests it, `AIService` re-runs the whole workflow (intent → suggestions → elaboration → translation → enrichment) with the improvement notes appended to the input, up to `JUDGE_MAX_REEVALUATIONS` times (default 1, 0 disables), keeping the highest-scoring attempt.
- **Prices in elaboration (issue #212, partial)**: `elaborate_suggestion.md` now requires a numeric price or estimated range for mainstream models instead of "No information", the comparison table shows a visible "Price unknown — may not fit your budget" marker instead of a blank/"No information" price, and `ElaborationService` now runs a cheap price-only retry pass (same elaboration model, `ElaborationPriceSchema`) when the elaborated price is unparseable; the retry price is kept only when it parses to a numeric value.

### 🔧 Technical Improvements
- **Shared types workspace (issues #234, #235)**: `packages/shared` is now the `@cargpt/shared` workspace package (`packages/*` added to workspaces), holds the single `Car`/`SearchResponse` definitions, and is consumed by both apps; the server `ai/types.ts` re-exports it, the web app no longer imports server source, and the duplicate inferred types in `schemas.ts` were removed.
- **Unused CacheService removed (issue #236)**: removed the never-used `CacheService`, its DI binding and `clearCache`/`getCacheStats` interface methods so the service is no longer dead weight.
- **Session-flow integration test (issue #251)**: a Supertest test runs through the real routes, session middleware, controllers and `ConversationService` (only the AI service is stubbed) and covers find → refine → reset plus the generated session id echo.
- **Swagger and API docs cover every route (issue #243)**: `swagger.json` documents `POST /api/refine-search`, `POST /api/reset-conversation` and the current `POST /api/find-cars` response (`analysis`, `cars` with `budgetCheck`/`images`, `searchIntent`, `suggestions`, `conversationId`) with shared schemas and reusable error responses; a unit test reads `routes/api.ts` and fails when a routed endpoint is missing from `swagger.json` or `docs/API.md`.
- **Logging rule enforced (issue #242)**: the remaining `console.*` calls in server source were replaced by `logger` (or `process.stderr` inside the Seq transport error handler, where logging would recurse); the logger no longer imports config, removing the config/logger cycle so `config/index.ts` can log a swagger load failure through Winston.
- **Dead code removed (issue #238)**: dropped the unused `ConfigSchema`, `OllamaStructuredOutputSchema`, `DEFAULT_VALIDATION_OPTIONS`, `langfuseTest.ts`, the private `isCloudModel` helper and the four unused `OllamaService` convenience wrappers (with their tests and interface methods).
- **CI runs each suite once (issue #248)**: removed the duplicate `test:unit`/`test:int` steps; CI now runs lint, `test:coverage` (both vitest suites with thresholds) and e2e. The root `test:int` alias was removed; `test:unit` stays for the pre-push hook.
- **Local latency budget**: `OLLAMA_KEEP_ALIVE` (default `30m`) is sent as `keep_alive` on chat and System One requests, and the server preloads the chat and judge models on startup (`warmUpModels`) so the first search does not pay model-load time. `docs/MODEL_REVIEWS.md` records the measured breakdown (warm pipeline 54.7 s, cold request 128.8 s on a 12 GB RTX 3060) and the 12 GB model recipe.
- **A/B model harness**: `npm run ab:models -w server` runs the real pipeline for a comma-separated model list over the fixed queries in `apps/server/scripts/ab-queries.json`, scores every result with the decision-model judge and writes `docs/ab-models/<timestamp>/report.md` + `results.json`. Metrics and Markdown rendering live in `src/utils/abEvaluation.ts` with unit tests. First candidate for the generative steps: `qwen3.5:4b` (same size class as `ministral-3:3b`); `docs/MODEL_REVIEWS.md` documents the harness.
- **Documentation accuracy (issues #244, #245)**: README aligned with the code — Node ≥ 24.15 (was 18+), Vite 8.x (badge said 6.x), Chakra UI v3, `ollama pull ministral-3:3b`, Swagger UI and dev URLs on port 3001, the non-existent `ui_suggestions` step removed from the orchestration diagram (node and edge), corrected env var name `CAROUSEL_IMAGES_LENGTH`, production start command, vision model note and the `judge` micro-service. `apps/web/AGENTS.md` no longer says Chakra v2 and the composition/design skills it cites now point to `apps/web/.opencode/skills/` where they actually live; the web agent docs under `apps/web/.opencode/agents/` and `ARCHITECTURE.md` are corrected to Chakra UI v3. Same sweep: `CONTRIBUTING.md` (commit-message gate and coverage claims, `.env` path), `SECURITY.md`, `QUICKSTART.md`, `docs/DEPLOYMENT.md` (Node 18 → 24.15, `ministral-3:3b`) and `docs/API.md` (`ui_suggestions` example removed, model name). `.env.example` and `swagger.json` now use `PORT=3001`, matching the Vite dev proxy.
- **Langfuse port and base URL (issue #246)**: `docker-compose.yml` publishes Langfuse on host port 3002 (was 3000, colliding with the server's default port) with `NEXTAUTH_URL` matching, and `apps/server/src/utils/langfuse.ts` defaults `baseUrl` to Langfuse Cloud (`https://cloud.langfuse.com`, as the README documents) instead of the app's own `http://localhost:3000`. `.env.example` documents `LANGFUSE_BASE_URL=http://localhost:3002` for the local stack.
- **Docker and Dependabot hygiene (issue #257)**: added `.dockerignore` (dependencies, build output, coverage, local env files, logs and test artifacts — Markdown is kept because the server loads prompt templates at runtime) and grouped Dependabot minor/patch updates by dependency type in `.github/dependabot.yml`, so a weekly batch arrives as at most two PRs while major bumps stay individual.
- **Commit hooks (issue #249)**: `commit-msg` now checks only the message — a deterministic Conventional Commits format check (blocking) plus an advisory, non-blocking grammar pass through the local model (`COMMIT_MSG_SKIP_AI=1` disables it). Lint and `test:unit` (server + web vitest suites) moved to a new `.husky/pre-push` hook; `test:int`, e2e and coverage stay in CI. The no-op `pre-commit` message was corrected accordingly.
- **Dependency refresh**: consolidated the eleven open Dependabot updates into a single lockfile pass — security fixes for `body-parser` 2.4.0, `proxy-addr` 2.0.8, `source-map-js` 1.2.2, `ip-address` 10.7.5, `undici` 8.12.3 and `morgan` 1.12.1, plus routine bumps `vite` 8.3.4, `jsdom` 30.1.1, `typescript-eslint` 8.70.1, `@types/node` 26.6.3 and `@vitest/coverage-v8` 5.0.2 (which also pulls `vitest` 5.0.2 in the lockfile). `jsdom` and `vitest` pull five semver-major transitive moves of their own (e.g. `html-encoding-sniffer` 7.0.0, `w3c-xmlserializer` 6.0.0), covered by the existing suite.
- **Dependency refresh (batch 2)**: applied four follow-up Dependabot bumps in one lockfile pass — `@types/node` 26.6.6, `concurrently` 10.0.7, `@testing-library/user-event` 14.6.13 and `@testing-library/jest-dom` 8.0.0 (major release; the web test suite passes unchanged, no matcher rewrites needed).
- **`p-queue` 10 migration**: the queue is an `EventTarget` in v10, so `requestQueue` subscribes with `addEventListener` and reads the error from `CustomEvent.detail` instead of `on('error')`.
- **Dependency refresh (batch 5)**: `jsdom` 31.2.0 (major, web test environment — the suite passes unchanged), `vite` 8.4.2, `supertest` 7.3.2, `tsx` 4.23.15 and `react-hot-toast` 2.6.1; also lifted `semver` to 7.8.6 for a newly published ReDoS advisory reached through `nodemon` and `typescript-eslint`. `npm audit` stays at 2 moderate, both `minimatch` through `nodemon`.
- **Dependency refresh (batch 4)**: `vite` 8.4.1, `express` 5.3.0 (runtime), `eslint` 10.16.0, `eslint-plugin-react-refresh` 0.5.8, and the test stack moved to `vitest` 5.1.2 with `@vitest/coverage-v8` 5.1.2 — the coverage package declares a strict `vitest@5.1.2` peer, so the old `~5.0.1` pin could not stay and the two had to move together. `npm audit` goes from 5 to 2 moderate, both `minimatch` reached through `nodemon`.
- **Dependency refresh (batch 3)**: `typescript-eslint` 8.74.0 (clears the `@typescript-eslint`/`minimatch` advisory chain), `inversify` 8.3.0, `dotenv` 18.0.10, `react-dom` 19.3.1 with `@types/react-dom` 19.3.0, and `@datalust/winston-seq` 4.0.0 (major; `SeqTransport` options are unchanged). Also pulled `cross-spawn` 7.1.2 for a freshly published critical advisory (Windows batch-file command injection, dev-only through `eslint`): `npm audit` goes from 11 to 5 moderate.
- **Closed the remaining actionable advisories**: `zod` 4.6.7, `shell-quote` 1.12.0 (the root `overrides` entry was pinned to the vulnerable 1.10.0), `eslint` 10.15.0, `brace-expansion` 5.0.13 and `moment` 2.31.0 — `npm audit` drops from 18 findings (2 critical, 2 high) to 11 moderate, all upstream-blocked (`vitest` ≤ 5.0.2 behind the `~5.0.1` pin, `minimatch` 10.2.6 behind `nodemon` and `typescript-eslint` ≤ 8.72.2).
- **Raised coverage floors**: server Vitest thresholds increased to 93% lines / 90% functions / 84% branches / 93% statements, backed by a broad test-coverage campaign (middleware handlers, request queue, config branches, Ollama service, DI container, graceful shutdown).

### Planned Features
- [ ] Car images integration
- [ ] Price range filters
- [ ] Export comparison to PDF
- [ ] Save favorite searches
- [ ] Search history
- [ ] Support for more languages
- [ ] Dark mode
- [ ] Car availability links (dealerships/used market)
- [ ] Database persistence for conversations

---

## Version History

- **v2.1** (2026-01-22) - Testing framework, architecture refactoring, Chakra v3 migration
- **v2** (2026-01-12) - AI workflow improvements, API enhancements, localization upgrades
- **v1** (2026-01-04) - Initial release with core features