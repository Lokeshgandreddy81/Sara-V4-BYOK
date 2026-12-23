# Boot loading flicker (confirmed bug, Rule 12 fast path)

## Symptom

Opening `/chat` while signed in flashed three different loading states in a
row: "Checking your session" → "Loading your profile" → the full-screen
pulsing chat skeleton → the app. Each swap is a visible flicker, and returning
users paid the profile round trip on every load.

## Causes

1. `RequireAuth` rendered two spinners with different labels for the session
   and profile phases.
2. `useOnboardingStatus` always waited for `GET /api/profile`, even for users
   whose onboarding finished long ago (onboarding is one-way).
3. The chat route's lazy chunk only started downloading after the profile
   request finished (a request waterfall), so its skeleton showed next.

## Fix

| ID  | Change                                                                                                                                                  | Scope                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| T1  | Per-device cache of "onboarding done" (`sara_onboarding_done_v1_<uid>`), written only from a real server answer; the request still runs and corrects it | `frontend/src/app/profile/useOnboardingStatus.ts` (+test) |
| T2  | One `BootLoader` for both phases with one label; content fades in after 400 ms so quick loads show only the background                                  | `frontend/src/app/auth/RequireAuth.tsx`, `index.css`      |
| T3  | Start the chat chunk download at boot when the URL is `/chat`, in parallel with auth and profile                                                        | `frontend/src/App.tsx`                                    |
| T4  | E2E: returning user never sees the loader; first visit sees one delayed loader; stale cache is corrected by the server                                  | `frontend/e2e/boot-loading.spec.ts`                       |

## Invariants

- Fail-open is unchanged: an unreadable profile still lets the user in, but is
  never written to the cache.
- The server stays authoritative: if it says onboarding is needed, the cache is
  cleared and the user is redirected.

## Known Issues

- NON-BLOCKING: the first ever load on a new device still waits for the profile
  request (by design; nothing is cached yet).
