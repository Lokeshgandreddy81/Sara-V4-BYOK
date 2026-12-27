# Production Deployment Guide: Vercel + Supabase Postgres

This document details the operational configuration, environment variables, Supabase connection settings, GoDaddy DNS setup, and pre-launch checklist for deploying Sara ([www.tosara.in](https://www.tosara.in)) on **Vercel** with a **Supabase PostgreSQL** database.

---

## 1. Architecture Overview

- **Frontend**: Single-Page Application (SPA) built with Vite and React, served directly via Vercel Edge Network with asset caching and client-side routing.
- **Backend**: Container service running Node.js 24 on Vercel (`runtime: "container"` with `Dockerfile`), providing the REST and SSE streaming API (`/api/*`).
- **Database**: Managed Supabase PostgreSQL accessed via `DATABASE_URL` through the **Supabase Transaction Pooler (PgBouncer on port 6543)**.
- **File Storage**: User documents, images, skill packages, and project snapshots reside in private Supabase Storage buckets.
- **Per-Instance In-Memory Limits**:
  - Chat rate limiting (`CHAT_RATE_LIMIT_PER_MINUTE`) and stream concurrency caps (`CHAT_MAX_CONCURRENT_STREAMS_PER_USER`) operate in-memory on each running instance.
  - This design provides effective, low-latency DDoS and abuse protection on each instance without introducing external Redis bottlenecks or network hops during high-throughput chat streaming.
- **Scheduled Tasks & Cleanup (Northflank Canonical Worker vs. Vercel Cron Fallback)**:
  - Continuous background loops are disabled on Vercel (`process.env["VERCEL"] === "1"`).
  - **Canonical per-minute execution:** Northflank scheduled jobs run `node dist/scheduled-worker.js` (every minute) and `node dist/upload-cleanup-worker.js` (daily) from the repository-root `Dockerfile` against the same Postgres database (see [README.md](README.md)).
  - **Optional Vercel Cron / HTTP fallback:** Authenticated endpoints (`CRON_SECRET` via `crypto.timingSafeEqual`) are also mounted on the API:
    - `GET /api/cron/scheduled-tasks`: Claims and executes up to `CRON_MAX_TASKS` due tasks (default 10) within a 25-second time budget.
    - `GET /api/cron/upload-cleanup`: Sweeps orphaned/expired file uploads (once per day).
  - `vercel.json` does not declare `crons` by default because Northflank handles sub-daily scheduling; Vercel Hobby plans restrict `crons` to once per day (UTC).

---

## 2. Environment Variables Specification

Set these in **Vercel Project Settings > Environment Variables** for the `Production` environment.

### Required Production Variables

| Variable Name               | Purpose                                                      | Example Value                                                                                                 | What Breaks If Missing / Insecure                                                                                                       |
| --------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                  | Sets production runtime                                      | `production`                                                                                                  | If left unset or `development`, security assertions are bypassed.                                                                       |
| `DATABASE_URL`              | Supabase Postgres Transaction Pooler connection URI          | `postgresql://postgres.[project-ref]:[db-pw]@aws-0-[region].pooler.supabase.com:6543/postgres?pgbouncer=true` | **Fatal error on boot**. Backend cannot start or connect to persistent storage. Must use port `6543`.                                   |
| `BYOK_ENCRYPTION_KEY`       | AES-256-GCM primary encryption key for user API keys         | `(32-byte random base64 string)`                                                                              | **Fatal error on boot**. If missing or invalid length, server halts. If lost, stored user credentials become permanently unrecoverable. |
| `CRON_SECRET`               | Secret token used by Vercel Cron to trigger background tasks | `(random 32+ character string)`                                                                               | Vercel Cron jobs fail with `401 Unauthorized`.                                                                                          |
| `SUPABASE_URL`              | Supabase project API URL                                     | `https://xyzproject.supabase.co`                                                                              | User authentication token validation and storage uploads fail.                                                                          |
| `SUPABASE_ANON_KEY`         | Supabase public/publishable API key                          | `eyJhbGciOi...`                                                                                               | Frontend authentication and client-side token acquisition fail.                                                                         |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase administrative service role key                     | `eyJhbGciOi...`                                                                                               | Pre-signed upload URLs and background storage cleanup fail.                                                                             |

### Recommended & Optional Production Variables

| Variable Name                          | Purpose                                              | Default | Example Value               | Notes                                                                                                                    |
| -------------------------------------- | ---------------------------------------------------- | ------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `TRUST_PROXY`                          | Reverse proxy hop count for IP detection             | `unset` | `1`                         | **Set to `1` on Vercel.** Informs Express to read client IP from `X-Forwarded-For`, preventing shared IP rate-limiting.  |
| `ALLOW_DEV_HEADER_AUTH`                | Enables insecure `x-user-id` mocking                 | `false` | `false`                     | **Must never be true in production.** If set to `true` with `NODE_ENV=production`, process halts immediately on startup. |
| `CHAT_RATE_LIMIT_PER_MINUTE`           | Per-user limit on messages and code runs             | `30`    | `60`                        | Applied per container instance. Loading and saving has its own limit of 300.                                             |
| `CHAT_MAX_CONCURRENT_STREAMS_PER_USER` | Max concurrent streaming responses per user          | `3`     | `3`                         | Caps parallel LLM streams opened by a single account on each instance.                                                   |
| `USER_UPLOADS_PER_HOUR`                | Max custom skill uploads per hour                    | `3`     | `10`                        | Limits custom package uploads.                                                                                           |
| `BYOK_FALLBACK_ENCRYPTION_KEYS`        | Secondary decryption keys for zero-downtime rotation | `unset` | `key1,key2`                 | Required only during encryption key rotation cycles.                                                                     |
| `DATABASE_SSL_CA`                      | Custom CA certificate for Postgres SSL               | `unset` | `-----BEGIN CERTIFICATE...` | Built-in Supabase Root CA is used automatically if unset.                                                                |

---

## 3. Supabase Configuration

### 3.1 Transaction Pooler (Port 6543)

> [!IMPORTANT]
> Always configure `DATABASE_URL` with the **Transaction Pooler (port 6543)** and `pgbouncer=true`. **Do NOT use direct connection (port 5432)**.

1. In Supabase Dashboard: Navigate to **Project Settings > Database > Connection parameters**.
2. Select **Connection Pooling** and choose **Mode: Transaction**.
3. Copy the URI. It will have the format:
   ```
   postgresql://postgres.[project-ref]:[YOUR-PASSWORD]@aws-0-[region].pooler.supabase.com:6543/postgres?pgbouncer=true
   ```
4. **Why Transaction Pooling?** Serverless and containerized instances dynamically scale. Direct connections (port 5432) will quickly exhaust Postgres' connection limits (`max_connections=60-100` on standard tiers). In `postgres.ts`, the backend client configures `max: 1` per instance with `allowExitOnIdle: true`, ensuring each instance claims a connection only for the duration of a transaction or query.

### 3.2 Supabase Auth Redirect URLs

1. In Supabase Dashboard: Navigate to **Authentication > URL Configuration**.
2. **Site URL**: Set to your production custom domain:
   ```
   https://www.tosara.in
   ```
3. **Redirect URLs**: Add the following patterns to allow OAuth sign-in and email confirmation redirects:
   ```
   https://www.tosara.in/**
   https://tosara.in/**
   https://*-your-team.vercel.app/**
   https://*.vercel.app/**
   http://localhost:5173/**
   ```

### 3.3 Storage Buckets

Ensure the following private buckets exist in Supabase Storage (created automatically by database migrations):

- `openedup-pdfs` (Private, 100MB limit)
- `openedup-images` (Private, 10MB limit)
- `openedup-skill-packages` (Private, 20MB limit)
- `openedup-skill-files` (Private, 20MB limit)
- `openedup-generated-files` (Private, 25MB limit)
- `openedup-project-snapshots` (Private, 20MB limit)

---

## 4. GoDaddy Custom Domain DNS Setup

To route your production domain (`tosara.in` and `www.tosara.in`) to Vercel:

### Option A: Subdomain Setup (Recommended, `www.tosara.in`)

1. Go to **GoDaddy > My Products > Domains > Manage DNS**.
2. Add a `CNAME` record:
   - **Type**: `CNAME`
   - **Name**: `www`
   - **Value**: `cname.vercel-dns.com.`
   - **TTL**: `1/2 Hour` (or 600 seconds)
3. In Vercel Project Settings: Navigate to **Domains**, enter `www.tosara.in`, and click **Add**.

### Option B: Apex / Root Domain Setup (`tosara.in`)

1. Go to **GoDaddy > Manage DNS**.
2. Add or update the `A` record for the apex:
   - **Type**: `A`
   - **Name**: `@`
   - **Value**: `76.76.21.21` (Vercel Anycast IP)
   - **TTL**: `1/2 Hour` (or 600 seconds)
3. In Vercel: Add both `tosara.in` and `www.tosara.in`. Configure Vercel to redirect `tosara.in` to canonical `www.tosara.in`.
4. Vercel automatically provisions and renews SSL certificates via Let's Encrypt once DNS records propagate.

### 4.1 Cookie-Less Artifact Sandbox Domain (`tosara-sandbox.in` — Recommended Upgrade)

`ArtifactPreviewPanel.tsx` currently isolates untrusted HTML/SVG artifacts inside an opaque-origin `<iframe sandbox="allow-scripts" referrerPolicy="no-referrer">` with an injected strict `<meta http-equiv="Content-Security-Policy">` (`connect-src 'none'; form-action 'none'; base-uri 'none'`). For full cross-origin process isolation matching Claude.ai (`*.claudeusercontent.com`), provision a separate eTLD+1 domain that never shares cookies or `localStorage` with `tosara.in`:

1. Register a dedicated sandbox domain (e.g., `tosara-sandbox.in`) with **no** shared auth cookies.
2. Point wildcard `*.tosara-sandbox.in` via `CNAME` to your artifact-frame host (e.g., Vercel or Cloudflare Workers) serving each artifact under a unique per-artifact subdomain (`<artifact-id>.tosara-sandbox.in`).
3. Serve the sandbox host with `Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors https://www.tosara.in;`.
4. Add `https://*.tosara-sandbox.in` to `frame-src` in `vercel.json` once provisioned.

---

## 5. Startup Sequence & Health Probes

### Startup Verification Sequence

When the application boots (`node dist/server.js`), the following checks occur:

```
1. assertProductionConfig()
   ├── Validates ALLOW_DEV_HEADER_AUTH !== "true"
   ├── Validates BYOK_ENCRYPTION_KEY is present & 32-byte base64 string
   └── Driver-aware DB check: EITHER DATABASE_URL OR non-temp CHAT_DB_PATH
2. Express App Initialization (createApp)
   ├── Sets security headers (nosniff, SAMEORIGIN, strict-origin)
   ├── Configures app.set("trust proxy", 1) via TRUST_PROXY
   ├── Mounts /health, /healthz, /readyz without authentication
   ├── Mounts /api/cron/* with CRON_SECRET constant-time verification
   └── Attaches requireSupabaseUser middleware to all client /api/* routes
3. Database Connection
   └── Uses getDatabaseClient() (Postgres driver via pg pool when DATABASE_URL is set)
```

### Health Check Endpoints

| Endpoint                      | Auth Required | Success Response                              | Failure Response                                                         | Usage                                                                                             |
| ----------------------------- | ------------- | --------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `GET /health` (or `/healthz`) | **None**      | `200 OK`<br>`{"status":"ok","database":"ok"}` | `503 Service Unavailable`<br>`{"status":"unhealthy","database":"error"}` | Vercel & container liveness probe. Executes `SELECT 1 AS ok` against `getDatabaseClient()`.       |
| `GET /readyz`                 | **None**      | `200 OK`<br>`{"status":"ready",...}`          | `503 Service Unavailable`<br>`{"status":"degraded",...}`                 | Readiness probe verifying database queries, encryption vault status, and Python tool environment. |

---

## 6. Execution Limits & Scheduled Tasks

### 6.1 Vercel Cron Limits & vercel.json

In `vercel.json`:

```json
{
  "crons": [
    {
      "path": "/api/cron/scheduled-tasks",
      "schedule": "0 2 * * *"
    },
    {
      "path": "/api/cron/upload-cleanup",
      "schedule": "0 3 * * *"
    }
  ]
}
```

- **Hobby Plan Limit**: Vercel allows crons to run at most **once per day** on Hobby accounts. Expressions that run more frequently will cause deployment to fail.
- **Batch Execution**: Each invocation of `/api/cron/scheduled-tasks` processes up to `CRON_MAX_TASKS` (default: 10) due runs in a loop within a 25-second time budget before gracefully exiting with HTTP 200.
- **Atomic Locking**: Task runs are locked inside database transactions using optimistic lease acquisition (`UPDATE scheduled_task_runs SET status = 'running' ... WHERE status = 'queued'`). Concurrent cron invocations will never execute the same run twice.

### 6.2 External Scheduler Alternative (for Frequent Schedules on Hobby)

If your workload requires tasks to execute every few minutes without upgrading to Vercel Pro, trigger the endpoint using an external runner:

#### Exact Curl Command

```bash
curl -X GET "https://www.tosara.in/api/cron/scheduled-tasks" \
  -H "Authorization: Bearer <YOUR_CRON_SECRET>" \
  -H "User-Agent: external-scheduler/1.0"
```

#### GitHub Actions Workflow Example (Document Only — Do Not Enable in Repo)

Create `.github/workflows/external-cron.yml`:

```yaml
name: External Task Cron Trigger
on:
  schedule:
    # Runs every 10 minutes (valid on GitHub free tier)
    - cron: "*/10 * * * *"
  workflow_dispatch:

jobs:
  trigger-tasks:
    runs-on: ubuntu-latest
    steps:
      - name: Trigger Scheduled Task Processing
        run: |
          curl -f -X GET "https://www.tosara.in/api/cron/scheduled-tasks" \
            -H "Authorization: Bearer ${{ secrets.CRON_SECRET }}" \
            -H "User-Agent: github-actions-cron/1.0"
```

### 6.3 Timeout Limits & User Experience

- **Request Duration**: Container services run under Vercel Fluid Compute with standard function timeouts (300 seconds default on Hobby; up to 800 seconds on Pro). Top-level `"functions"` maxDuration does not apply to container images because routes are delegated via `"destination": { "service": "backend" }`.
- **User Experience on Exceeded Timeout**:
  - If an AI generation stream exceeds the gateway limit, the edge proxy terminates the HTTP connection with `504 Gateway Timeout`.
  - The frontend client (`ChatWindow.tsx`) detects socket closure (`AbortError`), halts the response spinner, and retains the partial message tokens accumulated up to that point without corrupting conversation history.

---

## 7. Pre-Launch Production Checklist

- [ ] **Supabase Transaction Pooler URI configured**: `DATABASE_URL` contains port `6543` and `pgbouncer=true`.
- [ ] **BYOK Encryption Key Generated**: 32-byte key generated (`openssl rand -base64 32`) and set in `BYOK_ENCRYPTION_KEY`.
- [ ] **Cron Secret Set**: Random 32+ character string configured in both Vercel Environment Variables (`CRON_SECRET`).
- [ ] **Trust Proxy Enabled**: `TRUST_PROXY=1` configured in Vercel environment variables.
- [ ] **Dev Header Auth Disabled**: `ALLOW_DEV_HEADER_AUTH` is unset or `false`.
- [ ] **Supabase Auth Redirect URLs Added**: Custom domain and Vercel preview domains whitelisted in Supabase Dashboard.
- [ ] **GoDaddy DNS Records Propagated**: `CNAME` or `A` records verified with `dig` or `nslookup`.
- [ ] **Health Check Responding**: `curl -f https://www.tosara.in/health` returns `{"status":"ok","database":"ok"}` with HTTP 200.
- [ ] **Enforced CSP Active**: `curl -sI https://www.tosara.in/ | grep -i content-security-policy` returns enforced `Content-Security-Policy` (no `Report-Only`, no `'unsafe-eval'`, no `'unsafe-inline'` in `script-src`).
- [ ] **Database Migrations Applied**: All migrations in `supabase/migrations/` executed against Supabase Postgres.

---

## Appendix: Single-Server SQLite + Litestream Deployment

For self-hosted single-server deployments (e.g. AWS EC2, DigitalOcean Droplet, Hetzner VPS) using SQLite instead of Supabase Postgres:

### Configuration (`/etc/litestream.yml`)

```yaml
dbs:
  - path: /var/data/journal/chat.sqlite
    replicas:
      - type: s3
        bucket: journal-sqlite-backups
        path: db
        endpoint: https://s3.amazonaws.com
        access-key-id: ${AWS_ACCESS_KEY_ID}
        secret-access-key: ${AWS_SECRET_ACCESS_KEY}
```

### Entrypoint Script

```bash
#!/bin/sh
set -e
if [ ! -f /var/data/journal/chat.sqlite ]; then
  litestream restore -if-replica-exists -config /etc/litestream.yml /var/data/journal/chat.sqlite
fi
litestream replicate -config /etc/litestream.yml &
exec node dist/server.js
```

### Disaster Recovery Restore Command

```bash
litestream restore -config /etc/litestream.yml -o /var/data/journal/chat.sqlite https://journal-sqlite-backups.s3.amazonaws.com/db
```

---

## Appendix: Commands When Self-Hosted

On Vercel, commands run in Vercel Sandbox and need no setup. A server of your own needs Docker for them, and `docker-compose.yml` alone gives it none: Sara then says that commands cannot run. Nothing ever runs without a sandbox.

**With Docker Compose**, add the second file:

```bash
docker compose -f docker-compose.yml -f docker-compose.sandbox.yml up -d
docker compose -f docker-compose.yml -f docker-compose.sandbox.yml exec sandbox docker pull python:3.11-slim
```

It starts a second, rootless Docker that sees the chats' files and nothing else of Sara. Its container is privileged, which [Docker's own image requires](https://github.com/docker-library/docs/tree/master/docker#dockerversion-rootless). Do not mount the host's `docker.sock` into the backend instead: that hands the whole host to anyone who gets into the backend.

**Without Compose**, install Docker next to the server, or set `SANDBOX_MODE=os` to use bubblewrap on Linux. Bubblewrap needs no Docker but sets no limit on memory and processors, so choose it only for a server whose users you trust.

| Variable                | Meaning                                                                                                                                                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SANDBOX_MODE`          | `docker` or `os` (Seatbelt on macOS, bubblewrap on Linux and WSL2). Empty means Docker in production, and in development the operating system's sandbox, then Docker. `unsafe-local` has no walls and only works in tests and development. |
| `SANDBOX_DOCKER_IMAGE`  | The image for commands, `python:3.11-slim` by default. It needs `python3` for commands to reach any site.                                                                                                                                  |
| `SANDBOX_NETWORK_ALLOW` | Puts commands into a Docker network of yours. That network then decides what they reach, not Sara's list of sites.                                                                                                                         |

**What commands reach on the internet**, on Vercel and here: the package sites of npm and Python, and any site that the user has allowed for that command.

---

## Related Documentation

- [Autonomous Multi-Agent Guidelines (AGENTS.md)](AGENTS.md)
- [Executive Orchestrator Operating Charter (ORCHESTRATOR.md)](ORCHESTRATOR.md)
- [Repository Overview & Setup (README.md)](README.md)
