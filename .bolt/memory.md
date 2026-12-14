# Project memory

## Product intent & audience

- App includes an authentication flow (sign-in page with account creation and session handling).
- Runs inside Bolt: local Docker PostgreSQL is not available; embedded database is the supported data layer.

## Brand personality & voice

- No explicit brand direction observed yet; error/fix messaging has been plain and technical.

## Visual design & UX direction

- Sign-in page surfaces server-availability errors to the user ("Application server unavailable…"), suggesting visible, actionable API/DB status messaging.
- Framework: Vite + React. Dev flow relies on Vite proxying `/api/*` to the backend API.

## Decisions, constraints & rationale

- `.env` override pointing API at Docker PostgreSQL (port 5432) was removed: Bolt-incompatible and caused API startup failure before Vite could proxy auth requests.
- Embedded database is used instead of external PostgreSQL.
- A corrupted/unusable embedded database folder was preserved as a backup (not deleted) and a fresh database was initialized automatically.
- Verified end-to-end after fix: API starts, health check passes, account creation works, `/api/auth/me` returns session, full build passes.

## Open questions & assumptions

- Assumption: embedded database directory can become stale/corrupt across restarts; recovery path (backup + recreate) may be needed again.
- Assumption: users must create a new account after the fresh database reset (previous accounts were lost with the corrupted folder).
- Unknown whether data migration from the backed-up database folder is desired later.
- Any credentials/secrets (if introduced later) must go in secure storage; never store them in this memory or in code.