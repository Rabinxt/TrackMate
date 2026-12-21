# TrackMate AI

Describe a goal in plain language and get an editable, trackable plan. AI-powered personal learning, goal and progress tracking.

**Status:** foundation (Phase 1). See [PROJECT_STATUS.md](PROJECT_STATUS.md) for progress and the roadmap.

## Quick start

Requires Node.js ≥ 22.12 and a MongoDB replica set (an Atlas free cluster, or `npm run db:memory` for an offline in-memory one).

```sh
npm install
cp server/.env.example server/.env   # set MONGODB_URI
npm run dev                          # http://localhost:5173
```

| Command | |
|---|---|
| `npm run dev` | API (:5000) + client (:5173, proxies `/api`) |
| `npm test` | all unit and API tests |
| `npm run typecheck` · `npm run lint` · `npm run format` | static checks |
| `npm run build` · `npm start` | production build; one service serving the API and the SPA |

## Layout

`client/` React + Vite SPA · `server/` Express API · `shared/` Zod schemas and pure domain logic · `docs/` design docs

## Docs

[Product spec](PROJECT_PLAN.md) · [Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE.md) · [API](docs/API.md) · [Development](docs/DEVELOPMENT.md)
