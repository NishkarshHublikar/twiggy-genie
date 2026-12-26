# Daily roadmap

The target is five working days. All mandatory engineering work is complete through Day 04; Day 05 is reduced to hosting deployment (connecting a host account), final URL smoke verification, and submission links.

| Day | Milestone | Status |
| --- | --- | --- |
| 01 | Setup and catalogue | Complete |
| 02 | Profile form, search, ETA and status simulation | Complete |
| 03 | Commerce, local MCP, Genie and initial evals | Complete |
| 04 | Accounts, remote HTTP MCP, eval tokens, constraints, live Gemini verification, and full eval audit | Complete |
| 05 | Deployment URL verification and final submission commit | Ready |

## Brief coverage

| Requirement | Current state |
| --- | --- |
| M1 Accounts and profiles | Individual signup/login/logout, scrypt password hashing, `HttpOnly` sessions + Bearer tokens, and per-user persistent server-side profiles (including delivery address) implemented and tested |
| M2 Commerce API and lifecycle | Verified against brief: exact IDs (`R001`/`D0001`), closed-restaurant rejection, ETA, fees, order lifecycle (`PLACED` → `DELIVERED`), cancellation guard, confirmation expiry/versioning, cross-city guard, and high-value double confirmation |
| M3 MCP tools and test-token contract | Local stdio and remote Streamable HTTP `/mcp` implemented with 8 typed tools, strict per-user isolation, `401` enforcement, and `POST`/`DELETE /api/eval/token` contract |
| M4 Genie conversation | Gemini live multi-turn verified (clarify, constrained search/preview, explicit confirmation, allergen refusal, cross-city refusal, prompt-injection resistance) plus zero-cost rules fallback |
| M5 Ordering constraints | Diet, listed/requested allergens (including hyphenated phrases), currency formats, budget, ETA, spice, and prompt-injection safety enforced and regression tested |
| M6 Evaluation metrics and results | 40 intents evaluated: 35 direct passes, 5 dataset-infeasible safely refused, 0 actionable failures, 0 constraint violations, 8/8 prompt-injection audit passed. Documented in [EVALUATION.md](EVALUATION.md) |
