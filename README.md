# Twiggy Genie

Food discovery and ordering for Twiggy, built in daily milestones. The current milestone provides a typed catalogue API and a responsive restaurant browser.

## Run locally

Use Node.js 22.18 or newer and npm.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. The catalogue API runs on port 3001. To run checks and build the web app, use

```sh
npm test
npm run build
```

## What works today

- 120 restaurants and 3,000 dishes from the supplied dataset across six cities.
- City, cuisine and text filters, restaurant menus and a responsive layout.
- Read-only catalogue endpoints at `/api/restaurants`, `/api/dishes` and `/api/restaurants/:id/menu`. Restaurant search accepts `city`, `cuisine` and `q`.
- Shared TypeScript types and catalogue tests.
- A food profile form with city, address, diet, allergens and budget. Preferences are saved in the current browser.
- Commerce search at `/api/search` accepts `city`, `q`, `cuisine`, `max_price`, `min_rating`, `max_eta`, `veg` and optional `lat` and `lng` coordinates. ETA defaults to an approximate city centre.
- The catalogue supports a browser-local cart and simulated order history. The review screen calls `POST /api/demo/preview` with a cart and food preferences.

## Project progress

See [the daily log](docs/PROGRESS.md), [the roadmap](docs/ROADMAP.md) and [architecture](ARCHITECTURE.md). Each working day should end with a dated log entry, passing checks and a focused Git commit pushed to the project repository.

## Data

The original field guide and intents are in [data/README.md](data/README.md) and [data/intents.json](data/intents.json). Restaurant and dish IDs are preserved. The source was the Twiggy Genie v1 challenge dataset.

## Status

Day 03 adds cart previews and browser-local demo orders. Account integration, server-side profiles and orders, MCP, Genie chat, evaluations and deployment remain on the roadmap. The test-token endpoint is not available yet.
