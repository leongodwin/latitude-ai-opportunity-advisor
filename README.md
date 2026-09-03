# Latitude

Latitude is a consultant-first AI opportunity assessment platform. The current
build combines the interactive assessment experience with a self-hosted Node
API and PostgreSQL application layer for authenticated, multi-organisation work.

New users should start with the [Latitude User Guide](USER_GUIDE.md).

## Local setup

Requirements: Node.js 20+, npm, and Docker.

```powershell
Copy-Item .env.example .env
# Add OPENROUTER_API_KEY to .env.local when production AI is required.
docker compose up -d
npm install
npm run db:migrate
npm run dev
```

The web application runs at `http://localhost:5173`; the API runs at
`http://localhost:3001`. Vite proxies `/api` to the API during development.

If the API is unavailable, the sign-in screen surfaces the failure explicitly.
The **synthetic demonstration** remains available as a separate browser-local
mode and never writes to PostgreSQL.

## Production foundation

- Email/password accounts using Argon2id password hashing
- Random opaque session tokens stored only as SHA-256 hashes
- `HttpOnly`, `SameSite=Lax`, secure-in-production cookies
- Same-origin validation, security headers, JSON limits, and rate limiting
- Organisations with owner, admin, consultant, participant, and viewer roles
- Seven-day invitations for existing or new accounts
- Shared assessments with role checks and optimistic concurrency
- Attributable assessment comments, resolution workflow, and activity history
- Editable, hierarchical organisation knowledge with version conflict protection
- Workspace member roles, invitation register, and last-owner protections
- Organisation-controlled OpenRouter advisor with model fallback and per-attempt failure reporting
- Evidence-grounded, versioned reports with finalisation and print export
- Decision Room completion cockpit with readiness gates, next actions, and effort remaining
- Append-only business and security audit events
- Versioned SQL migrations and PostgreSQL health checks

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the API and Vite development server |
| `npm run dev:client` | Start only the browser-local demonstration |
| `npm run db:migrate` | Apply pending PostgreSQL migrations |
| `npm run build` | Build the client and production API |
| `npm test` | Run server security tests |
| `npm run lint` | Run TypeScript and React linting |
| `npm start` | Start the built API |

## Production operations

Set a unique `IP_HASH_SECRET`, serve `APP_ORIGIN` over HTTPS, terminate TLS at a
trusted reverse proxy, and use a managed PostgreSQL service with verified TLS,
backups, point-in-time recovery, and restricted application credentials.
Invitation delivery should be connected to a transactional email provider
before external rollout.

OpenRouter credentials belong in `.env.local` and are consumed only by the API.
Set `OPENROUTER_MODEL` and optional comma-separated
`OPENROUTER_FALLBACK_MODELS`; then enable the connection for each organisation
from **Workspace admin → Integrations**.
