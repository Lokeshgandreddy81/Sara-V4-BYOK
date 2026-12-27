# Settings screens polish: Memory, Usage, Themes

Fast path (Rule 12): visual polish inside the existing design system. No new features, routes,
data or dependencies; every control keeps its behaviour, labels, test ids and ARIA.

## Problem

The three account-menu screens drift from the rest of Sara (Projects, Customize > Providers):

- **Memory:** the Privacy & DPDP block is a shadowed card holding four more bordered cards, wider
  than and misaligned with the memory list below it, with off-brand green buttons. The memory list
  sits in a narrower centred column, so the page has two left edges.
- **Usage:** a toolbar of nine pills, a bordered status banner, section headings indented past the
  page title, and monospace numbers mixed with sans.
- **Themes:** the list is inset from the page title, the selected row is a heavy navy block, and
  the appearance settings use native checkboxes.

## Sara design metrics (taken from Projects and Customize > Providers)

1. One left edge: content starts at the page title's left edge; no centred narrower columns.
2. Editorial serif (`font-serif`) for page and section headings; sans for everything else.
3. Flat surfaces: no shadows, no card-in-card. Structure comes from whitespace and hairline
   dividers (`--border-weak`), not boxes.
4. Pills: buttons and badges are `rounded-full`. Primary is ink (`--text-strong` fill), secondary
   is a soft fill (`--surface-inset`), destructive is red text that fills only on confirm.
5. Inputs are borderless soft fills (`--surface-inset`).
6. Switches are ink when on, the same component everywhere; no native checkboxes.
7. Numbers use `tabular-nums` in the sans face, not monospace.
8. Monochrome: colour only for state (red for destructive or over budget, amber for warning).

## Tasks

| ID  | Task                                                                   | Write scope                                                                              | DoD                                                                                                |
| --- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| T1  | Memory: flatten the Privacy block, align the memory list to one column | `frontend/src/features/customize/components/{PrivacyDpdpPanel,MemoryManagerPanel}.tsx`   | Metrics 1–8 hold in a screenshot; controls, labels and test ids unchanged                          |
| T2  | Usage: quieter toolbar, flat status, aligned sections, tabular numbers | `frontend/src/features/customize/components/UsageBudgetPanel.tsx`                        | Same                                                                                               |
| T3  | Themes: align the list, pill controls, switches for checkboxes         | `frontend/src/app/theme/ColorThemePicker.tsx`, the Themes wrapper in `CustomizePage.tsx` | Same; `ColorThemePicker.test.ts` passes                                                            |
| T4  | Verify                                                                 | none                                                                                     | Repo gates, the two Playwright specs above and `memory-usage-navigation`, before/after screenshots |

T1–T3 touch disjoint files and run in that order, each checked by screenshot before the next.

## Status

T1–T3 done; T4 verified (see the commit). Each screen was screenshotted before and after in the
default light theme and in Dark Modern, and every restyled control was clicked through: the
privacy switches, notice language, erase confirmation, the Usage Export menu (open, Escape,
outside click), the window selector, the theme switches (by label and by switch) and theme choice.

Decisions:

- The switch and pill class names stay local to each panel rather than a new shared module, to
  keep the change inside the files already in scope.
- Usage's four export buttons became one Export menu with the same four actions.
- Usage's hard-coded `neutral-*` colours and white boxes moved to theme tokens, so the screen now
  follows dark themes instead of showing white cards.

## Known Issues

1. ~~The navy selected theme row is unchanged.~~ **Fixed:** the selected row follows metric 3 and
   8 in every theme: a soft `--surface-inset` fill, `--text-strong` name, `--text-muted`
   description, and a check mark so selection never relies on colour alone. The four
   `--theme-picker-row-selected-*` tokens (VS Code parity) are gone from all 22 themes, the
   import mapping and `index.css`; saved custom themes that still carry them load unchanged. The
   unit tests now require `--text-strong` on `--surface-inset` ≥ 4.5:1 in every theme.
2. ~~`color-theme-picker.spec.ts` was already failing.~~ **Fixed:** it opens Themes from the
   account menu; the row-height check measures unzoomed CSS pixels (the default zoom is 85%); the
   Light (Visual Studio) token check reads the theme's own definition, which commit `45815dec`
   retuned; and the removed per-row gear test is replaced by one for the per-theme Appearance
   setting (Crisp borders applies to the active theme only and follows it). The settings popover
   it used to open (`ThemeSettingsPopover`) is no longer reachable from the UI.

## Update 2026-12-27: simpler screens

Commit `a114f223` replaced these screens with simpler ones. The owner confirmed that it dropped
these on purpose:

- **Memory:** search, source filter, tags, injection preview, trash and undo.
- **Usage:** source and provider filters, conversation sorting and pruning.
- **Themes:** the appearance settings (Crisp borders, text size, sidebar mode, code syntax,
  streaming, timestamps, Zen mode, Match OS theme). Values that people saved before still apply.

Theme rows are 34 px with a mouse and 44 px, a full touch target, where
`FULL_ZOOM_VIEWPORT_QUERY` matches (narrow or touch screens). The Playwright specs check both.

### Privacy has its own page

`a114f223` also took the Privacy controls off the Memory page. That was not on purpose: they were
the only way to give or withdraw DPDP consent, switch redaction, confirm being 18+, and download or
erase one's data. The owner chose a page of its own, so **Privacy** is now in the account menu after
Themes (`PrivacyDpdpPanel`, in the same column, rows and switches as Memory and Usage).

- The controls keep their labels, test ids and requests. `frontend/e2e/privacy-controls.spec.ts`
  uses each of them from the account menu, on desktop and on a phone.
- After erasing, Safari could drop the "Your data is erased" message: it cancels the sign-in
  screen's download when a page load starts, and `lazyWithRetry` answers with a reload of its own.
  The panel now sets the address before it loads the page, so either reload shows the message.
