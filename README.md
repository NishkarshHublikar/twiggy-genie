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

## Production build

Run `npm run build` followed by `npm start`. The production process serves the built web app and API on `PORT` (default 3001). A `Procfile` is included for hosts that support a web process.

Use Node.js 22.18 or newer. Set `TWIGGY_DEMO_DB` to a file on a persistent volume if the host provides one. Without persistent storage, demo data may disappear when the process restarts. Configure Gemini environment variables on the host if using model mode.

The current app uses one shared demo workspace. A production multi-user release still requires the outstanding account and remote MCP integrations listed below. Use synthetic demo data only.

## Features

- Browse 120 restaurants and 3,000 dishes across six cities.
- Filter by city, cuisine, price, rating, vegetarian options and delivery ETA.
- Set food preferences and a delivery address. The address stays in browser storage.
- Add items, review totals, place demo orders and track or cancel them.
- Use Genie’s streaming chat for multi-turn cart edits and order previews. Model-backed and local rules modes are available.
- View tool activity and the live cart in the chat.

## Local MCP

Run the stdio server from the repository directory with

```sh
node apps/api/src/mcp-stdio.ts
```

An MCP client can launch that command with the repository as its working directory. The API and MCP process share `.local/twiggy.sqlite`. Set `TWIGGY_DEMO_DB` to use another database path.

The local server exposes search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order and cancel_order.

## Model-backed Genie

The default is local rules mode. For Gemini-backed Genie, create an API key in [Google AI Studio](https://aistudio.google.com/api-keys), then create a local `.env` file in the repository root with

```dotenv
GENIE_PROVIDER=gemini
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
```

Start with `npm run dev`. Existing environment variables take precedence over the file. The example key is a placeholder. The default model is `gemini-3.5-flash-lite` and can be changed to a model available to your project.

Google lists free input and output for this model on its limited free tier. Availability and quotas depend on the project and region. Paid-tier usage can incur charges. Check [Google pricing](https://ai.google.dev/gemini-api/docs/pricing) before enabling billing. Free-tier content may be used to improve Google products, so avoid sensitive data.

Model mode sends chat messages, food preferences and relevant tool results to Google. Genie uses the same local MCP tools through an in-memory client and streams responses. The local rules mode remains available by setting `GENIE_PROVIDER=rules`.

Automated tests use simulated model streams. A live Gemini request requires your key and has not been verified in this workspace.

## Evaluation

`npm run eval` runs all 40 supplied intents against fresh in-memory demo stores and writes [results](docs/eval-results.json). The runner measures task checks, observed cart constraint violations, tool calls and latency. The local engine makes no model API calls, so model cost is zero. Infrastructure costs are excluded.

## Project progress

See the [daily log](docs/PROGRESS.md), [roadmap](docs/ROADMAP.md) and [architecture](ARCHITECTURE.md). The original dataset and field guide are in [data](data/README.md).

## Release status

The database contains one shared demo workspace. Accounts, per-user data, the evaluation token endpoint and remote Streamable HTTP MCP remain pending. Local MCP and optional model-backed chat are available for development. Deployment and full challenge verification remain pending.
