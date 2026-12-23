# Seasonal snow — choices

## Governance

- **Rule 12 classification: fast path (theme polish).** Purely decorative, no
  new dependency, no data, no backend, no new workflow. Pattern reference:
  claude.ai's seasonal snow on its home screen.
- **Rule 13:** touches no frozen surface; confined to the empty chat home.

## Decisions

- **Window:** Dec 1 – Jan 6 inclusive, user's local time. (Founder decision.)
- **Greeting:** "Season's greetings, {first name}" for 5 s, then cross-fade to the
  SARA wordmark, which stays the brand mark. (Founder decision.) Shown **once per
  tab session** so a new chat never makes people wait 5 s for the home to settle.
  The onboarding first-chat greeting keeps priority and is untouched.
- **Toggle:** a snowflake button in the chat header (empty home only, in season
  only), stored in `localStorage` as `sara_seasonal_effects_v1`. Turning it off
  also skips the greeting.
- **Rendering:** one `<canvas>` with a `requestAnimationFrame` loop (≈ 1 flake per
  14k px², capped at 220, devicePixelRatio capped at 2). Chosen over DOM/CSS
  flakes, which would create hundreds of animated nodes inside the hottest React
  tree in the app.
- **Colours:** CSS variables (`--sara-snow-*`) with scheme defaults plus per-theme
  overrides in `index.css`, not new `ColorThemeTokens` fields — avoids touching 22
  theme definitions, their tests and the custom-theme import parser, and covers
  imported themes automatically.
- **Drift placement:** measured from `[data-testid="chat-composer-shell"]` with
  `ResizeObserver` from `ChatWindow`, so `ChatInput.tsx` (busy, has uncommitted
  work) is not modified.
- **Automation:** disabled when `navigator.webdriver` is true unless the stored
  preference is `"on"`, keeping existing Playwright specs deterministic.
