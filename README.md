# UrbanPulse

UrbanPulse is a civic public-space reporting and intelligence app. It combines a React/Vite frontend with an Express API and SQLite database. In production, Express serves both the built frontend and API from one origin.

## Roles

- **Citizen:** submit issue reports with photos, rate places, confirm community reports, browse the map and heat map, and plan safe routes.
- **NGO:** review, verify, accept, and update reports in its registered category; view impact reports.
- **Authority:** manage report assignments and status, review public-space data, and view impact reports.
- **Admin:** manage accounts and places, inspect audit history, and view impact reports.

## Features

- Issue reporting, photo uploads, quick-report photo capture, community confirmations, and report history.
- Public-space map, ratings, safety/quality scores, issue-density heat map, and score trends.
- Backend-only walking-route lookup with route alternatives, rating-based safety estimates, and confidence warnings.
- NGO impact dashboards and downloadable PDF reports.
- English and Tamil interface, dark mode, and voice input.
- Role-protected API with validation, rate limits, and account authentication.

Safety-route values are estimates derived from citizen ratings and reports; they are not a guarantee of safety.

Safe Route defaults to the FOSSGIS public OSRM-compatible walking demo at `routing.openstreetmap.de/routed-foot`. This shared public service has no availability guarantee; use it courteously rather than for high-volume traffic. UrbanPulse serializes upstream requests to at most one per second, limits each user to 10 requests per minute, and caches routes for five minutes. The provider may change its service limits or availability; configure `ROUTING_BASE_URL` to use another compatible service.

## Local setup

Requirements: Node.js 22.x and npm.

1. Install dependencies with `npm ci`.
2. Copy `.env.example` to `.env`.
3. Configure `JWT_SECRET` with at least 32 characters. To seed demo data locally, set `SEED_DEMO_DATA` to true and configure the demo-password variables listed below.
4. Run `npm run dev` for the Vite development server and Express API, or run `npm run server` and `npm run client` separately.

The Vite development server proxies `/api` and `/uploads` to Express. In production, the frontend uses the same-origin relative `/api` path by default. `VITE_API_BASE_URL` is an optional build-time override.

## Environment variables

The following names are supported; keep credentials in environment configuration and never commit them.

| Name | Purpose |
| --- | --- |
| `NODE_ENV` | Select development or production behavior. |
| `PORT` | HTTP port; Render supplies this automatically. |
| `JWT_SECRET` | Signing key for authentication tokens; at least 32 characters. |
| `DB_PATH` | SQLite database file location. |
| `FRONTEND_URL` | The single allowed CORS origin. |
| `GEOCODER_USER_AGENT` | Identifies backend place-search requests. |
| `ROUTING_BASE_URL` | OSRM-compatible walking router base URL; defaults to the FOSSGIS public demo. |
| `VITE_API_BASE_URL` | Optional frontend API base URL override at build time. |
| `AI_PROVIDER` | Selects the report-analysis provider. |
| `GEMINI_API_KEY` | Optional key when the Gemini provider is selected. |
| `DEMO_CITIZEN_PASSWORD` | Password for the optional seeded citizen account. |
| `DEMO_NGO_PASSWORD` | Password for the optional seeded NGO account. |
| `DEMO_AUTHORITY_PASSWORD` | Password for the optional seeded authority account. |
| `DEMO_ADMIN_PASSWORD` | Optional password for the seeded administrator account. |
| `ADMIN_EMAIL` | Email address for the optional seeded administrator. |
| `SEED_DEMO_DATA` | Enables demo accounts, places, ratings, score history, and reports. |
| `SEED_DEMO_ACCOUNTS` | Enables demo accounts without the other demo data in development. |

Production demo seeding is disabled unless `SEED_DEMO_DATA` is explicitly enabled. When enabled, set the citizen, NGO, and authority demo-password variables; admin seeding is optional and requires `DEMO_ADMIN_PASSWORD`.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm test` | Run the Node.js test suite. |
| `npm run build` | Build the frontend into `dist`. |
| `npm start` | Start Express; in production it serves `dist`, API routes, and uploads. |
| `npm run server` | Start Express for local development. |
| `npm run client` | Start the Vite development server. |
| `npm run dev` | Start Vite for local development. |

## API

All API paths are under `/api`.

| Path | Methods | Purpose |
| --- | --- | --- |
| `/auth/register`, `/auth/login`, `/auth/me` | `POST`, `GET` | Registration, sign-in, and current user. |
| `/reports` | `GET`, `POST` | List and create reports. |
| `/reports/:id`, `/reports/:id/history` | `GET` | Report details and history. |
| `/reports/:id/confirm`, `/accept`, `/verify`, `/status` | `POST`, `PATCH` | Confirm, accept, verify, or update reports. |
| `/reports/:id/department`, `/priority`, `/response`, `/resolve`, `/flag-fake` | `PATCH`, `POST` | Authority/NGO report actions. |
| `/reports/impact`, `/reports/impact/pdf` | `GET` | Impact metrics and PDF download. |
| `/locations`, `/locations/density`, `/locations/moderation` | `GET`, `POST` | Places, issue density, and moderation. |
| `/locations/:id/scores`, `/locations/:id/history`, `/locations/:id/status` | `GET`, `PATCH` | Place scores, trends, and status. |
| `/ratings` | `POST` | Submit a place rating. |
| `/scores` | `GET` | Get place score data. |
| `/geocode/search` | `GET` | Search for place names and addresses through the backend. |
| `/routes/safe` | `GET` | Get walking-route alternatives and safety estimates. |
| `/ngo/availability` | `GET`, `PUT` | NGO availability. |
| `/admin/users`, `/admin/locations`, `/admin/audit` | `GET`, `PATCH`, `POST` | Admin user, place, and audit tools. |
| `/notifications` | `GET`, `PATCH` | List and mark notifications read. |
| `/health` | `GET` | Service health check. |

Role permissions apply to protected endpoints. The browser does not call the routing provider directly.

## Render: one free web service

No deployment has been performed. For a future single-service Render setup:

1. Create a Render **Web Service** from the repository; do not create a separate static site.
2. Select the free plan. Use `npm ci && npm run build` as the build command and `npm start` as the start command.
3. Set `NODE_ENV`, `JWT_SECRET`, and `FRONTEND_URL` in the service environment. Set `FRONTEND_URL` to the service's public origin. Render supplies `PORT`.
4. Leave `SEED_DEMO_DATA` unset/false unless demo data is intentionally wanted. If enabled, also configure the demo-password variables.
5. Use `/api/health` as the health-check path. The app serves the SPA, APIs, and uploaded files on the same origin.

**Free hosting is ephemeral:** SQLite data and uploaded photos are on the service filesystem and can be lost on restart or redeploy. With `SEED_DEMO_DATA` enabled, startup recreates demo records on an empty database; user-created records and uploaded files are not durable. No paid services or API keys are required for the default configuration.

See [DEPLOYMENT_CHECKLIST.md](./DEPLOYMENT_CHECKLIST.md) before deploying.
