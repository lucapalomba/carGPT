# 🚀 QUICK START GUIDE - CarGPT with Ollama

## Setup in 5 minutes

**Prerequisites:** Node.js 24.15+ and Ollama 0.40.9+.

### 1️⃣ Install Ollama

**Windows:**
- Go to https://ollama.ai/download
- Download and install the executable
- Restart your PC (recommended)

**macOS:**
```bash
brew install ollama
```

**Linux:**
```bash
curl -fsSL https://ollama.ai/install.sh | sh
```

### 2️⃣ Sign in for the default model (or pull a local one)

The default base model is `gpt-oss:120b-cloud`, served through Ollama Cloud from the local Ollama daemon:
```bash
ollama signin
```

Prefer a fully local setup instead? Set `OLLAMA_MODEL=ministral-3:3b` in `apps/server/.env` and download it:
```bash
ollama pull ministral-3:3b
```

The judge and image verification use the local multimodal decision model `d3:2b` (~3 GB, shared by both), so pull it once:
```bash
ollama pull d3:2b
```

### 3️⃣ Start Ollama

Leave this terminal open:
```bash
ollama serve
```

You should see:
```
Ollama is running
```

### 4️⃣ Start Seq for centralized logging (optional but recommended)

Open a **NEW** terminal and start Seq:
```bash
docker-compose up seq
```

Seq will be available at: **http://localhost:5341**

### 5️⃣ Setup CarGPT project

Open a **NEW** terminal in the `CarGPT` folder:

```bash
# Install dependencies for all workspaces
npm install

# Copy configuration for the server
cp apps/server/.env.example apps/server/.env
# Optional: add GOOGLE_API_KEY and GOOGLE_CX to enable car images

# Optional but recommended: build the local car catalog (~200 MB download once)
# Grounds suggestions in real models and used/new median prices.
# apps/server/.env.example already sets CATALOG_MODE=tool (default).
npm run catalog:all

# Start both Frontend and Backend in parallel
npm run dev
```

> **Catalog mode:** `CATALOG_MODE=tool` (default) lets the suggestion model call `search_catalog`;
> `prompt` pre-injects candidates instead, and `off` disables the catalog (LLM knowledge only).
> If your `.env` was copied from an older setup, make sure it does not contain `CATALOG_MODE=off`.
> When `apps/server/data/catalog/catalog.sqlite` is missing the server logs a message (info from
> `CatalogService`, a warning from the suggestion step in `tool`/`prompt` mode) and falls back to
> the model's own knowledge. Restart the server after building the catalog or changing
> `CATALOG_MODE`: the database is opened lazily once and cached for the process lifetime. See
> [`apps/server/data/catalog/README.md`](apps/server/data/catalog/README.md) for details.

### 6️⃣ Open browser

Go to: **http://localhost:5173**

For logs and monitoring, visit: **http://localhost:5341** (Seq)

API docs (development only): **http://localhost:3001/api-docs**

---

## ✅ Verify it works

1. Fill the form with:
   - Requirements: `Family car with 2 kids, large trunk, safe and spacious`
   - Click "Find my perfect cars"

2. You should get a response in ~18 seconds with the default cloud base model, or ~1 minute fully local on a 12 GB GPU (depends on your hardware)

---

## 🐛 Common Issues

### "Cannot connect to Ollama"
```bash
# Verify Ollama is running
ollama serve
```

### "Model not found"
```bash
# Cloud default: authenticate Ollama Cloud
ollama signin

# Local fallback: set OLLAMA_MODEL=ministral-3:3b in apps/server/.env and download it
ollama pull ministral-3:3b

# Verify installed models
ollama list
```

### Suggestions ignore the catalog
```bash
# Build the catalog database from the repository root
npm run catalog:all

# Check apps/server/.env: tool (default) or prompt enable it, off disables it
grep CATALOG_MODE apps/server/.env

# Verify the database exists (~4.6 MB)
ls -lh apps/server/data/catalog/catalog.sqlite
```
Restart the server after building the database or changing `.env` (the database handle, including a failed open, is cached for the process lifetime).

### Node.js server won't start
```bash
# Check you're in the right folder
cd CarGPT

# Reinstall dependencies
rm -rf node_modules
npm install
```

### Responses are too slow
- A warm search takes ~18 s with the default cloud base model and ~1 minute fully local on a 12 GB GPU; a cold model load adds ~40–75 s.
- Keep models loaded with `OLLAMA_KEEP_ALIVE=30m`; the server also preloads the chat and judge models at startup.
- On 12 GB VRAM use the shared `d3:2b` judge/vision model instead of large 9–10 GB decision models.
- Check `OLLAMA_MODEL`, `OLLAMA_MODEL_DECISION_JUDGE` and `OLLAMA_MODEL_DECISION_VISION` in `apps/server/.env`.
- If you have an NVIDIA GPU, it will be used automatically.

---

## 🎯 Next Steps

- Try different models by changing `OLLAMA_MODEL` in `apps/server/.env` (for example `ministral-3:3b` for a local run, or another Ollama Cloud model after `ollama signin`)
- Customize the system prompts in `apps/server/prompt-templates/` (Markdown files, loaded by `PromptService`)
- Explore other models at https://ollama.ai/library
- Tune the car catalog: rebuild it with `npm run catalog:all`, compare modes with `npm run ab:catalog -w server -- --arms off,prompt,tool --queries family-budget-it`, or read its [README](apps/server/data/catalog/README.md)

---

## 💡 Tips

- **Local-first**: local models such as `ministral-3:3b` keep the search on your machine; `d3:2b` handles judge and image verification locally
- **Cloud is optional**: `gpt-oss:120b-cloud` is faster and stronger but requires `ollama signin` and is billed per token beyond the free allowance
- **Ollama uses GPU** if available (automatic acceleration)
- **Works offline** with a fully local setup after downloading the models
- **Local inference is free** - Cloud usage may be paid per token

---

**Have questions?** Check the full README.md!
