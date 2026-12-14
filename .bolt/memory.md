# Project memory

## Product intent & audience

- App includes a built-in AI assistant used for: assessment assistance, discovery suggestions, and executive decision drafting.
- AI assistant is optional at runtime: falls back to a built-in deterministic advisor if the AI service is unreachable.

## Brand personality & voice

- Assistant-facing copy is helpful and step-by-step (guides users through setup actions like adding an API key).

## Visual design & UX direction

- Bolt's Secrets panel (lock icon) is used for storing sensitive environment values so they stay hidden from code/collaborators.

## Decisions, constraints & rationale

- AI provider: OpenRouter, via server-side key read from environment (`OPENROUTER_API_KEY`).
- Model: `openai/gpt-5.6-luna`, with a cheaper fallback model when the primary is busy.
- Key must never be hardcoded; stored in `.env` or Bolt Secrets; server restart required after adding.
- One AI call per assistant request; free OpenRouter tier has limited usage — noted as a constraint for heavy testing.
- API keys are credentials and must be kept in secure storage (env secrets), never written into code or memory.

## Open questions & assumptions

- Key value not yet provided by user; assistant remains inactive until they add `OPENROUTER_API_KEY` and restart the preview.
- Assumed user will use OpenRouter free tier; actual usage volume unknown.