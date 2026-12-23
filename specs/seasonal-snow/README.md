# Seasonal snow (chat home)

Quiet falling snow, a snow drift resting on the composer, and a brief
"Season's greetings, {first name}" on the empty chat home, from **Dec 1 to Jan 6**
(local time). The greeting shows for 5 seconds, once per tab session, then
cross-fades to the unchanged SARA wordmark. A snowflake button in the chat
header turns the effect off (remembered per device).

Classification: theme polish (Rule 12 fast path). See [choices.md](choices.md).

## Invariants

- Nothing runs outside the season window or once the user turns it off; the
  canvas and drift are lazy-loaded, so they cost nothing to download then.
- Nothing runs while a conversation is open: the layer is mounted only inside
  the empty chat home and unmounts on the first message.
- No React state updates per frame; the loop pauses when the tab is hidden or
  the pane has no size.
- OS reduce-motion or Sara's per-theme "Reduce motion" freezes the flakes as a
  still frame.
- Decorative only: `aria-hidden`, `pointer-events: none`, absolutely positioned
  (no layout shift; composer stays fully clickable).
- Colours come from CSS variables keyed on `data-color-scheme` with per-theme
  overrides, so every built-in theme and every imported custom theme is covered.
- Off under browser automation (`navigator.webdriver`) unless explicitly forced
  on, so existing e2e expectations stay deterministic.

## Tasks

| ID  | Task                                                                                                         | Write scope                                                               | Depends |
| --- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- | ------- |
| T1  | Season window, preference, greeting text, flake physics                                                      | `frontend/src/app/seasonal/seasonalEffects.ts` (+test)                    | –       |
| T2  | Snow canvas + drift layer                                                                                    | `frontend/src/app/seasonal/SeasonalSnowLayer.tsx`                         | T1      |
| T3  | Greeting → wordmark swap + preference hook                                                                   | `frontend/src/app/seasonal/SeasonalGreeting.tsx`, `useSeasonalEffects.ts` | T1      |
| T4  | Per-theme snow colour tokens + drift styling                                                                 | `frontend/src/index.css`                                                  | –       |
| T5  | Wire into the empty chat home + header toggle                                                                | `frontend/src/features/chat/components/ChatWindow.tsx`                    | T2–T4   |
| T6  | E2E: renders in season across themes, once-per-session greeting, toggle persists, off-season, reduced motion | `frontend/e2e/seasonal-snow.spec.ts`, `frontend/playwright.config.ts`     | T5      |

## Definition of done

`npm run typecheck`, `npm test`, `npm run build`, `npm run lint`,
`npm run format:check` and `npm run check:feature-boundaries` pass; the new
e2e spec passes; screenshots reviewed in light, dark, high-contrast and
Solarized light.

## Status

T1–T6 done (2026-12-23). Gates: typecheck 0 errors; `npm test` (frontend) 1028/1028;
`vite build` clean (snow chunk 1.6 kB gzip, lazy); lint 0 errors on changed files;
feature boundaries valid; `e2e/seasonal-snow.spec.ts` 16/16 (Chromium + WebKit).

### Audit (2026-12-23)

Verified: all 22 built-in themes paint flakes and show the drift (pixel check +
screenshot montage); 390 px mobile with a long name; snow costs ~2.7 ms of
main-thread work per second (~0.27% of one core); 0 ms when off.

Fixed during audit (BLOCKING):

- The greeting's tree shape changed when it ended, remounting the wordmark
  (possible one-frame flicker). The wrapper is now always rendered.
- Long first names overflowed narrow screens; the greeting now wraps.
- The drift could cover UI stacked above the composer (team-preset pill,
  queued rows). It now hides whenever the shell is not the top element.

Also: animation capped at 60 fps (halves work on 120 Hz screens); layer
components memoized. A regression test covers the stacked-UI case.

Pre-existing e2e failures, reproduced on clean HEAD `c5380d78` and unrelated:
`agent-swarm-tools.spec.ts` (2 drawer-width assertions) and
`color-theme-picker.spec.ts` (4, "Themes" button not found).

## Known Issues

- NON-BLOCKING: removal on first message is structural (the layer lives inside
  the `isEmptyChat` branch) and not covered by e2e, because sending a message
  needs the chat backend mocked.
- NON-BLOCKING: `ChatWindow.tsx` and `index.css` already fail `prettier --check`
  on lines this change does not touch; only the new code was formatted.
