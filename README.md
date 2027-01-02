# CarGPT 🚗

<div align="center">

![CarGPT Logo](apps/web/public/cargpt_logo.png)

**Find your perfect car using AI - describe what you need, not what you think you want!**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D24.15.0-brightgreen)](https://nodejs.org)
[![Ollama](https://img.shields.io/badge/Ollama-0.40.9%2B-blue)](https://ollama.ai)
[![Google Custom Search](https://img.shields.io/badge/Google%20Custom%20Search-Optional-red)](https://programmablesearchengine.google.com/)
[![React](https://img.shields.io/badge/React-19.3-blue)](https://react.dev)
[![Vite](https://img.shields.io/badge/Vite-8.4-646CFF)](https://vitejs.dev)
[![Chakra UI](https://img.shields.io/badge/Chakra%20UI-v3-319795)](https://www.chakra-ui.com)
[![Express](https://img.shields.io/badge/Express-5.3-000000)](https://expressjs.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.1-3178C6)](https://www.typescriptlang.org)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
[![Server Coverage](https://codecov.io/gh/lucapalomba/carGPT/branch/main/graph/badge.svg?flag=server)](https://codecov.io/gh/lucapalomba/carGPT)
[![Web Coverage](https://codecov.io/gh/lucapalomba/carGPT/branch/main/graph/badge.svg?flag=web)](https://codecov.io/gh/lucapalomba/carGPT)

[Features](#features) • [Demo](#demo) • [Installation](#installation) • [Usage](#usage) • [API Docs](docs/API.md) • [Contributing](#contributing)

</div>

---

## 🎯 What is CarGPT?

CarGPT is an **AI-powered car recommendation system** that helps you find the perfect car based on your actual needs - not by searching through endless lists of makes and models.

**Instead of asking** "What do you know about a BMW 3 Series?"

**CarGPT asks** "What do you need from a car?" and then suggests the best options for you, tailoring results to your **local market** and **preferred language**.

### The Problem

Shopping for a car is overwhelming:
- 🤯 Too many models to choose from
- 📊 Hard to compare features objectively  
- ❓ Don't know which models fit your needs
- 💸 Difficult to find best value for money

### The Solution

CarGPT uses AI to:
1. **Understand** your needs in natural language
2. **Analyze** the entire car market
3. **Suggest** 3 personalized recommendations

### 💡 Project Philosophy

This project was born as an exercise to explore how modern AI tools can create dynamic user interfaces. Instead of a traditional static table filled with potentially irrelevant data, the goal is to provide a conversational experience that adapts specifically to the user's prompt and needs.

### 🤖 AI-Driven Development

As the project and the global AI landscape have evolved, so has the developer's tooling. This repository is developed by using multiple AI models simultaneously, each on the tasks it handles best, with a strong preference for running small models locally. Cloud models remain optional for tasks that benefit from extra reasoning or quality.

---

## ✨ Features

### 🤖 AI-Powered Recommendations
- Describe your needs in **plain language**
- Get **3 personalized suggestions** with detailed analysis
- See why each car is recommended for **your** specific case
- **Budget respected by design**: suggestions above your stated budget are automatically filtered out before they reach you (a ~10% tolerance covers used-car market variance); cars without a verifiable price are kept but flagged, never silently hidden


### 🏘️ AI-Powered Image Verification (VLM)
- Uses the local Ollama **decision model** configured in `OLLAMA_MODEL_DECISION_VISION` (default `d3:2b`, multimodal, shared with the judge) through the System One API (`/v1/systemone`): two yes/no questions (does the image show this car? is there overlaid text?) return probabilities compared with the vision thresholds, with no JSON to parse
- **Automatic Filtering**: Removes incorrect car models or low-quality results
- Ensures you only see the cars you are actually looking for
- `d3:2b` (~3 GB) fits a 12 GB GPU; `clef-flash` (~10.6 GB) needs a larger card (see [Local performance](#️-local-performance-under-2-minutes))

### ⚛️ Modern Tech Stack
-   **Frontend**: React 19 + TypeScript 7 + Vite 8
-   **Styling**: Chakra UI v3 for a premium, accessible, and composable UI
-   **Backend**: Node.js 24 + Express 5 + TypeScript 7
-   **API contract**: Shared Zod 4 schemas in `@cargpt/shared`
-   **Monorepo**: Clean workspace management with NPM Workspaces

### 🏠 Local-First Car Search (small models, no frontier model required)
- CarGPT is built to run **locally on an ordinary machine** with **small models you install yourself** (`ollama pull`), without depending on large frontier models: for example the local recipe uses `ministral-3:3b` (~3 GB) for the generative steps and `d3:2b` (~3 GB) shared by the judge and image verification, keeping a full search around a minute on a 12 GB GPU thanks to model warm-up and `keep_alive`.
- **Local-first by design** - the base model is just a setting (`OLLAMA_MODEL`): with a local model the core analysis and **image vision verification** run entirely on your computer and nothing leaves it. Ollama Cloud (`gpt-oss:120b-cloud`) is only an optional quality/speed upgrade, never a requirement.
- **Google Images Integration**: Fetches real car photos via Google Custom Search API (optional; skipped when `GOOGLE_CX` is not configured)
- **No registration** required

---

## 🎬 Demo

### 1. Describe Your Needs

```
I need a family car with space for 5 people and a large trunk 
for at least 3 suitcases. I'll use it for daily commutes (40km) 
and weekend trips. Budget: max €30,000. Good fuel economy and 
reliability are important.
```

### 2. Get Personalized Suggestions

The AI analyzes your needs and suggests 3 ideal cars:
- **Skoda Octavia Wagon** - Best for space and reliability
- **Peugeot 5008** - Best for versatility and tech
- **Renault Scenic** - Best value for money

---

## 🚀 Quick Start

### Prerequisites

- **Node.js 24.15+** ([Download](https://nodejs.org)) — `engines.node` is `>=24.15.0`, `.nvmrc` / `.node-version` pin 24.21.0 and `.npmrc` enables `engine-strict`
- **Ollama** 0.40.9+ ([Download](https://ollama.ai)) — required for the local decision models (System One API, `d3:2b`)

### Installation

```bash
# 1. Install Ollama
# Windows: https://ollama.ai/download
# macOS: brew install ollama
# Linux: curl -fsSL https://ollama.ai/install.sh | sh

# 2. Sign in to Ollama Cloud — the default base model is gpt-oss:120b-cloud
ollama signin
# For a 100% local setup instead, pull a local chat model and set
# OLLAMA_MODEL=ministral-3:3b in apps/server/.env:
# ollama pull ministral-3:3b

# Local decision models (System One API): d3:2b (~3 GB, multimodal) is shared
# by the judge and image verification so a single model fits a 12 GB GPU
ollama pull d3:2b
# On larger GPUs you can split them with dedicated models:
# ollama pull clef-flash  # vision verification (~10.6 GB)
# ollama pull nimble      # judge rubric (~9.5 GB)

# 3. Start Ollama (keep this running!)
ollama serve

# 4. In a new terminal, clone and setup CarGPT
git clone https://github.com/lucapalomba/CarGPT.git
cd CarGPT
npm install

# 5. Create config file (optional: add GOOGLE_API_KEY and GOOGLE_CX to enable car images)
cp apps/server/.env.example apps/server/.env
# Edit apps/server/.env and add GOOGLE_API_KEY and GOOGLE_CX if you want car images

# 6. Start the applications
# Development: starts both web and server with Swagger UI enabled
npm run dev

# Production: build and start (Swagger UI is disabled)
# Build the server, then set APP_ENV=production (or NODE_ENV=production) and ALLOWED_ORIGINS in apps/server/.env
# npm run build -w server && npm run start -w server

# 7. Open your browser
# Visit Frontend: http://localhost:5173
# Visit Backend API: http://localhost:3001

# 8. (Optional) View API Documentation
# Visit: http://localhost:3001/api-docs
```

### 🗂️ Enable the Car Catalog (grounded models and prices)

CarGPT can ground suggestions in a local SQLite catalog of **8,747 models · 450 makes** with used/new price bands from open datasets. The database is generated locally and not committed:

```bash
# From the repository root: downloads ~200 MB of pinned sources, builds the JSON catalog
# and loads apps/server/data/catalog/catalog.sqlite (~10-15 s after the download)
npm run catalog:all
```

Then check `apps/server/.env`:

```bash
CATALOG_MODE=tool          # default: the suggestion model calls the search_catalog tool
# CATALOG_MODE=prompt      # alternative: inject catalog candidates into the suggestion prompt
# CATALOG_MODE=off         # disable the catalog and use LLM knowledge only (baseline)
# CATALOG_DB_PATH=         # optional override; defaults to apps/server/data/catalog/catalog.sqlite
```

`apps/server/.env.example` already ships `CATALOG_MODE=tool` (unknown values also fall back to `tool`), but an existing local `.env` may still set `CATALOG_MODE=off`: change it and restart the server. Restart after running `catalog:all` too if the server was already running: the database is opened lazily once and the handle (including a failed open) is cached for the process lifetime. If `catalog.sqlite` is missing, the server logs a message and degrades gracefully to the model's own knowledge (behaves like `off`). See [`apps/server/data/catalog/README.md`](apps/server/data/catalog/README.md) for schema, sources, licences and the catalog A/B harness.

### 🛠️ Advanced Configuration

You can fine-tune the AI's behavior by modifying the `.env` file:

| Variable | Description | Default |
|----------|-------------|---------|
| `VISION_MODEL_CONFIDENCE_THRESHOLD` | Min confidence (0-1) to accept a car match | `0.8` |
| `VISION_TEXT_CONFIDENCE_THRESHOLD` | Max confidence (0-1) allowed for text/overlays | `0.2` |
| `JUDGE_MIN_SCORE` | Minimum quality score (0-100) for the judge to pass a result | `70` |
| `JUDGE_MAX_REEVALUATIONS` | How many times the pipeline may be re-run when the judge requests improvements (`0` disables) | `1` |
| `CAROUSEL_IMAGES_LENGTH` | Number of images to verify/show per car (max 10) | `1` |
| `LANGFUSE_PUBLIC_KEY` | Public key for Langfuse tracing | `your-pk` |
| `LANGFUSE_SECRET_KEY` | Secret key for Langfuse tracing | `your-sk` |
| `LANGFUSE_BASE_URL` | Langfuse host (code default is Cloud; `.env.example` sets the local docker-compose instance on port 3002) | `https://cloud.langfuse.com` |
| `AI_RETRY_COUNT` | Number of retries for AI processing steps | `2` |
| `OLLAMA_MODEL` | Base model for the generative steps (intent, suggestions, elaboration, translation) | `gpt-oss:120b-cloud` |
| `OLLAMA_MODEL_TRANSLATION` / `_SUGGESTION` / `_INTENT` / `_ELABORATION` / `_VISION` | Optional per-step model overrides | `OLLAMA_MODEL` |
| `OLLAMA_OPTIONS` | JSON options sent to Ollama for generative calls | `{"temperature": 0, "num_predict": 100000, "top_p": 1, "top_k": 5}` |
| `MAX_INTERESTING_PROPERTIES_COUNT` | Max "interesting properties" requested by the intent step (1-10) | `10` |
| `OLLAMA_KEEP_ALIVE` | How long Ollama keeps a model loaded between requests (`30m`, `-1` = forever) | `30m` |
| `OLLAMA_MODEL_DECISION_JUDGE` | Local decision model for the judge rubric | `d3:2b` |
| `OLLAMA_MODEL_DECISION_VISION` | Local multimodal decision model for image verification | `d3:2b` |
| `CATALOG_MODE` | Car catalog usage: `off` disables it, `prompt` injects candidates into the suggestion prompt, `tool` exposes the `search_catalog` tool to the model | `tool` |
| `CATALOG_DB_PATH` | Optional override for the SQLite catalog path | `apps/server/data/catalog/catalog.sqlite` |

### ⏱️ Local performance (under 2 minutes)

The server keeps models warm (`OLLAMA_KEEP_ALIVE`, sent on every chat and System One request) and preloads the base chat model and the judge decision model at startup (`warmUpModels`), so after the first load a search does not pay the model-load time.

Measured on a 12 GB GPU (RTX 3060):

- **`gpt-oss:120b-cloud` base + shared `d3:2b` judge/vision, 1 image per car: ~18 s** — vision checks ~0.3–0.5 s per image, judge ~2 s.
- **Fully local base (`ministral-3:3b`) + `d3:2b`, images disabled: ~1 minute warm** — intent 2.8 s, suggestion 7.7 s, elaboration 18.9 s, translation 21.7 s, judge ~3 s.
- **Cold request**: ~43 s to load `d3:2b` (3.2 GB) and ~74 s to load `ministral-3:3b` from a slow disk; warm-up and `keep_alive` avoid this after startup.

On 12 GB of VRAM the base model, the judge and the vision decision model cannot all be large: `clef-flash` (~10.6 GB, 16 GB loaded) or `nimble` (9.5 GB) beside a local chat model force minute-long swaps. The shared `d3:2b` (~3 GB, 100% GPU) fits together with the base model and does both jobs. Recommended setup:

```bash
OLLAMA_KEEP_ALIVE=30m
OLLAMA_MODEL_DECISION_JUDGE=d3:2b
OLLAMA_MODEL_DECISION_VISION=d3:2b
OLLAMA_OPTIONS={"temperature": 0, "num_predict": 100000, "top_p": 1, "top_k": 5, "num_ctx": 8192}
```

If image verification runs locally, keep `CAROUSEL_IMAGES_LENGTH` small (each image is a model call).

That's it! 🎉

---

## 📖 Usage Examples

### Example 1: Family Car
```
Looking for a reliable family car with:
- Space for 2 adults and 2 kids
- Large trunk (3 suitcases minimum)
- Good safety ratings
- Economical for daily 50km commute
- Budget: €25,000-35,000
```

**Result**: Skoda Octavia Wagon, Peugeot 5008, VW Golf Variant

### Example 2: City Commuter
```
Need a compact car for city driving:
- Easy to park
- Low fuel consumption
- Nimble in traffic
- Budget-friendly (under €20k)
- Hybrid preferred
```

**Result**: Toyota Yaris Hybrid, Fiat 500, Honda Jazz

### Example 3: Adventure SUV
```
Looking for a robust SUV for outdoor adventures:
- 4x4 capability
- Good ground clearance
- Reliable in tough conditions
- Can handle dirt roads and snow
- Budget: up to €40,000
```

**Result**: Dacia Duster, Suzuki Vitara, Subaru Forester

---

## 🏗️ Architecture

CarGPT follows a modern **Monorepo** architecture using **NPM Workspaces**.

### AI Orchestration Flow

```mermaid
flowchart TD
    User([User Request]) --> Router{Endpoint?}
    
    subgraph "Resilient AI Orchestration (aiService)"
        direction TB
        Router -->|/find-cars| Intent["Determine Intent<br/>(LLM: search_intent)"]
        
        %% Explicit Retry Example for the first step
        Intent --> IntentRetry{Error?}
        IntentRetry -- "Yes (Attempts < 3)" --> Intent
        IntentRetry -- "No / Success" --> Suggestions
        
        Router -->|/refine-search| Refine[Context & History]
        Refine --> Intent
        
        Suggestions["Generate Suggestions<br/>(LLM: car_suggestions)"]
        
        subgraph "Elaboration Phase (Parallel + Retries)"
            Suggestions --> Elab1["Elaborate Car 1"]
            Suggestions --> Elab2["Elaborate Car 2"]
            Suggestions --> Elab3["Elaborate Car 3"]
        end
        
        Elab1 & Elab2 & Elab3 --> PrepareTrans[Prepare Intermediate Result]
        
        subgraph "Translation & Validation Phase (with Retries)"
            PrepareTrans --> TransAnalysis["Translate Analysis"]
            PrepareTrans --> TransCars
            
            subgraph "Parallel Car Translation"
                TransCars[Map Cars] --> TC1["Translate Car 1"]
                TransCars --> TC2["Translate Car 2"]
                TransCars --> TC3["Translate Car 3"]
                
                TC1 & TC2 & TC3 --> Val{"Validate<br/>Structure"}
                Val -->|Valid| OK[Use Translated]
                Val -->|Invalid| Fallback[Use Original]
            end
        end
        
        OK & Fallback --> ImageSearch["Image Search & Enrichment<br/>(with Retries)"]
        
        subgraph "Visual Verification Phase"
            ImageSearch --> Verify[Verify Images]
            Verify --> Vision1["Check Image 1"]
            Verify --> Vision2["Check Image 2"]
            
            Vision1 & Vision2 --> Keep{"Confidence > Threshold?"}
            Keep -->|Yes| KeepImg[Keep]
            Keep -->|No| DropImg[Discard]
        end

        subgraph "Quality Assurance"
            TransAnalysis & KeepImg --> Judge["Self-Reflection / Judge<br/>(decision model)"]
        end
        
        %% Retry Logic Styling
        style Intent stroke:#f66,stroke-width:2px,stroke-dasharray: 5 5
        style Suggestions stroke:#f66,stroke-width:2px,stroke-dasharray: 5 5
        style Elab1 stroke:#f66,stroke-width:2px,stroke-dasharray: 5 5
        style Elab2 stroke:#f66,stroke-width:2px,stroke-dasharray: 5 5
        style Elab3 stroke:#f66,stroke-width:2px,stroke-dasharray: 5 5
        style TransAnalysis stroke:#f66,stroke-width:2px,stroke-dasharray: 5 5
        style TC1 stroke:#f66,stroke-width:2px,stroke-dasharray: 5 5
        style TC2 stroke:#f66,stroke-width:2px,stroke-dasharray: 5 5
        style TC3 stroke:#f66,stroke-width:2px,stroke-dasharray: 5 5
        style ImageSearch stroke:#f66,stroke-width:2px,stroke-dasharray: 5 5
        style IntentRetry fill:#fff,stroke-dasharray: 5 5
    end
    
    Judge --> FinalResponse([Final JSON Response])
```

- **Frontend (`apps/web`)**: React 19, TypeScript 7, Vite 8, Chakra UI v3
- **Backend (`apps/server`)**: Node.js 24, Express 5, TypeScript 7, MVC + Service Layer. AI logic is split into specialized micro-services (`intent`, `suggestion`, `elaboration`, `translation`, `enrichment`, `judge`).
- **Decision models**: the vision filter and the judge call local Ollama decision models through the System One API (`POST /v1/systemone`), returning typed probabilities instead of generated JSON. By default both use the same multimodal `d3:2b` (~3 GB) via `OLLAMA_MODEL_DECISION_VISION` and `OLLAMA_MODEL_DECISION_JUDGE`; on larger GPUs they can be split (e.g. `clef-flash` for vision, `nimble` for the judge). See [Local performance](#️-local-performance-under-2-minutes).
- **Logging**: Centralized structured logging with Winston + Seq for real-time log analysis.
- **Observability**: **Langfuse** integration for tracing LLM chains, latency, and costs (token usage).
- **Monorepo**: Centralized management via root `package.json`

For a deep dive into the system design, see [**ARCHITECTURE.md**](ARCHITECTURE.md).

---

## 📚 Documentation

- [**API Documentation**](docs/API.md) - Complete API reference
- [**Architecture**](ARCHITECTURE.md) - System design and data flow
- [**Quick Start**](QUICKSTART.md) - 5-minute setup guide
- [**Swagger UI**](http://localhost:3001/api-docs) - Interactive UI (Development mode only, `PORT` from `apps/server/.env`; the code default is 3000)
- [**Logging Guide**](apps/server/LOGGING.md) - Structured logging & LLM prompt tracking
- [**Rate Limiting**](docs/RATE_LIMITING.md) - API limits, queue settings and error payloads
- [**Model Reviews**](docs/MODEL_REVIEWS.md) - Model benchmarks and A/B testing
- [**Car Catalog**](apps/server/data/catalog/README.md) - Local SQLite catalog: build, schema, sources, licences and A/B harness
- [Deployment Guide](docs/DEPLOYMENT.md) - Production deployment instructions
- [Contributing Guide](CONTRIBUTING.md) - How to contribute
- [Changelog](CHANGELOG.md) - Version history
- [Security Policy](SECURITY.md) - Security guidelines

---

## 🧪 Testing

CarGPT maintains a comprehensive automated testing suite to ensure reliability and performance.

### Test Suites
- **Unit Tests**: Isolated logic testing for services and utilities.
- **Integration Tests**: End-to-end API lifecycle testing using Supertest.
- **E2E Tests**: Real browser automation for critical user flows using Playwright.

### Running Tests
```bash
# Run the vitest suites (shared contract + server + web, API endpoint tests included)
npm run test

# Run individual suites
npm run test:unit
npm run test:e2e

# Generate detailed coverage reports (same vitest suites, with thresholds)
npm run test:coverage
```

---

## 🤝 Contributing

We love contributions! See [CONTRIBUTING.md](CONTRIBUTING.md) for details.

### Quick Contribution Guide

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'feat: add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

### Areas We Need Help

- 🐛 Bug fixes and testing
- 🎨 UI/UX improvements
- 🌍 Translations (fully automated via browser language detection)
- 📝 Documentation improvements
- ✨ New features (see [issues](https://github.com/lucapalomba/CarGPT/issues))

---

## 🧠 Why `gpt-oss:120b-cloud` as the base model?

The generative steps of the pipeline (intent, suggestions, elaboration, translation) run on **`gpt-oss:120b-cloud`** through the local Ollama server (`OLLAMA_MODEL=gpt-oss:120b-cloud`), while the judge and image verification share one small local multimodal decision model (`d3:2b`, configured with `OLLAMA_MODEL_DECISION_JUDGE=d3:2b` and `OLLAMA_MODEL_DECISION_VISION=d3:2b`).

### How it was chosen

We compared candidates end-to-end on the real pipeline with the fixed query set in `apps/server/scripts/ab-queries.json` (family car on a budget in Italian, sports car in English, city EV, first car; judge `tev1:0.8b`):

| Model | Where it runs | Full search | Result quality |
| :--- | :--- | ---: | :--- |
| **`gpt-oss:120b-cloud`** (chosen) | Ollama Cloud | **9–27 s** | Right categories and real specs: Octavia / Corolla Touring Sports / Jogger for a spacious family car, Zoe / ID.3 / Leaf for an EV, Panda / Sandero / Yaris for a first car; good Italian |
| `ministral-3:3b` | local (3 GB) | 55 s warm, 129 s cold on a 12 GB GPU | Correct structure, weaker content: small hatchbacks offered as "spacious family" cars, some engine/trim names invented |
| `qwen3.5:4b` | local (3.3 GB) | ~112 s | Worse A/B choices: Polo / Yaris / Panda for a family car with a big boot |
| `glm-5.3-flash:cloud`, `gemma4:cloud` | Ollama Cloud | 8–15 s | Good alternatives; `gpt-oss:120b-cloud` gave the most consistent car choices and Italian across the query set |

Also considered and rejected: a community "Claude-OSS" model (20.9B, 14 GB, a `gpt-oss` derivative — not Anthropic's Claude and not available on Ollama Cloud), and running the vision decision model (`clef-flash`, ~10.6 GB) locally next to a chat model on a 12 GB GPU.

### Why it wins for CarGPT

- **Quality where it matters**: the generative steps decide *which cars* are suggested; the 120B cloud model gets category, body style and powertrain right where the 3B local model hallucinates trims and recommends the wrong segment.
- **Speed**: a complete search takes 9–27 s (vs 55 s warm / 129 s cold locally), comfortably inside the 2-minute budget.
- **Low cost, no VRAM**: Ollama Cloud bills per token and a search is only a few thousand tokens; the dev machine spends **zero VRAM** on the chat model, leaving the 12 GB GPU free for the small local judge. Running a model of comparable quality locally would need a much bigger GPU.
- **One knob**: `OLLAMA_MODEL` in `.env` selects the base model — setting it to `ministral-3:3b` restores the fully local setup with no code change.

### Limits to keep in mind

- Requires a signed-in Ollama account (`ollama signin`) and an Internet connection; beyond the free allowance, Ollama Cloud usage is paid per token.
- Ollama Cloud does not officially support structured outputs: the pipeline relies on JSON instructions in the prompts, adds the cloud compatibility user turn, and still validates every reply with Zod (with retries).
- Cloud models can be retired by the provider (for example `qwen3.5:cloud` was retired in September 2026); if that happens, change `OLLAMA_MODEL`.
- The `sporty-weekend-en` test query drifts to US-market wording and quotes dollars; the local judge checks structure, requirements and budget but not fine factual accuracy (the tiny `tev1:0.8b` scored plausible answers 77–81; `d3:2b` is more responsive to content errors).

### Local decision models: why `d3:2b`

The judge and image verification use one local multimodal decision model, `d3:2b` (3.2 GB, 4K context). It was picked after benchmarking local decision models on five real car photos (three matches, two wrong cars) and on a good and a deliberately wrong search response (rubric score plus yes/no checks):

| Model | Size | Vision (5 cases) | Judge: good response | Judge: wrong response (Porsche 911 at €185k for a €25k family-car request) |
| :--- | ---: | :--- | :--- | :--- |
| **`d3:2b`** (chosen) | 3.2 GB | **5/5** | PASS 84 | **FAIL 57** (analysis 0.18, structure 0.57) |
| `d1:3b` (Liquid AI) | 3.7 GB | 2/5 — rejects wrong cars but also rejects correct ones | PASS 75 | FAIL 33 |
| `d1-omni:600m` | 850 MB | 2/5 — accepts wrong cars with 0.93–0.96 | FAIL (false negative) | PASS 75 |
| `tev1:0.8b` | 833 MB | — (text only) | PASS 78 | FAIL only on budget (requirements 0.98) |
| `clef:cloud` | Cloud, paid | 5/5 | FAIL (analysis 0.38) | FAIL 8 |
| `clef-flash` | ~10.6 GB (16 GB loaded) | 4/5 | — | — (~75 s per photo on 12 GB, spills to CPU) |

`d3:2b` was the only local model that verified all five photos correctly and clearly separated a good answer from a wrong one while fitting a 12 GB GPU next to the base model. Larger or newer candidates (`d3.1-nano` 2.6 GB, `pplx-decider-flash` 5.6 GB, `kev` 4B/9B) were not part of this run.

Limits: `d3:2b` has a 4,096-token context, so keep the judge state compact (3 cars with 10 properties fits); it is stricter than Clef on web photos (some correct matches score 0.68–0.74, just below the 0.8 threshold — lower `VISION_MODEL_CONFIDENCE_THRESHOLD` to ~0.7 if too many good images are rejected).

---

## 💡 Why Ollama (local or Cloud)?

| Feature | Hosted LLM APIs | CarGPT (Ollama) |
|---------|----------------|-----------------|
| Cost | $0.05-0.20/query | **Free locally, pay-per-token on Ollama Cloud** |
| Privacy | Cloud processing | **Local option (100% offline); cloud base sends prompts only to Ollama** |
| Rate Limits | Limited | **Unlimited locally** |
| Internet Required | Yes | **Only for `:cloud` models** |
| Setup | API keys, billing | One command (`ollama signin` for cloud, `ollama pull` for local) |

---

## 🐛 Troubleshooting

### "Cannot connect to Ollama"
```bash
# Make sure Ollama is running
ollama serve
```

### "Catalog database not found" / suggestions ignore the catalog
```bash
# Build the local catalog database from the repository root
npm run catalog:all

# Enable it in apps/server/.env (tool is the default; off disables it)
# CATALOG_MODE=tool
```
Restart the server after building the database or changing `.env` (the database handle, including a failed open, is cached for the process lifetime). If `catalog.sqlite` is missing the app still works and falls back to the model's own knowledge (the `Catalog database not found` message only appears when `CATALOG_MODE` is `tool` or `prompt`).

### "Model ministral-3:3b not found"
```bash
# Only needed for the fully local setup (OLLAMA_MODEL=ministral-3:3b).
# The default base model gpt-oss:120b-cloud needs `ollama signin` instead.
ollama pull ministral-3:3b
```

### Responses are slow
- A warm search takes ~18 s with the cloud base and ~1 minute fully local on a 12 GB GPU; a cold model load adds ~40–75 s. Keep the models loaded with `OLLAMA_KEEP_ALIVE=30m` — the server also preloads the chat and judge models at startup.
- Do not keep a 9–10 GB decision model loaded beside a base model on 12 GB VRAM: model swaps cost minutes. Use the shared `d3:2b` (`OLLAMA_MODEL_DECISION_JUDGE=d3:2b`, `OLLAMA_MODEL_DECISION_VISION=d3:2b`, see [Local performance](#️-local-performance-under-2-minutes)).
- If you have an NVIDIA GPU, it will be used automatically; model load time on a slow disk can dominate the first request.

### More issues?
Check our [Issues page](https://github.com/lucapalomba/CarGPT/issues) or open a new one!

---

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

---

## 🙏 Acknowledgments

- **Ollama team** for making local and cloud LLMs accessible
- **OpenAI** for the open-weight gpt-oss model
- **Mistral AI** for the Ministral local fallback model
- **Contributors** who make this project better

---

## 📧 Contact

- **GitHub Issues**: [Report bugs or request features](https://github.com/lucapalomba/CarGPT/issues)
- **Discussions**: [Ask questions or share ideas](https://github.com/lucapalomba/CarGPT/discussions)

---

<div align="center">

**Made with ❤️ for car enthusiasts who want AI-powered help finding their perfect ride**

⭐ Star this repo if you find it useful!

[Report Bug](https://github.com/lucapalomba/CarGPT/issues) • [Request Feature](https://github.com/lucapalomba/CarGPT/issues) • [Documentation](docs/)

</div>
