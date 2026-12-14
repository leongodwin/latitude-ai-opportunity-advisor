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
- Assistant cannot directly verify browser sign-in flows; user confirmation (via Retry) is the verification path.

## Open questions & assumptions

- Assumed the native-module replacement fully resolves the sign-in error; awaiting user confirmation after Retry.
- Cause of the original sign-in error beyond the native module (if any) not yet confirmed.
- Auth credentials/secrets must be kept in secure storage; never stored in memory.