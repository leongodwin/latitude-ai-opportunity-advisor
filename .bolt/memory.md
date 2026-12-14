# Project memory

## Product intent & audience

- Full-stack web app: React (Vite) frontend + Node/Express API with sign-up/sign-in and an AI assistant feature.
- User's goal this session: make the existing repo runnable in the Bolt environment.

## Brand personality & voice

- No explicit brand signals yet.

## Visual design & UX direction

- No visual/UX details inferred yet; auth screens (sign-up/sign-in) exist as primary flows.

## Decisions, constraints & rationale

- Bolt cannot run Docker Postgres, so the API now self-hosts an embedded Postgres (PGlite + socket server) when no `DATABASE_URL` is set; data persists on disk across reloads.
- Migrations refactored: `migrate.ts` exposes reusable `runMigrations`, called by the API at boot; standalone `db:migrate` script still works. All 25 migrations apply on first start.
- Three previously required env vars now fall back to safe dev defaults; one of them remains required in production mode.
- DB pool initialization made lazy (was at import time) because pool creation must wait until PGlite is running; dynamic-import caching was rejected.
- API origin check relaxed to accept Bolt's preview origin (different from API origin) while still rejecting genuinely malicious cross-site requests.
- API dev port pinned in start script to avoid collision with the platform-reserved web port (Bolt pre-sets a web port env var).
- Verified working: stack boots, health check, account creation, sign-in from preview-style address, full production build passes.

## Open questions & assumptions

- AI assistant feature requires a provider key added via environment settings before it will respond; user hasn't provided one yet.
- Assumes embedded Postgres fallback is acceptable for development; external Postgres config path remains intact for production.