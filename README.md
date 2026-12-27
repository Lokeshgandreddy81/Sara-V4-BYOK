# Sara (Version 4)

[![Security & Audit](https://github.com/Lokeshgandreddy81/OpenedUP/actions/workflows/security.yml/badge.svg)](https://github.com/Lokeshgandreddy81/OpenedUP/actions/workflows/security.yml)
[![TypeScript Strict](https://img.shields.io/badge/TypeScript-Strict%205.8-blue.svg)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-24.12%2B-green.svg)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Sara ([www.tosara.in](https://www.tosara.in)) brings document analysis, spend review, frontier model-backed chat, interactive code execution artifacts, and automated engineering workflows into one unified workspace.

## Features

- **Frontier Model-Backed Chat (BYOK):** Connect your own API keys (encrypted at rest) for supported LLM providers.
- **Document & Spend Analysis:** Extract searchable PDF text locally, run OCR on scanned documents, and review receipts/spend.
- **Interactive Code Execution:** Run isolated code execution and generate downloadable artifacts via Vercel Sandbox or Docker.
- **Automated Workflows:** Schedule recurring tasks and background workers for document processing and cleanup.
- **Connectors:** Users connect their own MCP servers, including Gmail, Drive and the other Google Workspace apps, with their own accounts or OAuth apps.

## Architecture

- **Frontend (`frontend/`):** React + Vite application owning product interactions and feature state.
- **Backend (`backend/`):** Express API owning authenticated requests, provider dispatch, persistence, and isolated tool execution.
- **Shared Contracts (`packages/contracts/`):** Shared TypeScript request/response shapes and schemas.
- **Python Utilities (`python/`):** Document-processing and PDF extraction utilities.

Keep cross-workspace contracts in `packages/contracts` and product behavior with the feature that owns it. See [architecture boundaries](packages/docs/ARCHITECTURE.md) for details.

## Quickstart (Local Development)

### Prerequisites

- **Node.js:** Version specified in `.nvmrc` (24.12+)
- **npm:** 10 or newer
- **Python:** 3.9 or newer (for local PDF processing)
- **Supabase Project:** Required for authentication and storage

### 1. Install & Run

```bash
npm ci
npm run dev
```

Open <http://localhost:5173>. Vite proxies API requests to the backend on port `3000`. Chat and scanned-document OCR use a provider key configured by the user; searchable PDF text is extracted locally when possible.

### 2. Environment Setup (Supabase Auth)

Openedup uses Supabase Auth for email/password accounts, Google sign-in, email confirmation, password recovery, and protected API sessions. The backend verifies each bearer token with Supabase Auth and only accepts users whose email is confirmed.

> **Security:** The browser uses the Supabase publishable key (`VITE_SUPABASE_PUBLISHABLE_KEY`). Never put a Supabase secret or `service_role` key in the frontend.

Set these values before enabling sign-in:

- `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `frontend/.env`.
- `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in `backend/.env`.

In your Supabase dashboard:

1. Set the project **Site URL** and add each app origin's `/auth/callback` URL (local and production) to the Auth **Redirect URLs** allowlist.
2. Enable **Email/Password** and **Google** providers, keeping email confirmation enabled.
3. Configure custom SMTP in Supabase before production email delivery (the built-in sender is intended for testing only).

## Docker Compose

For a self-hosted containerized stack:

1. Copy `.env.example` to `.env` on a fresh checkout.
2. Fill `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` from your Supabase project's **Settings → API Keys**.
3. Generate the BYOK encryption key and set it as `BYOK_ENCRYPTION_KEY` in `.env` (keep this key backed up; to rotate with zero downtime, move the previous key into `BYOK_FALLBACK_ENCRYPTION_KEYS`, set the new `BYOK_ENCRYPTION_KEY`, and re-encrypt records under the v2 envelope):

```bash
openssl rand -base64 32
```

4. Start the stack:

```bash
docker compose up --build
```

The Compose stack serves the app on port `8080`. Retain the `openedup-data` volume to preserve account data. Never commit populated `.env` files.

## Vercel Deployment

The root `vercel.json` routes the Vite frontend and Express API through Vercel Services. The API uses the repository-root `Dockerfile` so its build context includes the monorepo lockfile, contracts, backend, and Python PDF extractor.

- **Database:** Set `DATABASE_URL` in the backend service's Production environment using the Supabase **shared transaction pooler** URI. The API refuses to fall back to SQLite in production, and `/readyz` checks database reachability. Apply all SQL migrations under `supabase/migrations/` before using the backend.
- **Storage & Sandbox:** Private Supabase Storage buckets handle uploads, skill packages, and generated chat files. Chat code execution uses the isolated Vercel Sandbox SDK (authenticated via Vercel OIDC).
- **Environment Variables:**
  - Frontend: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`
  - Backend: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `BYOK_ENCRYPTION_KEY`, `DATABASE_URL`
- **Background Workers:** Serverless functions do not keep local polling loops alive. Deploy `node dist/scheduled-worker.js` (every minute) and `node dist/upload-cleanup-worker.js` (daily) as scheduled jobs, or see [DEPLOY.md](DEPLOY.md) for Vercel Cron HTTP endpoints (`/api/cron/scheduled-tasks` and `/api/cron/upload-cleanup`).

## Contributing

Contributions are welcome! Before opening a pull request, please ensure all checks pass from the repository root:

```bash
npm run typecheck
npm test
npm run lint
npm run build
```

The root [`package.json`](package.json) owns the workspace commands, and [CI](.github/workflows/ci.yml) is the source of truth for required checks.

## Documentation

- [Production Deployment Guide (DEPLOY.md)](DEPLOY.md)
- [Pre-deployment Runbook (PREDEPLOY.md)](PREDEPLOY.md)
- [OpenAPI Contract](packages/docs/api/openapi.yaml)
- [Autonomous Multi-Agent Guidelines (AGENTS.md)](AGENTS.md)
- [Executive Orchestrator Operating Charter (ORCHESTRATOR.md)](ORCHESTRATOR.md)
- [Feature Specs & Implementation Notes](specs/)

## Security

Production must use authenticated identity and an isolated execution runtime (Vercel Sandbox on Vercel, Docker for the standalone server). In development, commands run behind the sandbox of macOS or Linux. `SANDBOX_MODE=unsafe-local` has no walls and is meant for tests. Commands reach only package sites and what the user allows; see [DEPLOY.md](DEPLOY.md). Report vulnerabilities through GitHub Private Vulnerability Reporting.

## License

Distributed under the [MIT License](LICENSE). Copyright (c) 2026 Charan Interiors / Openedup Contributors.
