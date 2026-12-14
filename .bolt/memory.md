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
- Preview startup was reworked so the preview process itself launches the application server and waits for readiness, instead of relying on a separate process.
- Latest fix: removed the preview's separate server connection entirely and routed sign-in requests directly through the preview process. Server-side auth flows (account creation, sign-in, sessions) verified on this new path, including persistence after a clean restart.
- Assistant cannot directly verify browser sign-in flows; user confirmation is the verification path. Assistant can verify server-side flows via the preview's server connection.

## Open questions & assumptions

- Two prior fixes (preview-managed server startup, then direct-through-preview routing) each verified server-side but did not resolve the UI error as of the latest attempt; awaiting user confirmation after reload for the direct-routing fix.
- If the error persists, remaining suspects: browser-side/network issues between the user's preview session and the server, or a client-side failure (e.g., request construction/response handling) not yet observed — next step is inspecting the actual client request path.