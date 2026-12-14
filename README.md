# Latitude

Latitude is a consultant-first AI opportunity assessment platform. The current
build combines the interactive assessment experience with a self-hosted Node
API and PostgreSQL application layer for authenticated, multi-organisation work.

New users should start with the [Latitude User Guide](USER_GUIDE.md).

## Bolt deployment

See the [Bolt setup and release guide](docs/bolt.md). For an isolated preview run
`npm ci` and `npm run dev` with an empty `DATABASE_URL`. Register a synthetic account.
Published deployments require a running API and persistent PostgreSQL.

## Local setup

Use Node.js 24, npm and Docker to match CI. The web app targets ES2022 browsers.

```powershell
Copy-Item .env.example .env
# For the included Compose database set DATABASE_URL in .env to
# postgres://latitude:latitude@localhost:5432/latitude
# Add OPENROUTER_API_KEY to .env.local when production AI is required.
docker compose up -d
npm install
npm run db:migrate
npm run dev
```

Vite serves the UI and API together at `http://localhost:5173` by default.
Use `npm run dev:server` for a separate API process on port 3001.

If the API is unavailable, the sign-in screen surfaces the failure explicitly.
The **synthetic demonstration** remains available as a separate browser-local
mode and never writes to PostgreSQL.

## From client evidence to a decision pack

1. Open an authenticated assessment and choose **Decision Room → Start from
   evidence**. Paste the original brief or select several files. Choose **Register
   and draft assessment**, check the quotations and proposed process steps, then
   create selected cases. AI analysis is optional and uses the organisation's
   configured provider. New evidence remains open for review.
2. In **Reuse assessment inputs across cases**, record each shared assumption
   and its source once. Select the affected cases. In **Value**, review the
   financial assumptions, low and high limits, evidence, owner and priority
   scores in one draft. Any optional percentage spread fills only missing
   limits and records a consultant assumption. Use the same benefit pool
   name for overlapping savings and allocate shares across cases. Capacity
   released and cashable savings are separate.
3. Use **Stakeholder interviews** to assign a question to a workspace respondent.
   Copy the sign-in link into an email or Teams message, or record a received
   reply with its source. Latitude does not send messages or monitor inboxes.
   Check conflicting answers and follow up on missing inputs.
4. Resolve issues in the consultant work queue. The optional bulk review tools
   are under **Workspace admin → Workflow pilot** for owners and admins to enable.
   Accepting proposed changes leaves evidence confirmation, value validation
   and governance decisions to named reviewers. Open a case to trace the
   problem through its evidence, calculations, solution, delivery and decision.
5. Compare solution options and inspect process and architecture diagrams.
   Validate inferred responsibilities and proposed controls with the client.
   In **Roadmap → Plan delivery across cases**, preview the schedule before
   saving draft workstreams. Check dependencies and resource overlaps on the
   timeline. Record pilot baselines, targets and dated observations.
6. Opening executive reporting as a consultant, admin or owner starts the
   working pack. Subsequent background refreshes use recorded assessment data.
   Review changes and recheck preserved narrative before finalising. Final
   snapshots remain fixed. Select the report version, client name and accent
   colour to export the full PDF, one-page summary, technical design, roadmap,
   evidence appendix, editable PowerPoint or Excel model. Choose **Download
   all 7 · ZIP** for one versioned archive or **Choose ZIP files** to select
   a subset. Individual downloads remain available. Check the status on
   each export. A published report is separate from an investment approval.

### Supported evidence and local transcription

The inbox reads TXT, Markdown, CSV, TSV, VTT, SRT, EML message bodies, DOCX,
XLSX and text-based PDF files. Import email attachments separately. Scanned
pages require text recognition before import. The document limit is 20 MB per
file and 400 pages per PDF. Long text is split into numbered sections.

For MP4, WebM, MP3, M4A, WAV or Ogg recordings, select a matching transcript
in the same batch, for example `workshop.mp4` and `workshop.vtt`. Otherwise,
the API can transcribe locally on its host. Install an FFmpeg build with the
`whisper` filter on the API service's PATH. Check it with
`ffmpeg -hide_banner -h filter=whisper`. Set `LATITUDE_WHISPER_MODEL` in
`.env.local` to the absolute path of a local whisper.cpp model, for example
`C:/models/ggml-base.en.bin`, and restart the API. Local transcription
accepts one recording per API process at a time, up to 50 MB, with a ten-minute
processing timeout. Review names and figures against the original recording.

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
