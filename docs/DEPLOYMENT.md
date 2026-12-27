# Deployment

Twiggy Genie runs as a single Node.js 22+ process that serves:
- the built React SPA (`apps/web/dist`),
- the REST commerce, account, and evaluation-token APIs (`/api/*`), and
- the remote Streamable HTTP MCP endpoint (`/mcp`).

Because it uses Node's built-in `node:sqlite`, `node:http`, and `crypto.scryptSync` with a persistent SQLite database file, **container hosting** (Render, Fly.io, Railway) is the best fit. Cloudflare Workers cannot deploy this app unchanged with Wrangler because Workers support only a subset of Node.js APIs and provide an ephemeral filesystem (adapting to Workers would require replacing `node:sqlite` with Cloudflare D1 and reworking the HTTP server).

## Included hosting configs

- [Dockerfile](../Dockerfile) — multi-stage `node:22-slim` image building the frontend, binding to `0.0.0.0`, running a built-in `/api/health` healthcheck, and starting `npm start` on `PORT` (default `3001`).
- [render.yaml](../render.yaml) — Render Blueprint using the Dockerfile with health check `/api/health` and auto-generated `EVAL_TOKEN_SECRET`.
- [fly.toml](../fly.toml) — Fly.io config (`bom` Mumbai region) with HTTPS, `/api/health` check, and persistent volume mount at `/data`.
- [Procfile](../Procfile) — standard `web: npm start` process definition for Railway or Heroku-compatible hosts.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | No (default `3001`) | HTTP port |
| `HOST` | No (default `0.0.0.0`) | Bind address |
| `TURSO_DATABASE_URL` | **Recommended (prod)** | Turso Cloud libSQL URL (e.g. `libsql://twiggy-genie-you.turso.io`). When set, all users, sessions, profiles, carts, orders, and Genie conversations persist in Turso Cloud across restarts and deploys. |
| `TURSO_AUTH_TOKEN` | **Recommended (prod)** | Turso Cloud database auth token |
| `TWIGGY_DEMO_DB` | Local fallback | SQLite file path when `TURSO_DATABASE_URL` is not set (default `.local/twiggy.sqlite`; `/tmp/twiggy.sqlite` on Render if Turso is not configured) |
| `GENIE_PROVIDER` | No (`gemini` in `render.yaml`) | `gemini` enables live Gemini function calling; `rules` uses the zero-cost local engine |
| `GEMINI_API_KEY` | If `gemini` | Google AI Studio API key |
| `GEMINI_MODEL` | No | Default `gemini-3.5-flash-lite` |
| `EVAL_TOKEN_SECRET` | Recommended | Secret header (`X-Eval-Secret`) allowing automated evaluators to mint isolated Bearer tokens via `POST /api/eval/token` |
| `ALLOW_PUBLIC_EVAL_TOKENS` | No (`false`) | Allow unauthenticated creation of ephemeral eval tokens only in disposable sandboxes |

## Persistent storage with Turso Cloud (free, recommended for Render)

1. Sign up free at https://turso.tech (no credit card required, 5 GB free).
2. Create a database named `twiggy-genie`.
3. Copy its **Database URL** (`libsql://...`) and generate a **Read/Write Auth Token**.
4. In Render → **twiggy-genie** service → **Environment**, set:
   - `TURSO_DATABASE_URL` = your `libsql://...` URL
   - `TURSO_AUTH_TOKEN` = your auth token
5. Click **Save, rebuild, and deploy**. The server automatically initializes all tables on startup and logs `Twiggy storage mode: turso`.

## One-step Render deployment

1. Push the repository to GitHub (already at `https://github.com/NishkarshHublikar/twiggy-genie`).
2. In Render, choose **New → Blueprint** and select this repository (`render.yaml` is detected automatically).
3. Add `GEMINI_API_KEY` (and set `GENIE_PROVIDER=gemini` if you want live Gemini chat on the public host).
4. Optional for persistence across deploys: attach a Render Disk at `/data` and set `TWIGGY_DEMO_DB=/data/twiggy.sqlite`.
5. After deploy, verify:
   - `GET https://<your-url>/api/health` returns `{"status":"ok"}`.
   - `POST https://<your-url>/mcp` without auth returns `401` with `WWW-Authenticate: Bearer`.
   - `POST https://<your-url>/api/eval/token` with `X-Eval-Secret: <secret>` returns a `twg_eval_...` Bearer token and `mcp_url`.

## One-command Fly.io deployment (with persistent SQLite volume)

```sh
fly launch --copy-config --no-deploy
fly volumes create twiggy_data --region bom --size 1
fly secrets set EVAL_TOKEN_SECRET="$(openssl rand -hex 24)" GEMINI_API_KEY="your_key" GENIE_PROVIDER="gemini"
fly deploy
```

## Local Docker run

```sh
docker build -t twiggy-genie .
docker run --rm -p 3001:3001 \
  -e EVAL_TOKEN_SECRET=local-dev-secret \
  -e GENIE_PROVIDER=rules \
  -v twiggy-data:/data \
  twiggy-genie
```
