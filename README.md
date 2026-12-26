# Twiggy Genie

Food discovery and ordering platform for Twiggy — built with a React frontend, Node.js 22+ API (built-in `node:sqlite`), per-user accounts, local stdio and remote Streamable HTTP MCP servers, and a live Gemini-backed Genie ordering assistant with a zero-cost rules fallback.

Repository: https://github.com/NishkarshHublikar/twiggy-genie

## Run locally

Requires **Node.js 22.18+** and npm.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. The API and `/mcp` server run on port `3001` (proxied by Vite).

Run verification checks:

```sh
npm test                 # 34 automated tests
npm run build            # TypeScript check + Vite production bundle
npm run eval             # 40-intent benchmark + 8-restaurant injection audit
npm run smoke:production # Isolated production server, auth, eval-token & remote MCP check
```

## Production build & hosting

```sh
npm run build
npm start
```

The production server serves the built web app, REST API (`/api/*`), and remote Streamable HTTP MCP server (`/mcp`) from a single process on `PORT` (default `3001`). Ready-to-use configs are included: [Dockerfile](Dockerfile), [render.yaml](render.yaml), and [Procfile](Procfile). See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for environment variables and hosting steps.

## Key features

- **Catalogue**: 120 restaurants (`R001`–`R120`) and 3,000 dishes (`D0001`–`D3000`) across 6 Indian cities with filtering by city, cuisine, price, rating, vegetarian options, and delivery ETA.
- **Accounts & persistent profiles**: Individual signup, sign-in, and sign-out (`scrypt` password hashing, `HttpOnly` session cookies, Bearer tokens). Each account has strictly isolated cart, persistent delivery address, diet/allergen preferences, order confirmations, order history, and Genie conversation. A shared demo workspace remains available without signing in.
- **Commerce lifecycle**: Closed-restaurant blocking, single-restaurant carts, catalogue-priced totals (₹29 delivery + ₹5 platform fee), distance + prep ETA, expiring cart-versioned confirmations, cross-city guard, high-value (>₹2,000) double confirmation, simulated order progression (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`), and cancellation before preparation.
- **Genie AI agent**: Streaming chat with tool-activity trace and live cart panel. Supports live **Gemini** function calling over MCP (`GENIE_PROVIDER=gemini`) and a zero-cost deterministic **rules** engine (`GENIE_PROVIDER=rules`). Enforces budget, ETA, diet, allergen, spice, and prompt-injection safety before previews and confirmation.
- **MCP servers (stdio + remote Streamable HTTP)**: Exposes 8 typed tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`).

## Remote MCP & evaluation token contract

1. **Issue an evaluation token**: `POST /api/eval/token`
   - Authenticated via either a logged-in session/Bearer token **or** header `X-Eval-Secret: <EVAL_TOKEN_SECRET>`.
   - Optional body: `{ "label": "eval-run", "fresh": true, "profile": { "city": "Bengaluru", "diet": "veg", "allergens": ["peanut"], "budget": 500 } }`.
   - Returns `201`: `{ token, token_type: "Bearer", expires_at, label, user_id, mcp_url, profile }`.
2. **Connect via Streamable HTTP**: `<origin>/mcp` with header `Authorization: Bearer <token>`.
   - Missing, invalid, expired, or revoked tokens return `401` with `WWW-Authenticate: Bearer`.
   - Each token operates inside its strictly isolated user workspace.
3. **Revoke a token**: `DELETE /api/eval/token` with `Authorization: Bearer <token>`.

Signed-in users can also issue and copy a Bearer token directly from the **Account & profile** page in the UI.

## Local MCP (stdio)

```sh
node apps/api/src/mcp-stdio.ts
```

Shares `.local/twiggy.sqlite` (override with `TWIGGY_DEMO_DB` and optional `TWIGGY_USER_ID`).

## Gemini configuration

Create a `.env` file in the repository root (see [.env.example](.env.example)):

```dotenv
GENIE_PROVIDER=gemini
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
EVAL_TOKEN_SECRET=replace_with_a_random_secret
```

Get a key from [Google AI Studio](https://aistudio.google.com/api-keys). Free-tier quotas apply (e.g., 15 RPM on `gemini-3.5-flash-lite`). Use synthetic demo data only on free tiers. Set `GENIE_PROVIDER=rules` to run without an API key.

## Evaluation & documentation

- [Evaluation report](docs/EVALUATION.md) & [raw results](docs/eval-results.json) — 35/40 direct passes, 5/40 dataset-infeasible safely refused, 0 actionable failures, 0 constraint violations, 8/8 prompt-injection audit passed.
- [Architecture](ARCHITECTURE.md)
- [Deployment guide](docs/DEPLOYMENT.md)
- [Daily progress](docs/PROGRESS.md) & [roadmap](docs/ROADMAP.md)
- [Original dataset guide](data/README.md)

## Submission links

- GitHub repository: https://github.com/NishkarshHublikar/twiggy-genie
- Public deployment URL: *Pending host account connection (see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md))*
- Demo walkthrough: Sign up on **Profile** → save city/diet/allergens/address → issue a Bearer MCP token or open **Genie** → ask for a meal within budget/allergens → review preview and reply `yes` to place the simulated order → track or cancel in **Cart → Order history**.
