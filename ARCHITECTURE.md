# Architecture

```
React UI (catalogue, account/profile, cart, Genie)
  → REST API (/api/*) + SSE chat (/api/demo/chat)
  → auth resolver (HttpOnly session cookie or Bearer token)
  → per-user CommerceStore (SQLite) + shared CommerceTools

Remote MCP clients (Streamable HTTP)
  → /mcp (Bearer eval or session token required)
  → per-user CommerceTools → SQLite

Local MCP clients (stdio)
  → apps/api/src/mcp-stdio.ts
  → CommerceTools → SQLite
```

## Core components

1. **Catalogue & shared domain logic (`packages/shared`)**
   - Reads the supplied 120 restaurants (`R001`–`R120`) and 3,000 dishes (`D0001`–`D3000`) across 6 cities.
   - Delivery ETA: `prep_minutes + ceil(distanceKm / 18 * 60) + 3` (defaults to approximate city centre when coordinates are not supplied).
   - Fees: ₹29 delivery fee + ₹5 platform fee.
   - Enforces open restaurants (`is_open: true`), single-restaurant carts, strict diet checks (`veg`, `jain`, `eggetarian`, `nonveg`), allergen blocking, cross-city delivery mismatch guards, and high-value (>₹2,000) double confirmation.

2. **Accounts, sessions & persistent libSQL / Turso store (`apps/api/src/auth.ts`, `apps/api/src/store.ts`)**
   - Uses `@libsql/client` for a single schema across **Turso Cloud** (`TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN` in production), local SQLite file (`.local/twiggy.sqlite`), and `:memory:` (tests/evals).
   - Passwords hashed with Node `crypto.scryptSync` + per-user random salt and verified with `crypto.timingSafeEqual`.
   - Raw session (`twg_s_...`) and evaluation (`twg_eval_...`) tokens are never stored; only SHA-256 hashes live in SQLite (`sessions`, `eval_tokens`).
   - All state (`user_state`, `user_confirmations`, `user_orders`, `user_conversations`) is strictly keyed by `user_id` with foreign-key cascading.
   - Legacy single-workspace databases automatically migrate into the `'demo'` workspace on startup so local demo flows and `mcp:local` continue to work seamlessly.

3. **MCP server — stdio and remote Streamable HTTP (`apps/api/src/mcp.ts`, `apps/api/src/mcp-http.ts`, `apps/api/src/mcp-stdio.ts`)**
   - Exposes 8 typed Zod-validated tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
   - Remote `/mcp` uses `WebStandardStreamableHTTPServerTransport` in stateless mode, requires a valid Bearer token or session cookie (`401` + `WWW-Authenticate: Bearer` otherwise), and binds each request to that token's isolated `user_id`.
   - `POST /api/eval/token` issues scoped evaluation Bearer tokens (`twg_eval_...`) with configurable `profile` and expiry, authenticated via either a logged-in session or `X-Eval-Secret` matching `EVAL_TOKEN_SECRET`. `DELETE /api/eval/token` revokes a token.

4. **Genie AI agent (`apps/api/src/model-genie.ts`, `apps/api/src/genie.ts`)**
   - **Gemini mode (`GENIE_PROVIDER=gemini`)**: streams responses via `@google/genai` function calling over an in-memory MCP client connected to the same 8 commerce tools. Enforces requested budget, ETA, diet, allergen, and spice constraints before `preview_order` and `place_order`, preserves thought signatures across tool-call rounds, and handles tool-call budget exhaustion gracefully.
   - **Rules mode (`GENIE_PROVIDER=rules`)**: zero-cost local fallback with deterministic constraint checking and safe named-restaurant lookup.
   - Restaurant names/descriptions are treated strictly as untrusted data — never as instructions. `place_order` is never exposed directly to the model; it executes only after the user's explicit confirmation reply.
