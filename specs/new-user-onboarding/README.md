# New-user onboarding

After a **new** account is created, Sara shows a short personalization flow (name, profession, goals) before the first chat, similar to Claude's first-run experience. Existing accounts never see it.

## Status

All tasks implemented. Flow mirrors Claude's first-run (no reference screenshots; based on Claude's known flow): account basics (full name, preferred name, 18+ and Terms/Privacy consent), "A few things to know" notice, usage (Personal/Work/School), work, interests. Skip is offered only after the required consent steps. The first chat shows a one-time "Good <part of day>, <name>" heading in place of the wordmark; after the first message the standard Sara home returns. The keyboard-hint row under the composer and starter chips were removed at the Coordinator's request.

Pending outside this repo: apply `supabase/migrations/20261218000000_user_profiles.sql` to Supabase (no DB credentials available to the agent).

## Invariants

- "Needs onboarding" is decided **server-side**: no `user_profiles` row, or `onboarding_completed_at IS NULL`. Never localStorage.
- The migration backfills every existing `auth.users` row as completed, so only accounts created afterwards have no row.
- Skipping counts as completed (no nagging); `onboarding_skipped` records it.
- Answers live in `answers` (jsonb) so question changes need no schema migration.
- Per-user, owner-scoped RLS, same pattern as `user_chat_preferences`.

## Tasks

| #   | Task                                                   | Owner scope                                                                                     | Depends         | Status |
| --- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | --------------- | ------ |
| T0  | This spec + choices.md                                 | `specs/new-user-onboarding/`                                                                    | -               | done   |
| T1  | `user_profiles` migration + SQLite table + backfill    | `supabase/migrations/`, `backend/src/platform/database/chatDatabase.ts`                         | T0              | done   |
| T2  | Backend repository + `GET/PUT /profile` routes + tests | `backend/src/domains/profile/`, `packages/contracts/src/schemas/index.ts`, `backend/src/app.ts` | T1              | done   |
| T3  | Frontend API client + `useOnboardingStatus`            | `frontend/src/app/`                                                                             | T2              | done   |
| T5  | Route guard to `/onboarding` for new accounts only     | `frontend/src/App.tsx`, `frontend/src/app/auth/`                                                | T3              | done   |
| T4  | `/onboarding` screens matching Claude's flow           | `frontend/src/features/onboarding/`                                                             | screenshots, T3 | done   |
| T6  | Answers -> system prompt + empty-chat starters         | chat domain                                                                                     | T2, T4          | done   |
| T7  | Playwright e2e (new vs existing user, skip)            | `frontend/e2e/`                                                                                 | T4, T5          | done   |

## Definition of Done

`npm run typecheck`, `npm test`, `npm run build` clean; applicable CI gates pass; an existing account is never redirected; a new account is redirected once and not again after finish or skip.

## Known Issues

Non-blocking, accepted by design:

- Fail-open: if `GET /api/profile` times out (8s) or errors, the user is treated as onboarded so nobody is locked out. A genuinely new user could then skip onboarding during an outage, or if the backend ships before the migration is applied. Apply the migration before or with the deploy.
- SQLite deployments only: the first-run backfill marks users found in any table with a `user_id`. A user who signed in before but never saved anything gets onboarding once. Production (Postgres) backfills from `auth.users` and is unaffected.
- The 18+ age gate mirrors Claude; confirm it fits Sara's audience (students under 18 would be blocked).
- The onboarding page uses a fixed light palette like the sign-in page; it does not follow the in-app color theme.
- Pre-existing chat UI, not changed here: the composer shows a blue focus ring on load and a generic "Model" label on mobile.
