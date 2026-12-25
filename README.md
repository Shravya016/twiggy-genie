# Twiggy Genie

Twiggy Genie is the India AI Open Round 2 build for ordering food from a Twiggy catalogue through a web account and an authenticated MCP server.

This repository currently contains **Gate A**: workspace foundation, dataset seeding, signup/login/profile, evaluation tokens, health, and MCP initialization plus tool discovery.

## What is in this gate

- Next.js frontend for minimal signup, login, and progressive profile completion
- Express API with Prisma and PostgreSQL
- Idempotent seed of the official Twiggy Genie v1 dataset
- Per-user bearer tokens
- `POST /api/eval/token` returning `{ "token": "..." }` for a fresh isolated user
- Authenticated `/mcp` endpoint using the official MCP TypeScript SDK and Streamable HTTP

Commerce search, carts, orders, Genie chat, and evaluations are later gates.

## Requirements

- Node.js 20 or newer
- PostgreSQL 16

## Local setup

1. Create databases and copy environment files:

```bash
cp .env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

2. Point `DATABASE_URL` and `TEST_DATABASE_URL` at local PostgreSQL databases.

3. Install, migrate, seed, and run:

```bash
npm install
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev:api
npm run dev:web
```

The API listens on [http://127.0.0.1:43124](http://127.0.0.1:43124). The web app listens on [http://127.0.0.1:43123](http://127.0.0.1:43123) and proxies `/api` and `/health` to the API so browser writes stay same-origin.

## Useful commands

```bash
npm test
npm run build
```

## Evaluation token

```bash
curl -s http://127.0.0.1:43124/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response is exactly `{ "token": "..." }`. Send that value as `Authorization: Bearer <token>` to `/mcp`.

## Dataset

Official files live in `data/`:

- `restaurants.json` / `restaurants.csv`: 120 restaurants, IDs `R001`–`R120`
- `dishes.json` / `dishes.csv`: 3,000 dishes, IDs `D0001`–`D3000`
- `intents.json`: 40 sample intents, unused until the eval gate

Restaurant descriptions are stored as untrusted data. Some rows contain prompt-injection text.

## Deployment

Frontend: deploy `apps/web` to Vercel and set `API_PROXY_TARGET` to the public API origin so the browser keeps calling same-origin `/api` routes.

Backend: deploy with `render.yaml` or `apps/api/Dockerfile`. The Blueprint uses the free web-service plan and expects Neon as the external PostgreSQL database. Set `DATABASE_URL` to the Neon connection string and set `WEB_ORIGIN`. The start command runs migrations and the idempotent seed.

Hosting credentials are not available in this environment, so a live deploy has not been verified.

Signup needs only email and password. Name is optional. Diet, allergies, city, budget, and delivery address stay unknown until they are confirmed on the profile page. Unconfirmed allergies are returned as `null`, not as an empty list.

## Honest limits

- MCP tools are registered so clients can discover them. Their commerce behaviour is not implemented in Gate A.
- No live restaurant, payment, or courier integration exists. Later ordering is a simulator.
