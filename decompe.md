# Solarized Dark Theme — Task Decomposition (`decompe.md`)

> Goal: Add **Solarized Dark** (`solarized-dark`, dark scheme) to Sara's theme catalog so it matches Antigravity's Solarized Dark appearance 1:1 across Chat, Color Themes studio, Providers, Benchmarks, Projects, Artifacts, and Code blocks.

---

## Reference Palette (Antigravity Solarized Dark)

| Role                      | Token                                        | Value                       |
| ------------------------- | -------------------------------------------- | --------------------------- |
| Shell / Sidebar / Rail    | `--theme-bg-canvas`                          | `#00212b`                   |
| Main Surface / Editor     | `--surface-base`                             | `#002b36`                   |
| Raised Surface / Cards    | `--surface-raised`                           | `#073642`                   |
| Inset / Inputs / Pills    | `--surface-inset`                            | `#0a4150`                   |
| Hairline Border           | `--border-weak`                              | `rgba(147, 161, 161, 0.16)` |
| Primary Text              | `--text-strong`                              | `#eee8d5`                   |
| Secondary Text            | `--text-weak`                                | `#93a1a1`                   |
| Muted Text                | `--text-muted`                               | `#657b83`                   |
| Brand Accent / Focus Ring | `--accent-brand` / `--theme-focus-ring`      | `#2aa198`                   |
| Brand Accent Hover        | `--accent-brand-hover`                       | `#35b8ae`                   |
| Code Block BG / Border    | `--theme-code-bg` / `--theme-code-border`    | `#00212b` / `#0a4150`       |
| Picker Selected Row       | `--theme-picker-row-selected-bg` / `-border` | `#005a6f` / `#2aa198`       |

---

## Atomic Subtasks

### T1 — Register `solarized-dark` in Theme Catalog & Pre-Paint Bootstrap

- **Owner**: Theme Core
- **Dependencies**: None
- **Allowed Write Scope**:
  - `frontend/src/app/theme/colorTheme.ts`
  - `frontend/index.html`
- **Work**:
  1. Extend `ColorThemeId` union with `"solarized-dark"`.
  2. Add `solarized-dark` (`name: "Solarized Dark"`, `description: "Solarized Dark"`, `scheme: "dark"`) to `COLOR_THEMES` with the exact reference tokens above.
  3. Add `"solarized-dark": "#00212b"` to `darkIds` in `frontend/index.html` pre-paint bootstrap.
- **Definition of Done**:
  - `COLOR_THEMES` exposes 7 themes including `solarized-dark`.
  - `index.html` `darkIds` matches `solarized-dark`'s `--theme-bg-canvas` (`#00212b`).

### T2 — Add Live Preview Swatch, Wordmark, & Solarized Dark Syntax Tokens

- **Owner**: Theme Styling
- **Dependencies**: T1
- **Allowed Write Scope**:
  - `frontend/src/index.css`
- **Work**:
  1. Add `[data-preview-theme="solarized-dark"]` swatch variables (`#00212b` canvas, `#002b36` base, `#073642` raised, `#2aa198` accent).
  2. Add `[data-color-theme="solarized-dark"]` wordmark filter & `#073642` cutout backing, `#005a6f` selection highlight, and Solarized Dark PrismJS syntax token overrides (`#859900` keywords, `#2aa198` strings, `#b58900` types, `#d33682` numbers, `#268bd2` functions, `#586e75` comments, `#cb4b16` operators).
- **Definition of Done**:
  - Live mini-IDE preview, `SARA` wordmark, and code blocks match Solarized Dark cleanly.

### T3 — Update Unit & E2E Theme Tests

- **Owner**: Theme QA
- **Dependencies**: T1, T2
- **Allowed Write Scope**:
  - `frontend/src/app/theme/colorTheme.test.ts`
  - `frontend/src/app/theme/ColorThemePicker.test.ts`
  - `frontend/e2e/color-theme-picker.spec.ts`
- **Work**:
  1. Update `COLOR_THEMES.length` (`7`) and ordered ID list in `colorTheme.test.ts`, plus assert `solarized-dark` tokens and reload persistence.
  2. Assert `color-theme-row-solarized-dark` renders in `ColorThemePicker.test.ts`.
  3. Include `solarized-dark` in `color-theme-picker.spec.ts`.
- **Definition of Done**:
  - `src/app/theme/*.test.ts` and `e2e/color-theme-picker.spec.ts` pass 100%.

### T4 — Visual Audit Across All Workspace Screens (Playwright Screenshots)

- **Owner**: Visual Verifier
- **Dependencies**: T1, T2, T3
- **Allowed Write Scope**: None (read-only verification + preview artifact)
- **Work**:
  1. Capture `1440×900` screenshots of `solarized-dark` across Chat, Color Themes, Providers, Benchmarks, Coding Agents, Projects, and Artifacts.
  2. Inspect every screenshot against Antigravity's Solarized Dark screenshot and create `solarizeddark-preview.md`.
- **Definition of Done**:
  - Zero contrast regressions and all 7 screens match Solarized Dark.

### T5 — Quality Gates & Git Integration

- **Owner**: Integrator
- **Dependencies**: T4
- **Allowed Write Scope**: Verified files from T1–T3 only
- **Work**:
  1. Run `npm run format:check`, `npm run typecheck`, `npm run check:feature-boundaries`, `npm run build`, unit tests, and E2E tests.
  2. Commit and push to `origin/halfdev`.
- **Definition of Done**:
  - All gates pass with 0 errors.
