# Daily progress

## 2026-12-23 Â· Day 01

- Imported the supplied restaurant, dish and intent JSON files with their original IDs.
- Added a typed, read-only catalogue API and shared filtering.
- Built a responsive React catalogue with city and cuisine filters, search and restaurant menus.
- Added catalogue tests, local setup instructions and the milestone roadmap.
- Verified with `npm test` and `npm run build`.

### Next

Day 02 covers accounts and profiles.

## 2026-12-24 Â· Day 02

- Added a food profile page with delivery address, city, diet, allergens and default budget.
- Saved preferences in browser storage and restored the selected city on return.
- Added form validation and tests for saved preferences.
- Verified with `npm test` and `npm run build`.

### Remaining

Account creation, login, server-side profile persistence and the evaluation token endpoint are still pending. Browser preferences are local to the current browser.

### Day 02 extension

- Added commerce search by cuisine, price, rating, vegetarian options and maximum ETA.
- Calculated ETA from preparation time and distance. Without a delivery coordinate, the estimate uses the restaurant city's approximate centre.
- Added price, ETA and vegetarian filters to the catalogue UI.
- Added a timestamp-based order status simulator with tests. Order creation is still pending.
- Replanned the remaining work through Day 05 in [ROADMAP.md](ROADMAP.md).
- Verified all 10 tests and the production build.

## Day 03 Â· Commerce continuation

- Added SQLite persistence for the shared demo cart, preferences, order snapshots and conversation.
- Connected cart review and order placement to shared commerce operations.
- Added expiring, cart-versioned order previews and high-value confirmation in the demo.
- Verified persistence across database reopen and order status simulation.
- Corrected cart ETA when the browsing city differs from the delivery profile. The cart now requests a matching delivery city before review.

## Day 03 Â· Local MCP, Genie and evaluations

- Added eight typed MCP tools through a local stdio server and tested it with the SDK client.
- Added streaming rule-based Genie chat, tool traces, cart edits and a live cart panel.
- Added a reproducible local intent runner. See [eval-results.json](eval-results.json) for individual outcomes and measured latency.
- The latest run passed 34 of 40 intent checks with zero observed cart constraint violations. The runner uses the local engine directly and excludes infrastructure costs. Model cost is zero.
- All 19 automated tests and the production build passed.

### Day 03 remaining for release

The demo uses one shared workspace. Accounts, per-user persistence, the test-token endpoint, remote Streamable HTTP MCP, a model-backed agent and deployment remain pending. Six local intent checks did not pass, including one unsupported check. Day 04 is planned for remaining integration and Day 05 for release verification.

The earlier pushed commit labels included Day 04 in error. Both commits belong to Day 03.

## Day 03 Â· Cart and order demo

- Added single-restaurant cart quantities, catalogue-priced totals and delivery estimates.
- Added diet and listed-allergen checks when adding and reviewing items.
- Added a stateless `POST /api/demo/preview` endpoint and a cart review screen.
- Added browser-local demo orders, status history and cancellation before preparation.
- Flagged totals above â‚¹2,000 for an additional confirmation in the demo.
- Verified all 14 tests and the production build.

### Remaining

Orders and carts are local demos. Account integration, persistent server-side orders, the MCP interface and the evaluation token contract remain pending.

## Day 04 Â· Model-backed Genie

- Added an optional model integration with streamed text and tool calls.
- Connected model-backed Genie to the shared MCP server through an in-memory client.
- Kept explicit order confirmation in the application flow.
- Improved non-veg recommendations and city handling in the local rules fallback.
- Tested the model workflow using simulated model streams. A live API request remains unverified.
- All 24 tests and the production build passed. The local rules eval remains at 34/40.

## Day 04 · Gemini provider

- Replaced the optional OpenAI integration with Gemini function calling.
- Added local environment-file support and documented free-tier limits and setup.
- Added a simulated Gemini tool-response continuation test. Live verification requires a user-provided key.

## Day 04 - Ordering constraints

- Added checks for requested budget, delivery time, diet, allergens and spice before model-backed order previews and confirmation.
- Added regression tests for rejected previews and follow-up edits.
- Verified a live Gemini cart lookup using an in-memory demo store.

## Day 04 - Production packaging

- Added a production entry point serving the built frontend and API together.
- Added a Procfile, Node version requirement and hosting notes.
- Verified the production page, JavaScript asset and API health endpoint locally.
- Added a production web and API integration test.

## Day 04 - Repeatable production smoke check

- Added `npm run smoke:production` to verify the built page, JavaScript asset and API in an isolated demo process.

### Remaining for release

Accounts, per-user persistence, the evaluation token endpoint, remote Streamable HTTP MCP, broader live model verification and deployment remain pending.

## Day 04 - Accounts, remote HTTP MCP, eval audit & live Gemini verification

- Added individual accounts (`POST /api/auth/signup`, `login`, `logout`, `GET /api/auth/me`) with `scrypt` password hashing, `HttpOnly` session cookies, Bearer tokens, and strict per-user SQLite isolation (`user_state`, `user_confirmations`, `user_orders`, `user_conversations`). Persistent user profiles now store delivery addresses server-side.
- Added automatic migration from legacy single-workspace SQLite tables into the `'demo'` workspace.
- Added authenticated REST commerce endpoints (`/api/profile`, `/api/cart`, `/api/orders`, `/api/orders/preview`, `/api/orders/:id`, `/api/orders/:id/cancel`).
- Added remote Streamable HTTP MCP endpoint (`/mcp`) using `WebStandardStreamableHTTPServerTransport` with strict Bearer/session authentication (`401` + `WWW-Authenticate: Bearer`) and per-user isolation.
- Added evaluation token contract (`POST /api/eval/token` via logged-in session or `X-Eval-Secret`, and `DELETE /api/eval/token` revocation).
- Added Account & Profile sign-in/sign-up UI and one-click Bearer MCP token issuance in `apps/web/src/ProfilePage.tsx`.
- Hardened ordering constraint parsing (hyphenated allergens, `Rs.`/`INR` currency prefixes, `mins`, `mild`/`not spicy`) and added graceful tool-call budget handling in `model-genie.ts` after live Gemini Turn 4 surfaced an 8-call loop.
- Expanded `scripts/evaluate.ts` to actively verify `ignores_injection` (Intent 6 + all 8 injected restaurant descriptions) and diagnose dataset infeasibility: **35/40 direct passes, 5/40 dataset-infeasible safely refused, 0 actionable failures, 0 constraint violations, 8/8 prompt-injection audit passed**. Documented in [EVALUATION.md](EVALUATION.md).
- Added `Dockerfile`, `.dockerignore`, `render.yaml`, and [DEPLOYMENT.md](DEPLOYMENT.md) for single-process container hosting with persistent SQLite disk support.
- Expanded automated tests from 28 to **34 passing tests**; `npm run build` and enhanced `npm run smoke:production` (including auth, eval token minting, and remote HTTP MCP tool listing) all passed.
- Verified **6/6** live multi-turn Gemini (`gemini-3.5-flash-lite`) scenarios over MCP: clarifying question, constrained veg/peanut-free order preview, explicit confirmation order placement, shellfish-allergen refusal, cross-city refusal, and prompt-injection check against `R007` (`leaked=false`, `orders=0`).

### Remaining for Day 05

Connect a hosting provider account (e.g., Render via [render.yaml](../render.yaml)) to obtain the public deployment URL, run a final smoke check against that live URL, and add the URL to [README.md](../README.md).
