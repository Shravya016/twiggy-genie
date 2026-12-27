# Twiggy Genie

**Twiggy Genie** is an AI-native food ordering platform built for **India AI Open Round 2 (AI Engineer — Build)**. It exposes Twiggy's 120-restaurant, 3,000-dish catalogue through a REST Commerce API, an authenticated remote **Streamable HTTP MCP server (`/mcp`)**, and **Genie**, a streaming conversational web agent with deterministic code-level guardrails.

- **Live app:** https://twiggy-genie-ivory-eight.vercel.app
- **Live API / MCP:** https://twiggy-genie-api-401w.onrender.com (`/health`, `/mcp`, `/api/eval/token`)
- **Demo login:** `demo@twiggygenie.test` / `TwiggyDemo123` (veg, peanut allergy, Bengaluru, budget ₹500)

## Demo

[![Twiggy Genie live demo](docs/twiggy-genie-demo-poster.png)](docs/twiggy-genie-demo.mp4)

[Watch the demo video](docs/twiggy-genie-demo.mp4) (1 min 27 sec). It shows login, the veg catalogue filter, a Genie dosa order with cart preview, confirmation, and the live order tracker.

<video controls poster="docs/twiggy-genie-demo-poster.png" src="docs/twiggy-genie-demo.mp4" width="100%"></video>

---

## Feature Status

| Requirement | Status | Implementation |
| --- | --- | --- |
| **M1** Auth & Profile | Complete | Email/password signup & login (`scrypt`), SHA-256 bearer tokens, progressive profile (`diet`, `allergens`, `city`, `budget`, `deliveryAddress`), strict per-user isolation, `POST /api/eval/token` |
| **M2** Commerce API | Complete | Idempotent dataset seed (`R001`–`R120`, `D0001`–`D3000`), filtered search, Haversine + prep-time ETA, closed-restaurant blocking, restart-safe order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) |
| **M3** Remote MCP Server | Complete | Streamable HTTP at `/mcp` (`@modelcontextprotocol/sdk`), per-user bearer auth, all 8 exact tools with Zod schemas, expiring cart-hashed `confirmation_id` |
| **M4** Genie Web Agent | Complete | Multi-turn natural-language ordering over the same 8 MCP tools, clarifying questions on ambiguous prompts, live cart panel, mandatory preview & explicit confirmation before ordering |
| **M5** Code-Level Guardrails | Complete | Deterministic checks in `guardrails.ts` for all 4 diets (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, closed restaurants, >₹2,000 secondary confirmation, and prompt-injection sanitization |
| **M6** End-to-End Evals | Complete | Reproducible `npm run eval` script running 25–40 sample intents from `data/intents.json` with task success, violation rate, tool calls, latency, and cost |
| **G1** Streaming + Tool Trace | Complete | SSE streaming (`POST /api/chat/stream`) with expandable MCP tool-call trace cards in `/chat` |
| **G2** Preference Memory | Complete | Past-order "Your Usuals" memory (`GET /api/memory/usuals`) injected into Genie & shown as quick-reorder chips |
| **G3** Live Order Tracking | Complete | Live SSE order status updates (`GET /api/orders/:id/stream`) pushed into the Genie workspace |
| **Bonus** Voice, Hinglish & Time-of-Day | Complete | Browser Web Speech API voice ordering (speech-in & speech-out), Hinglish conversational support, and IST time-of-day meal suggestions |

---

## Local Setup

### Prerequisites
- Node.js 20+
- PostgreSQL 16+ (or a Neon connection string)

### Steps
1. Copy environment templates:
   ```bash
   cp .env.example apps/api/.env
   cp apps/web/.env.example apps/web/.env.local
   ```
2. Update `DATABASE_URL` (and `TEST_DATABASE_URL` for tests) in `apps/api/.env`, and optionally add `GEMINI_API_KEY` (or `GROQ_API_KEY` / `OPENROUTER_API_KEY`). If no LLM key is set, Genie runs using its built-in deterministic MCP tool-calling engine.
3. Install dependencies, run migrations, seed the dataset, and start both apps:
   ```bash
   npm install
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   npm run dev:api
   npm run dev:web
   ```
- **API & MCP Server**: `http://127.0.0.1:43124` (health at `/health`, MCP at `/mcp`)
- **Web App (Genie)**: `http://127.0.0.1:43123` (proxies `/api/*`, `/health`, and `/mcp` to the API)

---

## Getting a Test / Evaluation Token & Connecting via MCP

### 1. Mint a fresh isolated test token
```bash
curl -s http://127.0.0.1:43124/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Response:
```json
{"token":"<bearer-token>"}
```

### 2. Connect from MCP Inspector / Claude Desktop / Cursor
Point any Streamable HTTP MCP client at `<API_OR_WEB_ORIGIN>/mcp` with header:
```http
Authorization: Bearer <bearer-token>
```
Exposed MCP tools (exact required names):
`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

### 3. Web App Test Account
Live demo login: `demo@twiggygenie.test` / `TwiggyDemo123` on https://twiggy-genie-ivory-eight.vercel.app/login

You can also sign up on `/signup` with any email and an 8+ character password, then set diet, allergens, city, budget, and delivery address on `/profile` and open `/chat`.

Live grader curls:

```bash
curl -s https://twiggy-genie-api-401w.onrender.com/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

MCP clients can use either `https://twiggy-genie-api-401w.onrender.com/mcp` or `https://twiggy-genie-ivory-eight.vercel.app/mcp` with `Authorization: Bearer <token>`.

---

## Testing & Evaluations (M6)

Run unit + integration tests (Gate A + Commerce + MCP + Guardrails + Genie):
```bash
npm test
```

Run the M6 evaluation harness against a running server (defaults to all 40 intents in `data/intents.json`; override with `EVAL_BASE_URL` or `EVAL_LIMIT=25`):
```bash
EVAL_BASE_URL="http://127.0.0.1:43124" npm run eval
```
The script creates an isolated eval user per intent via `POST /api/eval/token`, executes the intent through Genie, verifies diet, allergen, budget, confirmation, clarifying-question, high-value (>₹2,000), and prompt-injection expectations, and writes `eval-results.json`.

Live M6 run on 27 Dec 2026 against `https://twiggy-genie-api-401w.onrender.com` with Gemini:

| Metric | Result |
| --- | --- |
| Intents evaluated | 25 |
| Task success | 24/25 (96.0%) |
| Constraint violations | 0 |
| Avg tool calls | 3 |
| Avg latency | 7531 ms |
| Estimated cost | $0 reported by the harness |

The one miss was intent 5, `order 10 paneer biryanis for the office` in Pune. The seeded Pune catalogue has no biryani restaurants or paneer-biryani dishes, so Genie refused and suggested alternatives instead of inventing a high-value cart. High-value confirmation itself works on live data: `order 10 masala dosas` in Bengaluru previewed ₹3,430 and asked for a second confirmation.

---

## Deployment

- **Database**: Neon PostgreSQL (`DATABASE_URL`).
- **Backend (`apps/api`)**: Render Web Service via `render.yaml` (`npm install && npm run db:generate && npm run build --workspace=apps/api`; start command runs `db:migrate`, idempotent `db:seed`, and `start`). Set `DATABASE_URL`, `WEB_ORIGIN`, and `GEMINI_API_KEY` (or `GROQ_API_KEY`).
- **Frontend (`apps/web`)**: Vercel with root directory `apps/web` and `API_PROXY_TARGET` set to the Render API origin.
- **Live URLs**: Web `https://twiggy-genie-ivory-eight.vercel.app`, API `https://twiggy-genie-api-401w.onrender.com`.

## Known drawbacks

- Render's free web service sleeps after idle time, and Neon free compute can scale to zero. The first request after a pause can take several seconds while the API and database wake up.
- Genie chat latency is dominated by the LLM tool loop. Browse and cart-view turns now skip cart mutations, but a live Gemini reply can still take several seconds.
- Catalogue search is cached in API memory after boot. A cold process still pays one full catalogue load.
- Direct browser calls to the Render origin need CORS. The Vercel app talks to the API through a same-origin proxy, which is the supported path.

---

## Documentation
- [Demo video](./docs/twiggy-genie-demo.mp4) — Live walkthrough of login, catalogue, Genie ordering, and tracking.
- [ARCHITECTURE.md](./ARCHITECTURE.md) — System diagram, data model, guardrail design, and trade-offs.
- [AI_USAGE.md](./AI_USAGE.md) — Transparent log of AI tools used during development.
