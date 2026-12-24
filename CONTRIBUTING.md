# Contributing to Sara

Thank you for contributing to Sara! This guide covers local setup, repository conventions, and verification gates.

## Repository Layout

- `packages/contracts/` — Shared TypeScript types and Zod schemas (`@charan-interiors/contracts`)
- `backend/` — Node.js / Express API, BYOK routing, RAG indexing, and FSRS-6 study engine
- `frontend/` — React + Vite + Tailwind CSS v4 web workspace
- `chapter_engine/` — Python PDF extraction and chapter segmentation engine
- `docs/` — Architecture notes, audits, compliance records, and archived drafts

## Local Setup

1. Install dependencies from the repository root (Node 22+):
   ```bash
   npm ci
   ```
2. Copy `.env.example` to `.env.local` and fill in your local configuration. Never commit real secrets or API keys.
3. Build shared contracts before running typechecks or dev servers:
   ```bash
   npm run --workspace=@charan-interiors/contracts build
   ```

## Operating Rules

Please follow [AGENTS.md](AGENTS.md) for architecture and scope guidelines:

- Keep changes small, focused, and atomic.
- Respect module and domain boundaries.
- Do not add new features or dependencies to frozen surfaces (see Rule 13 in `AGENTS.md`).

## Verification Before Opening a PR

Run these checks from the repository root:

```bash
npm run typecheck
npm test
npm run build
npm run check:feature-boundaries
npm run check:backend-domain-boundaries
npm run audit:secrets
```

If you modify code formatting or ESLint-checked files, also run `npm run lint` and check formatting on the files you touched.

## Pull Request Process

1. Create a focused branch from `main`.
2. Fill out the PR template (`.github/PULL_REQUEST_TEMPLATE.md`).
3. Include evidence of verification (test results, screenshots for UI changes).
4. Ensure all CI workflows pass before requesting review.
