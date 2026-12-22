# Pre-Deployment Checklist & Runbook

This runbook details every environment variable required for production on **Vercel** with **Supabase PostgreSQL** and the custom domain **`www.tosara.in`**, followed by the exact steps for preview deployments, log verification, and instant rollback.

---

## 1. Environment Variables Inventory

Configure these environment variables in the **Vercel Project Settings > Environment Variables**.

> [!IMPORTANT]
> **Instructions & Names Only**: Never store or commit actual secrets, API tokens, or passwords to source control.

### 1.1 Backend Container Service Variables

Set these for the `Production` (and optionally `Preview`) environment, scoped to the backend service:

| Variable Name                                          | Where to Set                                               | Purpose & Configuration Instructions                                                                                                                                                                                                                      |
| ------------------------------------------------------ | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                             | Vercel Project Settings > Environment Variables            | Set to `production`. Activates strict startup security assertions, disables development header mocking, and enforces HTTPS-only policies.                                                                                                                 |
| `DATABASE_URL`                                         | Vercel Project Settings > Environment Variables            | Supabase PostgreSQL Transaction Pooler connection URI. Must use port `6543` with `?pgbouncer=true` (e.g. `postgresql://postgres.[project-ref]:[password]@aws-0-[region].pooler.supabase.com:6543/postgres?pgbouncer=true`). Do NOT use session port 5432. |
| `BYOK_ENCRYPTION_KEY`                                  | Vercel Project Settings > Environment Variables            | AES-256-GCM primary master encryption key for user API keys. Generate via `openssl rand -base64 32`. Must be exactly 32 bytes when base64-decoded. If lost, encrypted user credentials cannot be recovered.                                               |
| `CRON_SECRET`                                          | Vercel Project Settings > Environment Variables            | High-entropy random secret (32+ characters) used by Vercel Cron to authenticate periodic endpoints (`/api/cron/*`). Generate via `openssl rand -hex 32`.                                                                                                  |
| `TRUST_PROXY`                                          | Vercel Project Settings > Environment Variables            | Set to `1`. Informs Express that the application runs behind one reverse proxy (Vercel edge gateway) so client IP addresses are accurately parsed from `X-Forwarded-For`.                                                                                 |
| `SUPABASE_URL`                                         | Vercel Project Settings > Environment Variables            | Supabase project API base URL (format: `https://[project-ref].supabase.co`). Used by the backend to verify Supabase JWTs and communicate with storage.                                                                                                    |
| `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY`)    | Vercel Project Settings > Environment Variables            | Public Supabase anonymous client key. Used by backend token verification services to validate auth headers.                                                                                                                                               |
| `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`) | Vercel Project Settings > Environment Variables            | Administrative service role key for Supabase. Used by the backend to generate pre-signed upload URLs and execute storage cleanup tasks. Keep strictly secret.                                                                                             |
| `ALLOW_DEV_HEADER_AUTH`                                | Vercel Project Settings > Environment Variables            | Must be unset or set to `false`. If set to `true` when `NODE_ENV=production`, the application refuses to boot.                                                                                                                                            |
| `PORT`                                                 | Vercel Project Settings > Environment Variables            | Port for container HTTP listener (defaults to `3000` or port assigned by Vercel).                                                                                                                                                                         |
| `CHAT_RATE_LIMIT_PER_MINUTE`                           | Vercel Project Settings > Environment Variables (Optional) | Integer (e.g. `30` or `60`). Per-instance chat request ceiling. Defaults to 30 if unset.                                                                                                                                                                  |
| `CHAT_MAX_CONCURRENT_STREAMS_PER_USER`                 | Vercel Project Settings > Environment Variables (Optional) | Integer (e.g. `3`). Per-instance concurrent streaming ceiling per user. Defaults to 3 if unset.                                                                                                                                                           |

### 1.2 Frontend Build Variables (`VITE_*`)

Vite bakes variables prefixed with `VITE_` into static JavaScript bundles during `npm run build`. Set these for `Production` and `Preview`:

| Variable Name                   | Where to Set                                               | Purpose & Configuration Instructions                                                                                                     |
| ------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_SUPABASE_URL`             | Vercel Project Settings > Environment Variables (Frontend) | The public Supabase project URL (`https://[project-ref].supabase.co`). Used by the browser for OAuth sign-in and direct storage uploads. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Vercel Project Settings > Environment Variables (Frontend) | The public/anon publishable key for your Supabase project. Safe to expose in frontend client code.                                       |

---

## 2. Preview Deployment Procedure

Before pushing to the production branch or promoting a deployment:

1. **Push Branch to Git Remote**:
   ```bash
   git push origin launch/prep
   ```
2. **Open Pull Request**:
   - Create a Pull Request against `main`.
   - Vercel automatically creates a Preview Deployment URL (e.g. `https://journal-git-launch-prep-your-team.vercel.app`).
3. **Execute Smoke Test against Preview URL**:
   Run the read-only curl test suite against the live preview URL:
   ```bash
   ./scripts/smoke.sh https://journal-git-launch-prep-your-team.vercel.app
   ```
4. **Verify Smoke Test Output**:
   - Confirm `/health` returns `200 OK` with `"database":"ok"`.
   - Confirm `/readyz` returns `200 OK`.
   - Confirm `/api/conversations`, `/api/credentials`, and `/api/skills` return `401 Unauthorized`.
   - Confirm foreign origin requests receive no permissive CORS headers.
   - Confirm security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) are emitted.

---

## 3. Vercel Build & Runtime Logs Verification

### 3.1 Build Logs

In Vercel Dashboard > Deployments > select deployment > **Building**:

- Verify Docker build succeeds through Stage 1 (`builder`) and Stage 2 (`runner`).
- Verify `npm run --workspace=@charan-interiors/contracts build` succeeds.
- Verify `vite build` creates static frontend assets in `frontend/dist/`.
- Ensure no dependency build warnings or missing binary errors appear.

### 3.2 Runtime Logs

In Vercel Dashboard > Deployments > select deployment > **Logs**:

- Check for startup line: `Backend API server running on http://0.0.0.0:3000`.
- Verify there are NO fatal startup assertion errors (`assertProductionConfig`).
- Verify that `WARN: CRON_SECRET environment variable is unset` does **not** appear once `CRON_SECRET` is configured.

### 3.3 Cron Logs

In Vercel Dashboard > Project > **Cron Jobs**:

- Verify both declared crons are registered:
  - `/api/cron/scheduled-tasks`
  - `/api/cron/upload-cleanup`
- When manually triggered or scheduled, verify HTTP status is `200 OK`.
- If `401 Unauthorized` appears, verify `CRON_SECRET` in Vercel Environment Variables matches what the backend reads.

---

## 4. GoDaddy Domain Verification (`www.tosara.in`)

1. **GoDaddy DNS Records**:
   - Apex domain (`tosara.in`): `A` record pointing to `76.76.21.21` (TTL: 600s).
   - Subdomain (`www.tosara.in`): `CNAME` record pointing to `cname.vercel-dns.com.` (TTL: 600s).
2. **Vercel Domains Settings**:
   - Add `www.tosara.in` and `tosara.in`.
   - Configure automatic redirect from `tosara.in` to `www.tosara.in` (or vice-versa).
3. **Supabase Redirect URLs**:
   - Ensure `https://www.tosara.in/**` and `https://tosara.in/**` are listed in Supabase Dashboard > Authentication > URL Configuration > Redirect URLs.

---

## 5. Dashboard checklist

Use these paths to inspect production configuration without exposing secret values. Compare environment-variable **names and scopes** only.

### Vercel

- **Project > Settings > Environment Variables**: confirm the required names are present in the Production scope and, when Preview deployments need them, the Preview scope. Keep backend secrets server-side; only the two `VITE_*` Supabase values belong in the frontend build configuration. Vercel Services use project environment variables across the project rather than separate per-service environment-variable stores.
- **Project > Settings > Domains**: confirm `www.tosara.in` and `tosara.in` are verified, and that the apex domain redirects to the chosen canonical host.
- **Project > Deployments > select the deployment > Building**: inspect the build output for frontend and container build failures.
- **Project > Deployments > select the deployment > Logs**: inspect runtime startup, health, database, and cron errors.
- **Project > Cron Jobs**: confirm `/api/cron/scheduled-tasks` and `/api/cron/upload-cleanup` are registered and review their last run status.

### Supabase

- **Project > Database > Migrations**: compare the remote applied migration list with the local files in `supabase/migrations/`. Do not apply `20261102160000_revoke_anon_access.sql` as part of this launch check. That file is stored in `supabase/manual/` and is intended to be applied manually only after verifying the backend connects as the `postgres` role.
- **Project > Table Editor > public**: confirm application tables exist. Open each table's RLS/policies view and confirm RLS is enabled; inspect policies without changing them.
- **Project > Storage > Buckets**: confirm `openedup-pdfs`, `openedup-images`, and `openedup-skill-packages` exist and are private.
- **Project > Authentication > URL Configuration**: confirm the Site URL is `https://www.tosara.in` and the Redirect URLs include the production auth callback and any intended preview callback patterns.
- **Project > Settings > API Keys**: confirm the project has the publishable key and a server-only secret key. Do not copy key values into notes, tickets, or the frontend.

### Before release

- Confirm `DATABASE_URL`, `BYOK_ENCRYPTION_KEY`, `CRON_SECRET`, `TRUST_PROXY`, `NODE_ENV`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_PUBLISHABLE_KEY` are assigned to the intended deployment scopes.
- Confirm `DATABASE_URL`, `BYOK_ENCRYPTION_KEY`, `CRON_SECRET`, `TRUST_PROXY`, `NODE_ENV`, and the non-`VITE_` `SUPABASE_*` settings are used by the backend. Confirm only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are needed by the frontend build. Never put `SUPABASE_SECRET_KEY` or `BYOK_ENCRYPTION_KEY` in a `VITE_*` variable.
- If any change is needed, make it in the relevant dashboard and redeploy through the normal release process; this checklist itself makes no dashboard changes.

## 6. Instant Rollback Procedure

If unexpected errors occur after production deployment:

### Option 1: Instant Rollback via Vercel Dashboard (Fastest, zero downtime)

1. Go to **Vercel Dashboard > Deployments**.
2. Locate the previous known-good deployment.
3. Click the **three dots (...)** menu on that deployment.
4. Select **Instant Rollback** (or **Promote to Production**).
5. Traffic immediately routes to the previous deployment artifact within seconds.

### Option 2: Instant Rollback via Vercel CLI

```bash
# Roll back production traffic to the previous deployment
vercel rollback
```

Or specify the target deployment URL directly:

```bash
vercel rollback https://journal-[hash].vercel.app
```

### Database Rollback Safety

- The migration `20261102160000_revoke_anon_access.sql` only affects PostgREST roles (`anon`, `authenticated`). The backend service connects as `postgres` (service role) and is unaffected.
- No application tables or columns are dropped in this release, ensuring backwards compatibility if a rollback is triggered.
