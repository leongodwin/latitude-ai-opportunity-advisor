# Run Latitude in Bolt

This branch keeps the complete Node API, login, organisation permissions, scheduled report refresh and eight exports. Bolt hosts the React frontend. Supabase provides PostgreSQL. The Node service runs separately in production. Supabase Auth, Storage and Edge Functions are future migrations.

## Preview

1. Open the connected GitHub project and switch to the **bolt** branch. Confirm the branch before making edits.
2. Leave `DATABASE_URL` and `VITE_API_ORIGIN` blank for this preview. Use synthetic data. Never put production credentials in a WebContainer or Git.
3. Run `npm ci` and `npm run dev`. Wait for the server readiness message. Open the Vite preview, register a test user and check sign out and sign in.
4. Preview uses an isolated PGlite database in `.tmp/bolt-preview/pgdata`. A new workspace may start empty. The server leaves unreadable databases intact. To test with another empty store, set `PGLITE_DATA_DIR` to a fresh directory under `.tmp` before restarting.
5. Run `npm run test:bolt` locally to exercise registration, session checks and sign in across a Vite restart on ports 5186 and 55469. It creates a disposable store and disables OpenRouter.

The preview never imports previous pgdata directories. The repository history and main branch may still contain older database files. Review access and arrange any history cleanup separately.

## Staging and production

Use a dedicated Supabase project per environment. Use a direct PostgreSQL endpoint with certificate verification and a database account that owns the application schema. The migration needs schema creation and the citext and pgcrypto extensions under extensions. The API uses per-connection search_path settings. Avoid transaction pooling. Do not expose the latitude schema through the Data API.

Set the following in the **API host** secret manager or runtime configuration. Supply secrets to the migration job through the same secure mechanism.

| Name | Value |
| --- | --- |
| NODE_ENV | production |
| DATABASE_URL | Secret direct connection URI without ssl or options parameters |
| DATABASE_SCHEMA | latitude |
| DATABASE_CA_CERT | PEM for the database issuer if needed, with real or escaped newlines |
| APP_ORIGIN | Exact frontend origin such as https://app.example.org with no trailing slash |
| IP_HASH_SECRET | Unique random secret of at least 32 characters |
| OPENROUTER_API_KEY | Optional secret for the assistant |
| OPENROUTER_MODEL | Required when the API key is configured |
| OPENROUTER_FALLBACK_MODELS | Optional comma separated model IDs |
| PORT | 3001 or the container platform port |

Keep the other settings at their defaults unless required by the deployment. Configure the proxy boundary to sanitise forwarded headers before enabling TRUST_PROXY. The standard image supports written transcripts. Optional raw audio processing requires a separate FFmpeg and Whisper setup.

1. Build with `docker build -t latitude-api .`. The final image contains the compiled server, SQL migrations and runtime dependencies.
2. Run `node dist-server/migrate.js` once as a release job inside the image. Repeat to confirm idempotency. Migrations initialise an empty schema and never import existing assessments. The API owner enforces organisation membership. RLS denies client roles by default.
3. Start the image with its default command, one always-on replica for the in-process jobs. Terminate HTTPS at the service ingress. Check `GET /api/health` for a JSON status of ok.
4. Set the **public build setting** `VITE_API_ORIGIN=https://api.example.org` on the frontend. Build with `npm run build:client` and publish `dist`. A server-function secret cannot configure a compiled frontend. Keep preview configuration separate.
5. Use HTTPS sibling domains under the same registrable domain for the app and API. An unrelated bolt.host address and external API will fail the SameSite cookie and origin checks. Alternatively route /api through a same-origin reverse proxy and leave VITE_API_ORIGIN blank. A static upload alone has no authentication server.
6. Verify registration, logout, login, assessment access across organisations, OpenRouter after workspace opt-in, file intake, recovery, and the ZIP with all eight exports. Verify the browser bundle contains no private configuration.

## Cutover

Keep the old database and deployment available. Before moving existing records, take a verified backup, freeze edits, and rehearse a schema-aware transfer to staging. Preserve IDs and linked records, exclude active sessions and reconcile row counts, report versions, access rights and financial totals. Switch traffic only after parity checks. Roll back to the old service before allowing new writes if checks fail. Reconcile any later writes before reverting.

For integration tests use an isolated database named latitude_bolt_test, NODE_ENV=test, APP_ORIGIN=http://localhost:5173 and DATABASE_SCHEMA=latitude with Supabase PostgreSQL. Run migrations twice and then npm test. The private schema test checks all migrated tables and privileges for anon, authenticated and service_role.
