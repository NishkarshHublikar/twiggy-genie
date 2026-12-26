# Deployment

Twiggy Genie runs as a single Node.js 22+ process that serves:
- the built React SPA (`apps/web/dist`),
- the REST commerce, account, and evaluation-token APIs (`/api/*`), and
- the remote Streamable HTTP MCP endpoint (`/mcp`).

Because it uses Node's built-in `node:sqlite`, choose a container or Node host with a writable disk (persistent volume recommended for multi-user state across restarts).

## Included hosting configs

- [Dockerfile](../Dockerfile) — multi-stage `node:22-slim` image building the frontend and running `npm start` on `PORT` (default `3001`).
- [render.yaml](../render.yaml) — Render Blueprint using the Dockerfile with health check `/api/health` and auto-generated `EVAL_TOKEN_SECRET`.
- [Procfile](../Procfile) — standard `web: npm start` process definition for Railway, Fly.io, Heroku-compatible hosts, etc.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | No (default `3001`) | HTTP port |
| `TWIGGY_DEMO_DB` | Recommended | Path to SQLite database file (mount on a persistent volume in production) |
| `GENIE_PROVIDER` | No (`rules` or `gemini`) | `gemini` enables live Gemini function calling; `rules` uses the zero-cost local engine |
| `GEMINI_API_KEY` | If `gemini` | Google AI Studio API key |
| `GEMINI_MODEL` | No | Default `gemini-3.5-flash-lite` |
| `EVAL_TOKEN_SECRET` | Recommended | Secret header (`X-Eval-Secret`) allowing automated evaluators to mint isolated Bearer tokens via `POST /api/eval/token` |
| `ALLOW_PUBLIC_EVAL_TOKENS` | No (`false`) | Allow unauthenticated creation of ephemeral eval tokens only in disposable sandboxes |

## One-step Render deployment

1. Push the repository to GitHub (already at `https://github.com/NishkarshHublikar/twiggy-genie`).
2. In Render, choose **New → Blueprint** and select this repository (`render.yaml` is detected automatically).
3. Add `GEMINI_API_KEY` (and set `GENIE_PROVIDER=gemini` if you want live Gemini chat on the public host).
4. Optional for persistence across deploys: attach a Render Disk at `/data` and set `TWIGGY_DEMO_DB=/data/twiggy.sqlite`.
5. After deploy, verify:
   - `GET https://<your-url>/api/health` returns `{"status":"ok"}`.
   - `POST https://<your-url>/mcp` without auth returns `401` with `WWW-Authenticate: Bearer`.
   - `POST https://<your-url>/api/eval/token` with `X-Eval-Secret: <secret>` returns a `twg_eval_...` Bearer token and `mcp_url`.

## Local Docker run

```sh
docker build -t twiggy-genie .
docker run --rm -p 3001:3001 \
  -e EVAL_TOKEN_SECRET=local-dev-secret \
  -e GENIE_PROVIDER=rules \
  -v twiggy-data:/data \
  twiggy-genie
```
