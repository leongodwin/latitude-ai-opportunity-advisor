# Project memory

## Product intent & audience

- Vite + React app with an API server and PostgreSQL database layer.
- Runs inside Bolt's managed environment; user is debugging server startup and database connectivity issues rather than building new features.

## Brand personality & voice

- Not yet inferred; no brand/UI content observed.

## Visual design & UX direction

- Web UI displays error banners (e.g., "Application server unavailable… Start PostgreSQL and the API, then retry.") — a status/health-check pattern exists connecting frontend to API availability.
- No styling, layout, or component conventions observed yet.

## Decisions, constraints & rationale

- The default Docker PostgreSQL URL in `.env` (`postgres://latitude:...@localhost:5432/latitude`) is treated as a placeholder, not a real connection target; the server falls back to an embedded database instead. The line may remain in `.env` but is deliberately ignored.
- Real external database URLs, when supplied, are still honored.
- Embedded database folder can be left in a bad state when Bolt stops the process; startup now recovers it in place without deleting, and shutdown closes the embedded DB explicitly.
- Bolt regenerates/restores `.env` from template, so editing `.env` alone is unreliable — robustness must live in server code.
- Authentication exists (sign-in flow referenced); credentials/secrets are kept in secure storage, never in memory files.
- Verified: API startup, health check, full stop-and-restart cycle, and full build all pass.

## Open questions & assumptions

- Assumed the embedded database is the intended data store for this environment; production deployment target is unknown.
- It's unclear whether the user wants the `.env` line physically removed or just ignored (current approach: ignored).
- Long-term data persistence of the embedded DB across Bolt sessions is unverified beyond restart cycles.