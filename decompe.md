# Kimbie Dark Theme — Task Decomposition (`decompe.md`)

> Goal: Add **Kimbie Dark** (`kimbie-dark`, dark scheme) to Sara's theme catalog so it matches Antigravity's Kimbie Dark appearance 1:1 across Chat, Color Themes studio, Providers, Benchmarks, Projects, Artifacts, and Code blocks.

---

## Reference Palette (Antigravity Kimbie Dark)

| Role                   | Token                                        | Value                       |
| ---------------------- | -------------------------------------------- | --------------------------- |
| Shell / Sidebar / Rail | `--theme-bg-canvas`                          | `#362712`                   |
| Main Surface / Editor  | `--surface-base`                             | `#221a0f`                   |
| Raised Surface / Cards | `--surface-raised`                           | `#2c2113`                   |
| Inset / Inputs / Pills | `--surface-inset`                            | `#47361e`                   |
| Hairline Border        | `--border-weak`                              | `rgba(211, 175, 134, 0.16)` |
| Primary Text           | `--text-strong`                              | `#d3af86`                   |
| Secondary Text         | `--text-weak`                                | `#b7946e`                   |
| Muted Text             | `--text-muted`                               | `#84613d`                   |
| Brand Accent           | `--accent-brand`                             | `#dc9656`                   |
| Brand Accent Hover     | `--accent-brand-hover`                       | `#e6a86e`                   |
| Focus Ring             | `--theme-focus-ring`                         | `#a57a4c`                   |
| Code Block BG / Border | `--theme-code-bg` / `--theme-code-border`    | `#221a0f` / `#47361e`       |
| Picker Selected Row    | `--theme-picker-row-selected-bg` / `-border` | `#6e5028` / `#a57a4c`       |

---

## Atomic Subtasks

### T1 — Register `kimbie-dark` in Theme Catalog & Pre-Paint Bootstrap

- **Owner**: Theme Core
- **Dependencies**: None
- **Allowed Write Scope**:
  - `frontend/src/app/theme/colorTheme.ts`
  - `frontend/index.html`
- **Work**:
  1. Extend `ColorThemeId` union with `"kimbie-dark"`.
  2. Add `kimbie-dark` (`name: "Kimbie Dark"`, `description: "Kimbie Dark"`, `scheme: "dark"`) to `COLOR_THEMES` with the exact reference tokens above.
  3. Add `"kimbie-dark": "#362712"` to `darkIds` in `frontend/index.html` pre-paint bootstrap.
- **Definition of Done**:
  - `COLOR_THEMES` exposes 12 themes including `kimbie-dark`.
  - `index.html` `darkIds` matches `kimbie-dark`'s `--theme-bg-canvas` (`#362712`).

### T2 — Add Live Preview Swatch, Wordmark, & Kimbie Dark Syntax Tokens

- **Owner**: Theme Styling
- **Dependencies**: T1
- **Allowed Write Scope**:
  - `frontend/src/index.css`
- **Work**:
  1. Add `[data-preview-theme="kimbie-dark"]` swatch variables (`#362712` canvas, `#221a0f` base, `#2c2113` raised, `#dc9656` accent).
  2. Add `[data-color-theme="kimbie-dark"]` warm umber wordmark filter & `#2c2113` cutout backing, `#6e5028` selection highlight, and Kimbie Dark PrismJS syntax token overrides (`#98676a` keywords, `#889b4a` strings, `#8ab1b0` functions, `#f06431` types/numbers, `#f79a32` constants, `#a57a4c` comments, `#dc3958` operators).
- **Definition of Done**:
  - Live mini-IDE preview, `SARA` wordmark, and code blocks match Kimbie Dark cleanly.

### T3 — Update Unit & E2E Theme Tests

- **Owner**: Theme QA
- **Dependencies**: T1, T2
- **Allowed Write Scope**:
  - `frontend/src/app/theme/colorTheme.test.ts`
  - `frontend/src/app/theme/ColorThemePicker.test.ts`
  - `frontend/e2e/color-theme-picker.spec.ts`
- **Work**:
  1. Update `COLOR_THEMES.length` (`12`) and ordered ID list in `colorTheme.test.ts`, plus assert `kimbie-dark` tokens and reload persistence.
  2. Assert `color-theme-row-kimbie-dark` renders in `ColorThemePicker.test.ts`.
  3. Include `kimbie-dark` in `color-theme-picker.spec.ts`.
- **Definition of Done**:
  - `src/app/theme/*.test.ts` and `e2e/color-theme-picker.spec.ts` pass 100%.

### T4 — Visual Audit Across All Workspace Screens (Playwright Screenshots)

- **Owner**: Visual Verifier
- **Dependencies**: T1, T2, T3
- **Allowed Write Scope**: None (read-only verification + preview artifact)
- **Work**:
  1. Capture `1440×900` screenshots of `kimbie-dark` across Chat, Color Themes, Providers, Benchmarks, Coding Agents, Projects, and Artifacts.
  2. Inspect every screenshot against Antigravity's Kimbie Dark screenshot and create `kimbiedark-preview.md`.
- **Definition of Done**:
  - Zero contrast regressions and all 7 screens match Kimbie Dark.

### T5 — Quality Gates & User Review Gate

- **Owner**: Integrator
- **Dependencies**: T4
- **Allowed Write Scope**: Verified files from T1–T3 only
- **Work**:
  1. Run `npm run format:check`, `npm run typecheck`, `npm run check:feature-boundaries`, `npm run build`, unit tests, and E2E tests.
  2. **Hold commit** until the user reviews `kimbiedark-preview.md` and approves committing.
- **Definition of Done**:
  - All gates pass with 0 errors and preview is ready for user review.
