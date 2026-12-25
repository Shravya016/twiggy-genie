# Architecture

This document records the Gate A architecture implemented in this repository. The original attached `ARCHITECTURE.md` was not present on the build machine, so this file follows the Round 2 brief, the Gate A task, and the official dataset.

## Shape

Twiggy Genie is a modular monolith with two deployable apps that share one PostgreSQL database:

- `apps/web`: Next.js UI for signup, login, and profile
- `apps/api`: Express process that serves REST, health, and `/mcp`

Dependencies point inward: HTTP and MCP handlers call auth and persistence helpers. Catalogue rows keep the original dataset IDs.

```mermaid
flowchart LR
  browser[Web app] -->|REST bearer token| api[Express API]
  assistant[MCP client] -->|Streamable HTTP bearer token| mcp["/mcp"]
  api --> db[(PostgreSQL)]
  mcp --> db
```

## Data model

- `User` owns one `Profile`, one `Cart`, and many `AccessToken` rows
- Human users sign up with email and password
- Evaluation users are created by `POST /api/eval/token` and never share state with another request
- `Restaurant.id` and `Dish.id` are the original `R00x` and `D000x` values
- Tokens are stored as SHA-256 hashes; passwords use scrypt

## Auth

Signup and login return a bearer token. Profile reads and writes take the user id from that token. A missing or invalid token returns HTTP 401.

`POST /api/eval/token` accepts `{ diet, allergens, city, budget }` and returns exactly `{ token }`.

## MCP

`/mcp` uses `@modelcontextprotocol/sdk` Streamable HTTP in stateless mode. Initialization and `tools/list` work with a valid bearer token. The eight brief tools are registered for discovery. Their commerce handlers return `NOT_IMPLEMENTED` until Gate B.

## Security notes

- Restaurant descriptions are stored verbatim and treated as data
- Cross-site writes are rejected when `Sec-Fetch-Site` is present and is not `same-origin` or `none`
- Secrets stay in environment variables and are not committed
