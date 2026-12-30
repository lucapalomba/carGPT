# CarGPT Architecture Documentation 🏗️

This document describes the architectural structure of the CarGPT backend, which follows the **Model-View-Controller (MVC)** and **Service Layer** patterns.

## 📐 Overview

CarGPT has transitioned to a powerful **Monorepo** architecture to separate concerns between the modern **React Frontend** and the **Express Backend**.

---

## 📂 Directory Structure

```text
/
├── apps/
│   ├── web/                # React Frontend (Vite + TS + Chakra UI)
│   │   ├── src/
│   │   │   ├── components/  # Reusable UI components
│   │   │   ├── App.tsx      # Main application logic
│   │   │   └── main.tsx     # React entry point
│   │   └── vite.config.ts  # Frontend build & proxy config
│   └── server/             # Express Backend (TypeScript + MVC + Services)
│       ├── server.ts       # API entry point (middleware, DI, startup)
│       ├── swagger.json    # OpenAPI document served at /api-docs in dev
│       ├── src/
│       │   ├── config/      # Environment config, CORS, swagger loader
│       │   ├── container/   # Inversify DI bindings and interfaces
│       │   ├── controllers/ # Request handlers (.ts)
│       │   ├── middleware/  # Session, rate limiting, request queue, errors
│       │   ├── routes/      # API route definitions (.ts)
│       │   ├── services/    # Orchestrator, integrations & business logic
│       │   │   └── ai/      # Pipeline step services (intent, suggestions, ...)
│       │   └── utils/       # Zod schemas, budget, links, asset paths
│       └── prompt-templates/ # LLM prompt definitions
├── packages/
│   └── shared/             # API contract: Zod schemas + inferred TS types (@cargpt/shared)
├── package.json            # Root configuration (Workspaces + Parallel Dev)
└── .node-version           # Repository-wide Node version (v24.21.0)
```

---

## 🔄 Data Flow

1.  **Request**: The browser sends an HTTP request (e.g., `POST /api/find-cars`) with an `Accept-Language` header and optional `X-Session-Id`.
2.  **Entry Point**: `server.ts` runs the core middleware stack (helmet, `sessionIdMiddleware`, request id, request/response logging, CORS, JSON body parsing) and delegates to the `/api` router.
3.  **Router**: `apps/server/src/routes/api.ts` serves `carsController.getSearchProgress` (`GET /api/search-progress`, dedicated limiter, exempt from slow-down), then applies the rate limiters, the Ollama request queue and the slow-down middleware for `carsController.findCars`, `carsController.refineSearch`, `carsController.resetConversation` (`POST /api/reset-conversation`) or `healthController.checkHealth` (`GET /api/health`). Each pipeline stage in `AIService` reports progress snapshots (`utils/searchProgress.ts`) that the web loading screen polls every ~700 ms.
4.  **Controller**: `carsController` validates the body with the Zod request schemas, reads `req.sessionID` and `Accept-Language`, and fetches the `ConversationService` and `AIService` from the Inversify container. It does not call the LLM directly.
5.  **AIService (Orchestrator)**: `findCarsWithImages` and `refineCarsWithImages` run the same ordered pipeline, wrapping AI steps in `withRetry`:
    1.  **Intent** (`IntentService.determineSearchIntent`): extracts structured constraints and maps the market.
    2.  **Suggestion** (`SuggestionService.getCarSuggestions`): proposes real-world cars, using catalog candidates by default (`CATALOG_MODE=tool`; `off` disables, `prompt` pre-injects candidates).
    3.  **Elaboration** (`ElaborationService.elaborateCars`): enriches each car with technical specs and formatted properties.
    4.  **Budget enforcement** (`filterCarsWithinBudget`, `attachBudgetCheck`): deterministically drops cars over budget and flags unknown prices.
    5.  **Translation** (`TranslationService.translateResults`): localizes text while preserving identity fields (`make`, `model`, `year`).
    6.  **Search links** (`attachSearchLinksToCars`): adds deterministic marketplace links (`search_links`).
    7.  **Image enrichment** (`EnrichmentService.enrichCarsWithImages`): calls `ImageSearchService` (Google CSE) and verifies images with the vision decision model.
    8.  **Judge** (`JudgeService.evaluateResponse`): scores the response with the local decision model; a failed result may be re-run with improvement notes up to `JUDGE_MAX_REEVALUATIONS` times.
6.  **Conversation**: the controller appends the request/result pair to the `ConversationService` history for the session.
7.  **Response**: the controller returns `{ success, conversationId, ...result }`; errors are normalized by the error middleware.
8.  **Observability**: `AIService` owns the Langfuse trace for the request and each step service records a span (see below).

---

## 🔍 Observability (Langfuse)

CarGPT uses **Langfuse** for end-to-end tracing of AI operations:
- **Traces**: created by `AIService` — `search_cars_API` for find-cars and `refine_cars_API` for refine-search — with `sessionId`, model and environment metadata.
- **Spans**: e.g. `determine_search_intent`, `get_car_suggestions`, `elaborate_cars_parallel`, `translate_results`, `translate_analysis`, `enrich_with_images`, `filter_images_vision` and `verify_image_vision` (from `OllamaService`).
- **Generations**: `OllamaService` records input/output and token usage for each structured LLM call, including the judge decision call as `judge_evaluation`.
- **Scores**: the judge records a `judge-score` (0–1) with the verdict comment, and the final trace carries judge/budget metadata and `JUDGE_PASSED` / `JUDGE_FAILED` tags.
- **Flushing**: buffered traces are flushed once during graceful shutdown (`flushLangfuse`).

---

## 💻 Frontend Architecture (apps/web)

The frontend is a modern **Single Page Application (SPA)**:
- **React 19**: Modern UI library with Functional Components and Hooks.
- **Chakra UI v3**: Simple, modular and accessible component library that gives you the building blocks you need to build your React applications.
- **Vite**: Ultra-fast build tool and dev server.
- **TypeScript**: Ensuring type safety across components and API interactions.

### Component Logic
- **`App.tsx`**: Manages the global state (cars, history, views) with the shared app shell (`AppHeader`) and confirmation modal (`NewSearchDialog`).
- **`InitialForm.tsx`**: Handles requirements input and example scenario cards.
- **`LoadingView.tsx`**: Renders live search/refinement progress (stage steps, progress bar, elapsed time and server details).
- **`ResultsContainer.tsx`**: Orchestrates the analysis/refine card, car cards (`CarCard`, `RefinedCarCard`) and history.
- **`ComparisonTable.tsx`**: Renders dynamic technical-specification comparisons with filter chips derived from searched properties.
- **`RichText.tsx`**: Renders inline markdown bold markers safely as `<strong>`.
- **`useCarSearch.ts`**: Owns search/refine/cancel/reset state, polls `GET /api/search-progress`, and keeps the final loading step visible for 2 seconds.

---

## ⚙️ Backend Architecture (apps/server)

The backend is built with **TypeScript** and follows the **MVC** and **Service Layer** patterns, with all services wired through the Inversify container in `src/container/`:
- **`AIService`** (`services/aiService.ts`): Pipeline orchestrator used by the controllers; runs the intent → suggestion → elaboration → budget → translation → search links → enrichment → judge flow and owns the Langfuse trace.
- **Step services** (`services/ai/`): `IntentService`, `SuggestionService`, `ElaborationService`, `TranslationService`, `EnrichmentService` and `JudgeService`, each handling one pipeline step (prompt templates where applicable, Zod schemas for structured LLM outputs).
- **`OllamaService`** (`services/ollamaService.ts`): Handles LLM communication (structured outputs, decision models, request pool/queue) and executes **Vision-Language Model (VLM)** checks that verify images match the requested car.
- **`ImageSearchService`** (`services/imageSearchService.ts`): Google Custom Search image lookup used by `EnrichmentService` (can be disabled with `CAROUSEL_IMAGES_LENGTH=0`).
- **`PromptService`** (`services/promptService.ts`): Loads Markdown prompt templates from `prompt-templates/`, resolved from the module location so the server can be started from any working directory. Reusable fragments (like `json-guard.md`) are composed into task templates.
- **`ConversationService`** (`services/conversationService.ts`): In-memory per-session conversation history and cleanup.
- **`CatalogService`** (`services/catalogService.ts`): SQLite car catalog used by the suggestion step when `CATALOG_MODE` is `prompt` or `tool` (default `tool`; `off` disables it).
- **Asset paths** (`utils/assetPaths.ts`): Resolves `swagger.json`, `prompt-templates/`, the server `.env` and the default catalog DB path from `import.meta.url` instead of `process.cwd()`.

---

## ⚡ Execution Mode

To optimize performance, especially when using smaller, local LLMs, the application supports two execution modes for concurrent operations:

1.  **Parallel Execution (Default)**: Multiple promises (e.g., API calls to the LLM for enriching car data) are executed in parallel using `Promise.all`. This is generally faster when the underlying services can handle concurrent requests efficiently.

2.  **Sequential Execution**: By setting the `SEQUENTIAL_PROMISE_EXECUTION=true` environment variable, all concurrent promise-based operations will be executed sequentially. This mode can be more precise and even faster with smaller local LLMs, as it prevents resource contention and allows the model to process one request at a time with full focus. This is particularly useful for debugging and for environments with limited resources.

---

### 🛡️ Resilience and Retries

To improve robustness against transient failures (network issues, LLM timeouts, or resource contention), **`AIService`** implements a **retry system** for its core processing steps:

- **Steps covered**: Intent extraction, car suggestions, car elaboration, translation, and image enrichment.
- **Mechanism**: Each step is wrapped in a `withRetry` helper that attempts the operation multiple times before failing.
- **Configuration**: The number of retries is controlled by the `AI_RETRY_COUNT` environment variable (default: 2 retries, total 3 attempts).
- **Graceful Failure**: If all attempts fail, the error is logged and propagated to the user.

---

## ✅ Best Practices Implemented

-   **Separation of Concerns**: Business logic is separated from HTTP handling.
-   **Lean Entry Point**: `server.ts` is approximately 100 lines and focuses solely on initialization.
-   **TypeScript-First**: Ensuring type safety across all controllers, services, and models.
-   **JSDoc Documentation**: All exported functions and methods are documented for better IDE support and developer experience.
-   **Centralized Config**: No hardcoded secrets or environment dependencies outside `src/config/`.
-   **Native Localization**: Built-in support for browser language detection and market restriction across all layers.
