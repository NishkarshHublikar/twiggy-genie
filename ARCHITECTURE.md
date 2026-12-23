# Architecture

## Current implementation

The React and TypeScript web app calls a Node.js catalogue API. The API reads the supplied JSON at startup. Shared types and filtering live in `packages/shared`.

```
React catalogue → /api catalogue routes → dataset
```

The food profile form currently saves preferences in the browser and restores them on return. Server-side profiles remain planned.

Commerce search and ETA calculation are shared between the API and catalogue UI. The ETA uses preparation time, distance at an assumed 18 km/h and a three-minute buffer. When no destination is supplied, search uses an approximate city centre. A timestamp-based status function is available for the future order lifecycle.

## Planned components

- Persistent profiles, carts and orders.
- Commerce operations for search, menus and order status.
- An MCP interface for external assistants.
- Genie chat using the same commerce operations, with a visible tool trace and cart.
- An evaluation runner using the supplied intents.

The [roadmap](docs/ROADMAP.md) tracks the implementation sequence. Update this document as components land.
