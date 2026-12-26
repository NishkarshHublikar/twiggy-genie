# Daily roadmap

The target is five working days. Day 05 is reserved primarily for verification and release, with remaining mandatory integration tracked explicitly.

| Day | Milestone | Status |
| --- | --- | --- |
| 01 | Setup and catalogue | Complete |
| 02 | Profile form, search, ETA and status simulation | Complete for the demo |
| 03 | Commerce, local MCP, Genie and initial evals | Persistent shared demo complete |
| 04 | Model-backed Genie and integration | Model integration and MCP client implemented with simulated-stream tests. Live Gemini cart lookup passed. Accounts, per-user persistence and remote MCP remain pending |
| 05 | Verification and release | Final checks and finishing commits after outstanding integration and hosting |

## Brief coverage

| Requirement | Current state |
| --- | --- |
| M1 Accounts and profiles | Shared demo preferences persisted; accounts and per-user profiles pending |
| M2 Commerce API and lifecycle | Shared demo persistence and lifecycle available |
| M3 MCP tools and test-token contract | Local stdio tools tested; remote HTTP and test tokens pending |
| M4 Genie conversation | Optional model-backed chat and local rules mode available. Live Gemini cart lookup passed; broader model evaluation pending |
| M5 Ordering constraints | Diet, listed allergens, budget and confirmation covered in demo. Full brief verification pending |
| M6 Evaluation metrics and results | 40 local intents run on Day 03; rerun during release verification |

Day 05 can stay mostly verification only if the remaining mandatory integration is completed beforehand. The current local build does not satisfy the full remote, per-user contract. Bonus features can wait.
