# Project memory

## Product intent & audience

- Private web app ("Latitude AI Opportunity" tool) with registration/login/logout/session restore, organisation-scoped data, financial logic, AI assistant, reporting, file exports, and local Node tests.
- User tests in Bolt's in-browser preview and on the site; they publish the frontend themselves (was private, user intends to make it public — pending user-side publish action).

## Brand personality & voice

- No explicit brand info yet.

## Visual design & UX direction

- Existing UI is preserved as-is during backend migration; no redesign requested.
- Sign-in page includes a "Retry" affordance after failures.

## Decisions, constraints & rationale

- Backend fully migrated from local Node/Express + PGlite to a NEW built-in Supabase (this project only) with Bolt server functions.
- All 25 SQL migrations from `server/migrations` applied in order to a private schema (`latitude`); verified: 46 tables, all RLS-enabled, zero grants to browser roles (no direct browser DB access).
- Entire Express app ported into one Supabase edge function named `api` via an Express→fetch shim; protected server-side DB access (session-mode pool, private-schema search path), transactions, auth, and organisation access preserved.
- Sessions: secure cookie (`SameSite=None` for cross-origin) plus `Authorization: Bearer` token header fallback (Safari blocks third-party cookies); frontend stores token and sends the header.
- Routing centralized through the function including file exports; PDF export uses edge-compatible font loading. Audio transcription degrades to a deterministic "unavailable" answer at the edge.
- Trusted origin handling: `supabase/functions/api/origins.ts` holds allowed origins (includes custom domain `https://latitude.graspai.co.uk`) and the entry point imports `trustedOrigin` from `server/config.ts` — keep both in the deployed bundle.
- Secrets: server-only for privileged keys; OpenRouter optional with deterministic fallback when no key. No client secrets, no fake/local-only data, no public data policies.
- Constraints: do not publish frontend (user does it), don't touch other projects or `main`, no paid external services, never print credentials. User may request commit-verified deploys (check a specific file/comment against a bolt commit before deploying, deploy as-is).
- Sandbox limits: outbound HTTPS to the project's Supabase subdomain is blocked; deploy tooling has a per-session cap — deploys may be deferred to a later session/turn.
- Publishing: site visibility is a Bolt platform action for the project owner; public is the default visibility in Bolt's publish flow (per Bolt support docs).
- Debug pattern that works: run the exact function bundle locally in Deno against the hosted DB to reproduce boot/request bugs, fix, then redeploy. Known bug classes fixed this way: import paths (Deno requires `.ts` extensions), missing body-parser `raw` shim, array-path routing in the shim, headers `.get()` lookup, and async fall-through dispatch answering 404 before handlers finish.
- Assistant verifies server-side flows via the deployed/local function bundle; browser UI verification depends on user confirmation.

## Open questions & assumptions

- `api` function most recently redeployed as-is (commit-verified: origins.ts origin + trustedOrigin import confirmed against commit 1f78fc2; origins.ts included). Health check `…/functions/v1/api/api/health` should return `{"status":"ok"}` — needs user-side confirmation.
- Custom domain `https://latitude.graspai.co.uk` is now a trusted origin; verify the site works end-to-end on that domain once published.
- User asked to make the site public; assistant explained Bolt publish flow (Publish → public visibility default) — user-side publish + first-load verification on the public site pending.
- Live registration round-trip against the deployed instance not yet run from the sandbox (network block); user-side verification pending.
- Assumed edge function instance recycling resets in-browser rate limiting — acceptable, but watch for user reports.