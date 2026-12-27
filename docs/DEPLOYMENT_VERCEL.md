# Deploying v1 and v2 side by side on Vercel (free tier)

Both releases run at the same time, each with its own frontend, API and database. This costs $0 on
Vercel Hobby (non-commercial use only) plus a free Postgres such as Neon.

| Version | Git branch | Frontend project (root `frontend/`) | API project (root `backend/`) | Database |
|---|---|---|---|---|
| v2 | `main` | `credaxis-v2` | `credaxis-api-v2` | `credaxis_v2` |
| v1 | `release/v1` (cut from tag `v1.0.0`) | `credaxis-v1` | `credaxis-api-v1` | `credaxis_v1` |

The two schemas differ (v2 adds `drizzle/0004_v2_security.sql`), so the versions must **never share a database**.

## How it works on serverless

- **API**: `backend/index.ts` exports the Hono app (`export default app`). Vercel detects it and serves it as a
  function. When `VERCEL` is not set (local dev or a VM), the same file starts a normal server plus the background
  indexer loop, as before.
- **Indexer**: Vercel functions only run while handling a request, so there is no background loop there.
  The indexer runs on request instead:
  - `POST /api/indexer/sync`: protected by `Authorization: Bearer <INDEXER_SYNC_SECRET>`. Indexes up to
    `INDEXER_SYNC_MAX_CHUNKS` (default 5) chunks of confirmed blocks. A scheduled GitHub Actions workflow calls
    it (step 4). Vercel Hobby cron runs only once a day.
  - `POST /api/indexer/poke`: public and rate limited. Indexes at most one chunk. The frontend calls it
    automatically 5 s, 30 s and 75 s after each confirmed transaction, so changes made in the app appear quickly.
  - Each chunk runs in one database transaction that locks the checkpoint row (`FOR UPDATE SKIP LOCKED`).
    Overlapping calls never index the same blocks twice, and a failed chunk is rolled back whole.
- **Frontend**: `/api/*` is proxied to `BACKEND_URL` by the rewrite in `frontend/next.config.ts`, so the browser
  only talks to its own origin. `BACKEND_URL` is required on Vercel builds.

## 1. Databases (Neon free tier)

1. Create a Neon project, then two databases in it: `credaxis_v2` and `credaxis_v1`.
2. For each database, copy two connection strings:
   - **pooled** (host contains `-pooler`): used by the API on Vercel.
   - **direct**: used only to run migrations.
3. Run the migrations. These commands are for PowerShell on the workstation; run each one from a checkout of the
   right branch:

   ```powershell
   # v2 (branch main)
   cd backend; $env:DATABASE_URL = "<v2 direct URL>"; pnpm exec drizzle-kit migrate; Remove-Item Env:DATABASE_URL

   # v1 (branch release/v1)
   cd backend; $env:DATABASE_URL = "<v1 direct URL>"; pnpm exec drizzle-kit migrate; Remove-Item Env:DATABASE_URL
   ```

## 2. API projects (Vercel)

Import the GitHub repo as a new project, once per version:

- **Root Directory**: `backend`. **Production Branch**: `main` (v2) or `release/v1` (v1). Framework: Hono (detected).
- **Environment variables** (Production):

| Variable | v2 | v1 |
|---|---|---|
| `NODE_ENV` | `production` | `production` |
| `DATABASE_URL` | v2 **pooled** URL | v1 **pooled** URL |
| `INDEXER_SYNC_SECRET` | 32+ random chars (e.g. `openssl rand -hex 32`) | another 32+ random chars |
| `FACTORY_ADDRESS` | v2 factory | v1 factory |
| `START_BLOCK` | factory deployment block | factory deployment block (defaults to 6200000) |
| RPC | `CHAIN_ID`, `RPC_URL` | `BASE_SEPOLIA_RPC_URL` (despite the name, v1 indexes Ethereum Sepolia) |
| Auth | `PRIVY_APP_ID`, `PLATFORM_ADMINS` | `PRIVY_APP_ID` |
| Secrets | `METADATA_MASTER_KEY`, `OTP_PEPPER` | — |
| URLs | `FRONTEND_URL` and `CORS_ORIGINS` = the v2 frontend URL | `FRONTEND_URL` = the v1 frontend URL |
| IPFS | `PINATA_JWT` | `PINATA_JWT` (or `PINATA_API_KEY` + `PINATA_SECRET_KEY`) |
| Email (optional) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | same |
| Contact form (optional) | `CONTACT_SMTP_HOST`, `CONTACT_SMTP_PORT`, `CONTACT_SMTP_USER`, `CONTACT_SMTP_PASS`, `CONTACT_TO` | same; mark the user and password **Sensitive** |

v2 refuses to start in production if a required value is missing or unsafe (`backend/lib/config.ts`). On Vercel
that list includes `INDEXER_SYNC_SECRET`. The full v2 list with comments is in `backend/.env.example`.

## 3. Frontend projects (Vercel)

- **Root Directory**: `frontend`. **Production Branch**: `main` (v2) or `release/v1` (v1). Framework: Next.js.
- **Environment variables**: `BACKEND_URL` = that version's API URL (e.g. `https://credaxis-api-v2.vercel.app`),
  `NEXT_PUBLIC_API_URL` left **empty**, plus the `NEXT_PUBLIC_*` values from `frontend/.env.example` (Privy app
  ID, chain ID, RPC, factory address of the matching version).
- Deploy the API first: the frontend's `BACKEND_URL` and the API's `FRONTEND_URL`/`CORS_ORIGINS` point at each
  other. If the URLs are not known yet, deploy once and then set the variables and redeploy.

## 4. Scheduler

`.github/workflows/indexer-sync.yml` calls the v2 API's `/api/indexer/sync` every 5 minutes, using the
repository secret `INDEXER_SYNC_SECRET`. That secret must equal the API project's `INDEXER_SYNC_SECRET`. To run
it once by hand, use **Actions → Indexer sync → Run workflow**. GitHub pauses scheduled workflows after 60
days with no repository activity; re-enable it from the Actions tab if that happens.

For a 1-minute interval instead, create a free cron-job.org job that does the same thing: `POST` to the URL
with the header `Authorization: Bearer <INDEXER_SYNC_SECRET>`.

On a fresh database the first calls catch up from `START_BLOCK`. Responses report `caughtUp: true` once the
indexer has reached the chain head.

## 5. Check the deployment

1. `https://<frontend>/api` returns the API's status JSON (`version` 2.0.0 or 1.0.0), which proves the rewrite works.
2. `curl -X POST https://<api>/api/indexer/sync` without the header returns `401`. With the header it returns
   `{"status":"synced",...}`.
3. Make a test transaction in the app and confirm it appears within about a minute.
4. Once both versions work, delete the old Render services. Render's free Postgres instances expire, so move any
   data you need first (`pg_dump` from Render, then `psql` into Neon).

## Known limits

- Rate limits are in memory, per function instance, so they are weaker on serverless. Acceptable for a testnet
  demo. Upstash Redis has a free tier if a shared limiter is needed.
- Indexing lag is up to about 5 minutes (or 1 with cron-job.org) for transactions made outside the app.
- v1 is the archived release. Its known security issues (see `docs/SECURITY.md` and `docs/REPORT.md`) were fixed
  in v2, not in v1. Use testnet data only on the v1 deployment.
