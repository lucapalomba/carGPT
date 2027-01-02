# API Documentation

## Overview

CarGPT provides a RESTful API for interacting with the AI-powered car recommendation system. All endpoints communicate with Ollama through the local Ollama daemon by default (local models or Ollama Cloud models); direct Ollama Cloud API access can be enabled with `OLLAMA_CLOUD_ENABLED=true`.

## Interactive API Documentation

**🚀 Swagger UI**: For interactive API documentation with the ability to test endpoints directly in your browser (Development Only), visit:

```
http://localhost:3001/api-docs
```

The Swagger UI provides:
- Complete API reference with request/response schemas
- Interactive "Try it out" functionality
- Example requests and responses
- Automatic validation

## Base URL

```
http://localhost:3001/api
```

## Localization

CarGPT uses the `Accept-Language` HTTP header to determine the user's preferred language and regional market.

- **Language Detection**: The AI will respond in the language specified in the header.
- **Market Restriction**: The system automatically restricts car suggestions to the market corresponding to the detected language (e.g., `es-ES` will prioritize cars available in Spain).
- **Default**: If the header is missing, it defaults to English (`en`).

## Endpoints

### 1. Find Cars Based on Requirements

**Endpoint**: `POST /api/find-cars`

**Description**: Analyzes user requirements and returns 3 personalized car recommendations.

**Request Body**:
```json
{
  "requirements": "Looking for a spacious family car with large trunk for 3 suitcases"
}
```

**Response** (Success - 200):
```json
{
  "success": true,
  "conversationId": "session-id-here",
  "searchIntent": {
    "user_country": "USA",
    "primary_focus": "spacious, practical, economical",
    "constraints": {
      "budget": "20000 - 25000",
      "must_have": ["large trunk", "low consumption"]
    },
    "interesting_properties": [{"trunk_volume": "liters"}, {"fuel_consumption": "l/100km"}, {"ncap_rating": "stars"}]
  },
  "suggestions": {
    "analysis": "User needs a family car with large trunk...",
    "choices": [...]
  },
  "analysis": "Analysis of user requirements...",
  "cars": [
    {
      "make": "Skoda",
      "model": "Octavia Wagon",
      "year": 2023,
      "type": "Station Wagon",
      "price": "25,000-30,000€",
      "price_when_new": "28,000€",
      "market_availability": "Available in the US market",
      "constraints_satisfaction": {
        "budget": "85, within range",
        "large_trunk": "95, exceeds requirements",
        "low_consumption": "80, acceptable"
      },
      "vehicle_properties": {
        "trunk_volume": {
          "translatedLabel": "Trunk Size",
          "value": "640 liters"
        },
        "fuel_consumption": {
          "translatedLabel": "Fuel Consumption",
          "value": "5.2 l/100km"
        }
      },
      "strengths": ["Huge trunk", "Reliable", "Spacious"],
      "weaknesses": ["Conservative design", "Average resale value"],
      "reason": "Perfect for families thanks to the space...",
      "percentage": 95,
      "pinned": false,
      "budgetCheck": "within",
      "images": [
        {
          "url": "https://example.com/car.jpg",
          "thumbnailUrl": "https://example.com/car-thumb.jpg"
        }
      ]
    }
    // ... 2 more cars
  ]
}
```

> **Note**: every car that goes through budget filtering carries a `budgetCheck` field: `"within"` (parsed price respects the user's budget, with ~10% tolerance), or `"unknown"` (price could not be parsed, or no budget was given — kept for transparency, treat with caution). Suggestions exceeding the budget are excluded server-side before being returned. Pinned cars returned by `refine-search` bypass the budget filter and may omit the field.

> **Judge**: the response may carry a `judge` object with the automated evaluation: `vote` (0–100 quality score), `completeness` (0–100 deterministic percentage of expected fields present), `passed` (no rubric criterion failed and score ≥ `JUDGE_MIN_SCORE`), `problems`, `improvementNotes`, `reevaluateRequested` and `attempts` (pipeline runs; > 1 when the judge requested a re-evaluation, which re-runs the whole workflow with the notes as extra input, up to `JUDGE_MAX_REEVALUATIONS`, default 1; 0 disables it).

**Response** (Error - 400/500):
```json
{
  "success": false,
  "error": "Error description"
}
```

**Validation**:
- `requirements` must be 10–1000 characters after trimming; unknown body fields are ignored

---

### 2. Refine Search

**Endpoint**: `POST /api/refine-search`

**Description**: Updates the list of car suggestions based on user feedback. Pinned cars are included in the process and re-elaborated to ensure contextual consistency with the new feedback.

**Request Body**:
```json
{
  "feedback": "Too expensive, I want something under €20k",
  "pinnedCars": [
    {
      "make": "Skoda",
      "model": "Octavia Wagon",
      "year": "2023",
      "price": "25,000-30,000€",
      "type": "Station Wagon",
      "market_availability": "Available in the US market",
      "strengths": ["Huge trunk", "Reliable", "Spacious"],
      "weaknesses": ["Conservative design", "Average resale value"],
      "vehicle_properties": {
        "trunk_volume": {
          "translatedLabel": "Trunk Size",
          "value": "640 liters"
        },
        "fuel_consumption": {
          "translatedLabel": "Fuel Consumption",
          "value": "5.2 l/100km"
        }
      },
      "reason": "Perfect for families thanks to the space..."
    }
  ]
}
```

**Response** (Success - 200):
```json
{
  "success": true,
  "searchIntent": {
    "user_country": "USA",
    "primary_focus": "affordable, compact, efficient",
    "constraints": {
      "budget": "15000 - 20000",
      "must_have": ["low price"]
    },
    "interesting_properties": [{"trunk_volume": "liters"}, {"fuel_consumption": "l/100km"}]
  },
  "suggestions": {
    "analysis": "User refined search to focus on budget...",
    "choices": [...],
    "pinned_cars": [...]
  },
  "analysis": "Based on your feedback...",
  "cars": [
    {
      "make": "Skoda",
      "model": "Fabia",
      "year": 2023,
      "type": "Compact",
      "price": "18,000-22,000€",
      "price_when_new": "19,500€",
      "market_availability": "Available in the US market",
      "constraints_satisfaction": {
        "budget": "95, excellent price",
        "low_price": "90, very affordable"
      },
      "vehicle_properties": {
        "trunk_volume": {
          "translatedLabel": "Trunk Size",
          "value": "380 liters"
        },
        "fuel_consumption": {
          "translatedLabel": "Fuel Consumption",
          "value": "4.5 l/100km"
        }
      },
      "strengths": ["Affordable", "Compact", "Efficient"],
      "weaknesses": ["Smaller trunk", "Less power"],
      "reason": "A more affordable option fitting your budget...",
      "percentage": 90,
      "images": [
        {
          "url": "https://example.com/fabia.jpg",
          "thumbnailUrl": "https://example.com/fabia-thumb.jpg"
        }
      ]
    }
    // ... more cars (pinned ones included)
  ]
}
```

---



---

### 3. Reset Conversation

**Endpoint**: `POST /api/reset-conversation`

**Description**: Clears the current session's conversation history and its search-progress snapshot.

**Request Body**: None

**Response** (Success - 200):
```json
{
  "success": true,
  "message": "Conversation reset"
}
```

---

### 4. Search Progress

**Endpoint**: `GET /api/search-progress`

**Description**: Poll the live progress of the current session's search or refinement. The response is an in-memory snapshot keyed by the `X-Session-Id` header and drives the dynamic loading screen. The endpoint is intentionally exempt from `apiSlowDown` because the client polls it every ~700 ms; it has a dedicated 180 requests/minute limiter.

**Request**: None

**Response** (Success - 200):
```json
{
  "active": true,
  "mode": "search",
  "stage": "elaboration",
  "startedAt": 1764500000000,
  "updatedAt": 1764500001200,
  "attempt": 1,
  "maxAttempts": 2,
  "details": {
    "country": "ITA",
    "budget": "25000 - 35000 EUR",
    "candidates": 3,
    "carCount": 3
  }
}
```

`stage` is one of `idle`, `intent`, `suggestion`, `elaboration`, `translation`, `images`, `judge`, `done`, `error`. When no request has run for the session, `active` is `false`, `mode` is `null` and `stage` is `idle`.

---

### 5. Health Check

**Endpoint**: `GET /api/health`

**Description**: Check if the server and Ollama are running correctly.

**Request**: None

**Response** (Success - 200):
```json
{
  "status": "ok",
  "ollama": "connected",
  "model": "gpt-oss:120b-cloud",
  "googleSearchConfigured": true,
  "active_conversations": 3
}
```

**Response** (Degraded):
```json
{
  "status": "degraded",
  "ollama": "disconnected",
  "model": "gpt-oss:120b-cloud",
  "googleSearchConfigured": false,
  "active_conversations": 0
}
```

`status` is `"ok"` or `"degraded"`; the endpoint always answers HTTP 200.

---

## Error Codes

| Code | Description |
|------|-------------|
| 400  | Bad Request - Invalid or missing parameters |
| 404  | Not Found - Resource not found (e.g., conversation) |
| 429  | Too Many Requests - rate limit exceeded (see [RATE_LIMITING.md](RATE_LIMITING.md)) |
| 500  | Internal Server Error - Ollama connection issue or processing error |
| 503  | Service Unavailable - Ollama waiting queue is full (`OLLAMA_QUEUE_MAX_SIZE`) |
| 504  | Gateway Timeout - request waited longer than `OLLAMA_QUEUE_TIMEOUT` in the queue before starting |

## Common Error Messages

- `"Unable to connect to Ollama. Make sure it is running (ollama serve)"`
  - Ollama is not running
  - Solution: Run `ollama serve`

- `"Model gpt-oss:120b-cloud not found"`
  - Model not installed or cloud not authenticated
  - Solution: Run `ollama signin` for the cloud default, or set `OLLAMA_MODEL=ministral-3:3b` and run `ollama pull ministral-3:3b` for a fully local setup

- `"Error analyzing requirements. Please try with a different description."`
  - AI returned invalid JSON
  - Solution: Retry with slightly different input

- `"Conversation not found. Start over."`
  - Session expired or not found
  - Solution: Start a new search

## Rate Limiting

Per-IP rate limits are enforced with `express-rate-limit` (with `express-slow-down` for gradual delays), and expensive AI requests go through the Ollama queue:

- `find-cars`: 10 requests / 15 min; `refine-search`: 15 / 15 min; global: 100 / 15 min
- Ollama queue: 3 concurrent / 20 waiting / 60 s maximum wait
- HTTP 429 when a rate limit is exceeded, 503 when the queue is full, 504 when a queued request waits too long

See [RATE_LIMITING.md](RATE_LIMITING.md) for all limits, env vars and the error payloads.

## Session Management

- Sessions are identified by the `X-Session-Id` request header (UUID, persisted by the web client in `localStorage`)
- Send the same `X-Session-Id` on `find-cars`, `refine-search`, `reset-conversation` and `search-progress` so refinements and progress polling match the original conversation
- When the header is missing or invalid the server generates a UUID and echoes it in the `X-Session-Id` response header
- Sessions are stored in memory
- Sessions expire after 1 hour of inactivity (based on the last update)
- Conversations are kept until reset or expiry

## Best Practices

### Client Implementation

```javascript
// Example: Robust API call with error handling
async function findCars(requirements) {
  try {
    const response = await fetch('/api/find-cars', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept-Language': navigator.language // Important for localization
      },
      body: JSON.stringify({ requirements: requirements })
    });
    
    const data = await response.json();
    
    if (!data.success) {
      throw new Error(data.error);
    }
    
    return data;
  } catch (error) {
    console.error('API Error:', error);
    // Handle error appropriately
    throw error;
  }
}
```

### Timeout Handling

Ollama responses can take 10-30 seconds. Implement appropriate timeouts:

```javascript
const controller = new AbortController();
const timeoutId = setTimeout(() => controller.abort(), 45000); // 45s timeout

try {
  const response = await fetch('/api/find-cars', {
    method: 'POST',
    signal: controller.signal,
    // ... rest of config
  });
} finally {
  clearTimeout(timeoutId);
}
```

## WebSocket Support

Currently not implemented. All communication is via REST API. Future versions may include WebSocket support for real-time streaming responses.

## Authentication

Currently not required. For production deployments with sensitive data, consider implementing:
- JWT-based authentication
- API keys
- OAuth 2.0

## CORS

CORS allows only explicitly listed origins (`ALLOWED_ORIGINS`, comma-separated, with credentials). The server builds the CORS config itself in `apps/server/src/config/environment.ts`; there is nothing to add to `server.ts`. In development the defaults are the local Vite dev server (`http://localhost:5173`, `http://127.0.0.1:5173`) and `http://localhost:3000`. In production (when `APP_ENV` or `NODE_ENV` is `production`) `ALLOWED_ORIGINS` is required: the server fails at startup when it is unset instead of silently falling back to `http://localhost:3000`.

Security headers (`helmet`), CORS and the 100kb JSON body limit are applied by the server.

---

For more examples, see the [frontend implementation](../apps/web/src).
