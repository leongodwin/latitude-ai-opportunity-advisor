# Project memory

## Product intent & audience

- App is a workspace platform with per-organisation settings, featuring an AI assistant that powers discovery suggestions, an assessment assistant, and executive decision drafting.
- Includes a fallback rule-based advisor so reports generate even when AI calls fail.
- AI mode is enabled per organisation via Workspace administration (integrations area) — deliberate in-app switch, not a key issue.

## Brand personality & voice

- Assistant communication is practical and confident, with clear "what to expect" framing.

## Visual design & UX direction

- No explicit design direction inferred yet.
- Graceful degradation pattern preferred: silent fallback to rule-based advisor on AI failure.

## Decisions, constraints & rationale

- Stack: Vite + React frontend with a server component.
- AI served via OpenRouter with a primary model and a fallback model kept in reserve (primary observed: an OpenAI-hosted model).
- `.env` holds OpenRouter credentials; the key is read by the server, never exposed in client code. Never store or echo actual key values in memory or code.
- Legacy `.env` Docker database setting was commented out; app uses its built-in embedded database by default. Uncomment for local Docker setups.
- Both website and server code compile cleanly as of last check.

## Open questions & assumptions

- Primary/fallback model choices are assumed intentional; confirm if the user wants different models.
- No explicit visual design system confirmed yet — infer from code before proposing styling changes.