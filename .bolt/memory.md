# Project memory

## Product intent & audience

- Multi-user app with accounts tied to organisations; a single registration creates account + organisation + owner role together.
- Authentication is a core flow: register, sign in, session validation, sign out.

## Brand personality & voice

- Not yet inferred from user input.

## Visual design & UX direction

- Not yet inferred from user input.

## Decisions, constraints & rationale

- Stack: Vite + React frontend; backend API server with an embedded database.
- Embedded database persists to disk (verified across multiple server restarts without re-running migrations).
- Embedded DB accepts only a single connection held by the app; external/inspection connections cannot complete handshake. Persistence and data checks must go through the app's API/connection layer, not direct DB queries.
- Sessions are cookie-based; logout invalidates only the calling session (concurrent sessions are independent).
- Auth rules observed in implementation: duplicate emails rejected on registration; wrong passwords rejected with "invalid credentials" and no session issued; unauthenticated requests to session endpoint are refused.
- No credentials, tokens, or recovery values are stored in memory; test accounts' secrets must never be recorded here.

## Open questions & assumptions

- Test server processes are ephemeral (time-limited); restarting is routine and data survives, but long-running hosting behaviour is unverified.
- Whether additional roles beyond "owner" exist, and how organisation membership/invitations work beyond the creating user, is unexplored.
- Password policies, email verification, and password reset flows have not been tested.