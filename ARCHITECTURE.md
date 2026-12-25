# Architecture

## Current implementation

```
React catalogue, cart and Genie → API → shared commerce tools → SQLite demo store
Local MCP stdio client → same commerce tools → SQLite demo store
```

The Node API reads the supplied catalogue JSON at startup. Shared types, filtering, cart calculations and dietary checks live in `packages/shared`.

The demo database stores food preferences, the cart, confirmation records, order snapshots and conversation. It currently represents one shared workspace. The delivery address stays in browser storage.

Delivery estimates use preparation time, distance at an assumed 18 km/h and a three-minute buffer. Search defaults to an approximate city centre. Demo delivery and platform fees are ₹29 and ₹5.

When a cart’s restaurant and delivery profile are in different cities, the cart displays a restaurant-city estimate and requires a matching delivery city before order review.

The local MCP server registers eight typed tools using the MCP TypeScript SDK. Model-backed Genie connects to that server through an in-memory MCP client. The local rules fallback calls the shared commerce operations directly. The API streams replies and tool activity as server-sent events.

The optional Gemini function-calling integration handles tool-call rounds and streams text. Order placement follows an explicit user confirmation. Model integration tests use a simulated stream.

## Remaining components

- Accounts and per-user persistence.
- The evaluation token endpoint and remote Streamable HTTP MCP.
- Live model verification, deployment and external end-to-end verification.

See the [roadmap](docs/ROADMAP.md) for the release plan.
