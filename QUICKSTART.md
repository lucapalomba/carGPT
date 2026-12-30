# 🚀 QUICK START GUIDE - CarGPT with Ollama

## Setup in 5 minutes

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

# Start both Frontend and Backend in parallel
npm run dev
```

### 6️⃣ Open browser

Go to: **http://localhost:5173**

For logs and monitoring, visit: **http://localhost:5341** (Seq)

---

## ✅ Verify it works

1. Fill the form with:
   - Requirements: `Family car with 2 kids, large trunk, safe and spacious`
   - Click "Find my perfect cars"

2. You should get a response in ~10-30 seconds (depends on your CPU)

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

### Node.js server won't start
```bash
# Check you're in the right folder
cd CarGPT

# Reinstall dependencies
rm -rf node_modules
npm install
```

### Responses are too slow
- **Ministral** is already optimized for speed
- If you have an NVIDIA GPU, it will be used automatically
- Try a lighter model: `ollama pull phi3` and change `.env`

---

## 🎯 Next Steps

- Try different models: `ollama pull llama3.2`
- Customize the system prompts in `apps/server/prompt-templates/` (Markdown files, loaded by `PromptService`)
- Explore other models at https://ollama.ai/library

---

## 💡 Tips

- **Ministral is fast and accurate** - great for this project
- **Ollama uses GPU** if available (automatic acceleration)
- **Works offline** after downloading the model
- **Zero cost** - use as much as you want without limits

---

**Have questions?** Check the full README.md!
