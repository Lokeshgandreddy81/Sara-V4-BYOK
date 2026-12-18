# Choices

## C1: Update the tests, leave the components

Each failing assertion pinned a look that a later commit changed on purpose:

- Comparison table (T1): 8b24a43d replaced `transparent` with `var(--surface-base)` on the table, sticky header, rows and pinned columns. The sticky cells need an opaque fill to cover cells scrolling beneath them, and the fill has to match the table's own surface. bd66cbef then framed the table with a `--border-weak` border.
- Composite and A2UI cards (T2, T3): b4f4c18e, recorded as T6 in `specs/chat-ui-refinement/README.md` and checked by screenshot at 1440 and 390 px in dark and light themes, gave `PresentationFrame` a hairline `--border-weak` border and a raised header band, and tinted the callouts by tone. The card background stays transparent, so it still sits on Sara's surface.
- Jump to latest (T4): the same commit (chat-ui-refinement T3, "Scroll-to-bottom button covers the last lines of answer text on phone") centered the phone control on purpose. The old assertion, that Continue ends left of the control, only held while the control was pinned to the right edge.

Restoring the old looks would undo those decisions, so the fixes are in the test.

## C2: Compare against resolved theme tokens

`themeTokenValue(scope, token, property)` sets `property: var(token)` on a probe element inside the element under test and returns the computed value. Assertions then compare against the active theme rather than literal colors, so they hold in every theme and catch hard-coded colors that ignore it. The badge check accepts the theme's quiet text tokens (`--text-strong`, `--text-weak`, and `--color-neutral-800`, which 099131c3 maps onto theme tokens), as the old check accepted a set of greys.

## C3: For the jump control, check the tap target instead of the position

With a centered control, no layout can keep the 203 px Continue button out of its column on a 375 px phone. The test now scrolls so that Continue rests on the chat log's bottom edge, the worst case for a control anchored to the bottom. It confirms the control is still showing there, then hit-tests the button's center with `elementFromPoint`. That pins what matters, a tap on Continue submits, and leaves the control free to sit anywhere that does not block it. The partial overlap that remains is logged under Known Issues.

## C4: The bottom-center belongs to the jump control

T5 replaces C3's "partial overlap is acceptable" with a layout that keeps the guide's primary action out of the control's way. On phones the jump-to-latest control floats at the bottom center of the chat log (chat-ui-refinement T3). The guide's actions therefore sit at the row's edges and leave the center empty:

- The `pr-12 sm:pr-0` lane on the summary footer is gone. It reserved room for the old right-edge control, which no longer exists, and it pushed Continue onto its own row, where its 203 px label crossed the center. Back and Continue now share one row, as on the question steps.
- Below `sm` the primary button reads "Continue"; from `sm` up it reads "Continue with these answers". The rest of the phrase stays in the accessible name (`sr-only sm:not-sr-only`), so screen readers, voice control and tests address the button the same way at every width.
- At the worst-case scroll position (Continue resting on the log's bottom edge, control showing), Continue clears the control at every width from 320 to 767 px. It ends up 42 px clear at 375. The e2e test pins this, together with the one-row footer.

The fix is in the block, not the control. Moving the control, for example so it straddles the log's lower edge, would change T3's verified placement, and the control would then also overlap the composer of each of the three hosts that render `ChatMessages`. The guide only has to avoid the center of the row, which needs no knowledge of the control's exact size or offset. A lane sized to the old control went stale the moment the control moved.

"Record a decision" keeps its full label. "Record" on its own reads as an audio action. It is a secondary action and the guide's last element, and the overlap it keeps is listed under Known Issues.
