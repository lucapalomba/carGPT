# AI Model Reviews

This document tracks the performance and quality of different AI models tested with carGPT.

## Summary Table

| Date | Model Name     | Provider | Quality (1-5) | Latency | Notes                                                                                                                                                                                                                                                   |
|------|----------------|----------|---------------|---------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
|      | ministral-3:3b | Ollama   | 4             | 16s     | Local baseline generative model (the default base is `gpt-oss:120b-cloud`); recognizes languages and models without special effort and fits a 12 GB GPU.                                                                                          |
|      | ministral-3:8b | Ollama   | 5             | 35s     | Better quality but too much slower for development on my machine.                                                                                                                                                                                       |
|      | gemma3:4b      | Ollama   | 4             | 15s     | A good model, but not as good as ministral-3:3b. It's very fast at answering but doesn't always respond in the user's language. Might improve with fine-tuning. It's poor at suggesting models, sometimes inventing models that don't exist. Visually is slower than ministral-3:3b. |
|      | phi3:3.8b      | Ollama   | 1             | 25s     | Doesn't respond in the user's language and has very old data. LoRA needed, but currently not recommended.                                                                                                                                               |
|      | qwen2.5:7b     | Ollama   | 3             | 1m 20s  | A bit slower than others, possibly due to hardware limits. The language is sometimes strange—it uses the user's language but with weird or non-existent words. It's very concise and doesn't explain much. It could be the best after some fine-tuning. |
|      | qwen3:4b       | Ollama   | 4             | 18s     | Good response quality, sometimes allucinate on models that not in the merchant refers. Investigate more |
|      | qwen3:8b       | Ollama   | 5             | 25s     | Good response quality, Fast for 8b model but selected  properties seems not so interesting as Ministral models. It can be approached using thinking for retrieve some generation phase informations |

## A/B testing an alternative generative model

The default pipeline runs `gpt-oss:120b-cloud` for intent, suggestion, elaboration and translation, while the local baseline recipe uses `ministral-3:3b`. To compare a candidate model end to end, use the local A/B harness: it runs the real `AIService.findCarsWithImages` pipeline once per model × query, scores every result with the decision-model judge and writes `docs/ab-models/<timestamp>/report.md` plus the raw `results.json`.

```bash
cd apps/server
ollama pull <candidate>
npm run ab:models -- --models ministral-3:3b,<candidate> \
  --query family-budget-it --judge-model nimble
```

- Fixed query set: `apps/server/scripts/ab-queries.json` (keep it stable so runs remain comparable).
- Candidates that fit a 12 GB GPU: `qwen3.5:4b` (3.3 GB, same size class as ministral-3:3b, 256K context, multimodal), `ministral-3:8b` (6.0 GB, stronger but slower), `qwen3.5:9b` (6.6 GB), `gemma4:e4b` (6.6 GB).
- `--judge-model` picks the decision model used to score each run (defaults to `OLLAMA_MODEL_DECISION_JUDGE`, i.e. `d3:2b`); `tev1:0.8b` works as a quick smoke-test judge.
- `--query` selects query ids from the JSON file; `--out` overrides the output directory.
- The report separates mechanical metrics (latency, car count, budget flags, structural completeness, judge vote) from content quality (car choices, technical accuracy, language): read the `results.json` analyses/cars before judging a model on the score alone.

## Local latency budget (under 2 minutes)

Measured on the dev machine (RTX 3060 12 GB, `ministral-3:3b` + `tev1:0.8b` judge, images disabled; `d3:2b` is now the default shared judge/vision model):

- **Warm pipeline: 54.7 s** — intent 2.8 s, suggestion 7.7 s, elaboration 18.9 s, translation 21.7 s, enrichment 0.0 s, judge 3.5 s.
- **Cold first request: 128.8 s** — ~74 s of model loading when Ollama had unloaded the models.
- **Model swaps break the budget**: `nimble` (9.7 GB q8) and `clef-flash` (10.6 GB) do not fit next to `ministral-3:3b` (3.4 GB) in 12 GB VRAM; each swap costs minutes.
- **12 GB local recipe**: `ministral-3:3b` + shared `d3:2b` judge/vision (`~3 GB`, multimodal), `OLLAMA_KEEP_ALIVE=30m`, and the startup warm-up (`warmUpModels`) so the first search is not cold. Keep `CAROUSEL_IMAGES_LENGTH` small when vision verification runs locally (each image is a model call); `clef-flash` locally needs a bigger GPU or `clef:cloud`.
