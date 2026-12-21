# CarGPT 🚗

<div align="center">

![CarGPT Logo](apps/web/public/cargpt_logo.png)

**Find your perfect car using AI - describe what you need, not what you think you want!**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D24.15.0-brightgreen)](https://nodejs.org)
[![Ollama](https://img.shields.io/badge/Ollama-Required-blue)](https://ollama.ai)
[![Google Search API](https://img.shields.io/badge/Google%20Search-API-red)](https://programmablesearchengine.google.com/)
[![React](https://img.shields.io/badge/React-19.0-blue)](https://react.dev)
[![Vite](https://img.shields.io/badge/Vite-8.x-646CFF)](https://vitejs.dev)
[![Chakra UI](https://img.shields.io/badge/Chakra%20UI-v3-319795)](https://www.chakra-ui.com)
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

As the project and the global AI landscape have evolved, so has the developer's awareness of available tooling. This repository is currently developed using a dual-AI asset strategy:
- **Gemini via Antigravity**: Primary agent for architectural planning, orchestration logic, and complex reasoning.
- **OpenCode (BigPickle)**: Used for various specialized development tasks, leveraging the BigPickle model for high-efficiency coding and refinement.

---

## ✨ Features

### 🤖 AI-Powered Recommendations
- Describe your needs in **plain language**
- Get **3 personalized suggestions** with detailed analysis
- See why each car is recommended for **your** specific case
- **Budget respected by design**: suggestions above your stated budget are automatically filtered out before they reach you (a ~10% tolerance covers used-car market variance); cars without a verifiable price are kept but flagged, never silently hidden


### 🏘️ AI-Powered Image Verification (VLM)
- Uses the local Ollama **decision model** configured in `OLLAMA_MODEL_DECISION_VISION` (default `clef-flash`, multimodal) through the System One API (`/v1/systemone`): two yes/no questions (does the image show this car? is there overlaid text?) return probabilities compared with the vision thresholds, with no JSON to parse
- **Automatic Filtering**: Removes incorrect car models or low-quality results
- Ensures you only see the cars you are actually looking for
- Needs enough VRAM to keep the vision model loaded beside the chat model (see [Local performance](#️-local-performance-under-2-minutes)); on a 12 GB GPU use `clef:cloud` or a larger card

### ⚛️ Modern Tech Stack
-   **Frontend**: React 19 + TypeScript + Vite
-   **Styling**: Chakra UI v3 for a premium, accessible, and composable UI
-   **Backend**: Node.js + Express
-   **Monorepo**: Clean workspace management with NPM Workspaces

### 🏠 Local-First Car Search (small models, no frontier model required)
- CarGPT is built to run **locally on an ordinary machine** with **small models you install yourself** (`ollama pull`), without depending on large frontier models: for example the local recipe uses `ministral-3:3b` (~3 GB) for the generative steps and `tev1:0.8b` (<1 GB) for the judge, keeping a full search around a minute on a 12 GB GPU thanks to model warm-up and `keep_alive`.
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

- **Node.js 24.15+** ([Download](https://nodejs.org)) — see `.nvmrc`; `engines.node` is `>=24.15.0` and `.npmrc` enables `engine-strict`
- **Ollama** 0.35.1+ ([Download](https://ollama.ai)) — required for the local decision models (System One API)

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

# Decision models (local, System One API)
ollama pull clef-flash   # vision verification (multimodal decision model, ~10 GB)
ollama pull nimble       # judge rubric (text decision model, ~9.5 GB)
# On a 12 GB GPU use a small judge that fits beside the chat model instead:
# ollama pull tev1:0.8b  # ~0.8 GB, see "Local performance" below

# 3. Start Ollama (keep this running!)
ollama serve

# 4. In a new terminal, clone and setup CarGPT
git clone https://github.com/lucapalomba/CarGPT.git
cd CarGPT
npm install

# 5. Create config file and add API keys
cp apps/server/.env.example apps/server/.env
# Edit apps/server/.env and add GOOGLE_API_KEY and GOOGLE_CX

# 6. Start the applications
# Development: starts both web and server with Swagger UI enabled
npm run dev

# Production: build and start (Swagger/Debug APIs are disabled)
# npm run build && NODE_ENV=production npm run start -w server

# 7. Open your browser
# Visit Frontend: http://localhost:5173
# Visit Backend API: http://localhost:3001

# 8. (Optional) View API Documentation
# Visit: http://localhost:3001/api-docs
```

### 🛠️ Advanced Configuration

You can fine-tune the AI's behavior by modifying the `.env` file:

| Variable | Description | Default |
|----------|-------------|---------|
| `VISION_MODEL_CONFIDENCE_THRESHOLD` | Min confidence (0-1) to accept a car match | `0.8` |
| `VISION_TEXT_CONFIDENCE_THRESHOLD` | Max confidence (0-1) allowed for text/overlays | `0.2` |
| `CAROUSEL_IMAGES_LENGTH` | Number of images to verify/show per car (max 10) | `1` |
| `LANGFUSE_PUBLIC_KEY` | Public key for Langfuse tracing | `pk-lf-...` |
| `LANGFUSE_SECRET_KEY` | Secret key for Langfuse tracing | `sk-lf-...` |
| `LANGFUSE_BASE_URL` | Langfuse Host (Cloud or Local) | `https://cloud.langfuse.com` |
| `AI_RETRY_COUNT` | Number of retries for AI processing steps | `2` |
| `OLLAMA_MODEL` | Base model for the generative steps (intent, suggestions, elaboration, translation) | `gpt-oss:120b-cloud` |
| `MAX_INTERESTING_PROPERTIES_COUNT` | Max "interesting properties" requested by the intent step (1-10) | `10` |
| `OLLAMA_KEEP_ALIVE` | How long Ollama keeps a model loaded between requests (`30m`, `-1` = forever) | `30m` |
| `OLLAMA_MODEL_DECISION_JUDGE` | Local decision model for the judge rubric | `nimble` |
| `OLLAMA_MODEL_DECISION_VISION` | Local multimodal decision model for image verification | `clef-flash` |

### ⏱️ Local performance (under 2 minutes)

The server keeps models warm (`OLLAMA_KEEP_ALIVE`, sent on every chat and System One request) and preloads the chat and judge models at startup (`warmUpModels`), so after the first load a search does not pay the model-load time.

Measured on a 12 GB GPU (RTX 3060, `ministral-3:3b` + `tev1:0.8b`, images disabled):

- **Warm search: ~55 s** — intent 2.8 s, suggestion 7.7 s, elaboration 18.9 s, translation 21.7 s, judge 3.5 s (and ~87 s right after startup while Ollama settles the context size).
- **Cold request: ~129 s** — about 74 s of model loading from disk when Ollama had unloaded the models.

On 12 GB of VRAM the chat model, the judge and the vision decision model cannot all stay loaded: `nimble` (9.7 GB) or `clef-flash` (10.6 GB) beside `ministral-3:3b` (3.4 GB) forces minute-long model swaps. For a 12 GB card use:

```bash
OLLAMA_KEEP_ALIVE=30m
OLLAMA_MODEL_DECISION_JUDGE=tev1:0.8b   # 1.3 GB loaded; tev1:4b or nimble:9b-q4_K_M if VRAM allows
OLLAMA_OPTIONS={"temperature": 0, "num_predict": 100000, "top_p": 1, "top_k": 5, "num_ctx": 8192}
```

If image verification runs locally, keep `CAROUSEL_IMAGES_LENGTH` small (each image is a model call) and remember `clef-flash` needs more VRAM than 12 GB alongside the chat model.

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

- **Frontend (`apps/web`)**: React 19, TypeScript, Chakra UI v3
- **Backend (`apps/server`)**: Node.js, Express, TypeScript, MVC + Service Layer. AI logic is split into specialized micro-services (`intent`, `suggestion`, `elaboration`, `translation`, `enrichment`, `judge`).
- **Decision models**: the vision filter (`clef-flash`) and the judge (`nimble`) call local Ollama decision models through the System One API (`POST /v1/systemone`), returning typed probabilities instead of generated JSON. Both are configurable (`OLLAMA_MODEL_DECISION_VISION`, `OLLAMA_MODEL_DECISION_JUDGE`); on a 12 GB GPU pick a small judge that fits beside the chat model (see [Local performance](#️-local-performance-under-2-minutes)).
- **Logging**: Centralized structured logging with Winston + Seq for real-time log analysis.
- **Observability**: **Langfuse** integration for tracing LLM chains, latency, and costs (token usage).
- **Monorepo**: Centralized management via root `package.json`

For a deep dive into the system design, see [**ARCHITECTURE.md**](ARCHITECTURE.md).

---

## 📚 Documentation

- [**API Documentation**](docs/API.md) - Complete API reference
- [**Swagger UI**](http://localhost:3001/api-docs) - Interactive UI (Development mode only, `PORT` from `apps/server/.env`; the code default is 3000)
- [**Logging Guide**](apps/server/LOGGING.md) - Structured logging & LLM prompt tracking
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
# Run the vitest suites (server + web, API endpoint tests included)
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

The generative steps of the pipeline (intent, suggestions, elaboration, translation) run on **`gpt-oss:120b-cloud`** through the local Ollama server (`OLLAMA_MODEL=gpt-oss:120b-cloud`), while the judge stays a small local decision model (`OLLAMA_MODEL_DECISION_JUDGE=tev1:0.8b`) and image verification uses the local multimodal decision model (`OLLAMA_MODEL_DECISION_VISION`).

### How it was chosen

We compared candidates end-to-end on the real pipeline with the fixed query set in `apps/server/scripts/ab-queries.json` (family car on a budget in Italian, sports car in English, city EV, first car; judge `tev1:0.8b`):

| Model | Where it runs | Full search | Result quality |
| :--- | :--- | ---: | :--- |
| **`gpt-oss:120b-cloud`** (chosen) | Ollama Cloud | **9–27 s** | Right categories and real specs: Octavia / Corolla Touring Sports / Jogger for a spacious family car, Zoe / ID.3 / Leaf for an EV, Panda / Sandero / Yaris for a first car; good Italian |
| `ministral-3:3b` | local (3 GB) | 55 s warm, 129 s cold on a 12 GB GPU | Correct structure, weaker content: small hatchbacks offered as "spacious family" cars, some engine/trim names invented |
| `qwen3.5:4b` | local (3.3 GB) | ~112 s | Worse A/B choices: Polo / Yaris / Panda for a family car with a big boot |
| `glm-5.3-flash:cloud`, `gemma4:cloud` | Ollama Cloud | 8–15 s | Good alternatives; `gpt-oss:120b-cloud` gave the most consistent car choices and Italian across the query set |

Also considered and rejected: a community "Claude-OSS" model (20.9B, 14 GB, a `gpt-oss` derivative — not Anthropic's Claude and not available on Ollama Cloud), and running the vision decision model (`clef-flash`, 10.6 GB) locally next to a chat model on a 12 GB GPU.

### Why it wins for CarGPT

- **Quality where it matters**: the generative steps decide *which cars* are suggested; the 120B cloud model gets category, body style and powertrain right where the 3B local model hallucinates trims and recommends the wrong segment.
- **Speed**: a complete search takes 9–27 s (vs 55 s warm / 129 s cold locally), comfortably inside the 2-minute budget.
- **Low cost, no VRAM**: Ollama Cloud bills per token and a search is only a few thousand tokens; the dev machine spends **zero VRAM** on the chat model, leaving the 12 GB GPU free for the small local judge. Running a model of comparable quality locally would need a much bigger GPU.
- **One knob**: `OLLAMA_MODEL` in `.env` selects the base model — setting it to `ministral-3:3b` restores the fully local setup with no code change.

### Limits to keep in mind

- Requires a signed-in Ollama account (`ollama signin`) and an Internet connection; beyond the free allowance, Ollama Cloud usage is paid per token.
- Ollama Cloud does not officially support structured outputs: the pipeline relies on JSON instructions in the prompts, adds the cloud compatibility user turn, and still validates every reply with Zod (with retries).
- Cloud models can be retired by the provider (for example `qwen3.5:cloud` was retired in September 2026); if that happens, change `OLLAMA_MODEL`.
- The `sporty-weekend-en` test query drifts to US-market wording and quotes dollars; the small `tev1:0.8b` judge scores plausible answers 77–81 and does not check factual accuracy.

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

### "Model ministral-3:3b not found"
```bash
# Only needed for the fully local setup (OLLAMA_MODEL=ministral-3:3b).
# The default base model gpt-oss:120b-cloud needs `ollama signin` instead.
ollama pull ministral-3:3b
```

### Responses are slow
- A warm search takes ~55 s on a 12 GB GPU; a cold model load adds ~1 minute. Keep the models loaded with `OLLAMA_KEEP_ALIVE=30m` — the server also preloads the chat and judge models at startup.
- Do not keep a 9–10 GB judge/vision model loaded beside the 3B chat model on 12 GB VRAM: model swaps cost minutes. Use `OLLAMA_MODEL_DECISION_JUDGE=tev1:0.8b` (or `tev1:4b`) locally (see [Local performance](#️-local-performance-under-2-minutes)).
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
