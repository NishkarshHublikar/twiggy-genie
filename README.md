# Twiggy Genie

Food discovery and ordering for Twiggy. The current build includes a catalogue, persistent local demo commerce, local MCP tools and Genie chat.

## Run locally

Use Node.js 22.18 or newer and npm.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. The API runs on port 3001. Run checks with

```sh
npm test
npm run build
npm run eval
```

## Features

- Browse 120 restaurants and 3,000 dishes across six cities.
- Filter by city, cuisine, price, rating, vegetarian options and delivery ETA.
- Set food preferences and a delivery address. The address stays in browser storage.
- Add items, review totals, place demo orders and track or cancel them.
- Use Genie’s streaming, rule-based chat for multi-turn cart edits and order previews.
- View tool activity and the live cart in the chat.

## Local MCP

Run the stdio server from the repository directory with

```sh
node apps/api/src/mcp-stdio.ts
```

An MCP client can launch that command with the repository as its working directory. The API and MCP process share `.local/twiggy.sqlite`. Set `TWIGGY_DEMO_DB` to use another database path.

The local server exposes search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order and cancel_order.

## Evaluation

`npm run eval` runs all 40 supplied intents against fresh in-memory demo stores and writes [results](docs/eval-results.json). The runner measures task checks, observed cart constraint violations, tool calls and latency. The local engine makes no model API calls, so model cost is zero. Infrastructure costs are excluded.

## Project progress

See the [daily log](docs/PROGRESS.md), [roadmap](docs/ROADMAP.md) and [architecture](ARCHITECTURE.md). The original dataset and field guide are in [data](data/README.md).

## Release status

The database contains one shared demo workspace. Accounts, per-user data, the evaluation token endpoint and remote Streamable HTTP MCP remain pending. The local MCP server and rule-based chat are available for development. Deployment and full challenge verification remain pending.
