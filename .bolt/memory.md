# Project memory

## Product intent & audience

- App includes user sign-in (email/password authentication) with server-side password verification and existing stored password hashes.
- Runs in Bolt's in-browser preview environment; user tests sign-in there and reports errors back.

## Brand personality & voice

- No explicit brand info yet.

## Visual design & UX direction

- Sign-in page includes a "Retry" affordance after failures.
- No other visual details observed yet.

## Decisions, constraints & rationale

- A native password-checking module (not loadable in Bolt's browser preview) was replaced with a compatible JS version, preserving compatibility with existing password hashes.
- Server runs inside Bolt's preview environment, which constrains native module availability — prefer portable, browser-compatible implementations.
- Preview startup was reworked so the preview process itself launches the application server and waits for readiness, instead of relying on a separate process; this addressed the "no reachable application server" cause of the sign-in error.
- Assistant cannot directly verify browser sign-in flows; user confirmation is the verification path. Assistant can verify server-side flows (account creation, sign-in, sessions) via the preview's server connection.

## Open questions & assumptions

- A prior fix did not resolve the sign-in error; a second fix (preview-managed server startup) has been applied and server-side auth flows verified, including persistence after a clean restart. Awaiting user confirmation after reloading the preview.
- If the error persists, remaining suspects: browser-side/network issues between preview session and server, or an additional client-side failure not yet observed.