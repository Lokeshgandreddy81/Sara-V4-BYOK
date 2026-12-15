# Tokyo Night Theme — Task Decomposition (`decompe.md`)

> Goal: Add **Tokyo Night** (`tokyo-night`, dark scheme) to Sara's theme catalog so it matches Antigravity's Tokyo Night appearance 1:1 across Chat, Color Themes studio, Providers, Benchmarks, Projects, Artifacts, and Code blocks.

---

## Reference Palette (Antigravity Tokyo Night)

| Role                   | Token                                        | Value                       |
| ---------------------- | -------------------------------------------- | --------------------------- |
| Shell / Sidebar / Rail | `--theme-bg-canvas`                          | `#16161e`                   |
| Main Surface / Editor  | `--surface-base`                             | `#1a1b26`                   |
| Raised Surface / Cards | `--surface-raised`                           | `#1f2335`                   |
| Inset / Inputs / Pills | `--surface-inset`                            | `#292e42`                   |
| Hairline Border        | `--border-weak`                              | `rgba(169, 177, 214, 0.14)` |
| Primary Text           | `--text-strong`                              | `#c0caf5`                   |
| Secondary Text         | `--text-weak`                                | `#a9b1d6`                   |
| Muted / Comment Text   | `--text-muted`                               | `#565f89`                   |
| Brand Accent           | `--accent-brand`                             | `#7aa2f7`                   |
| Brand Accent Hover     | `--accent-brand-hover`                       | `#89b4fa`                   |
| Focus Ring             | `--theme-focus-ring`                         | `#7aa2f7`                   |
| Code Block BG / Border | `--theme-code-bg` / `--theme-code-border`    | `#16161e` / `#292e42`       |
| Picker Selected Row    | `--theme-picker-row-selected-bg` / `-border` | `#283457` / `#3d59a1`       |

---

## Atomic Subtasks

### T1 — Register `tokyo-night` in Theme Catalog & Pre-Paint Bootstrap

- **Owner**: Theme Core
- **Dependencies**: None
- **Allowed Write Scope**:
  - `frontend/src/app/theme/colorTheme.ts`
  - `frontend/index.html`
- **Work**:
  1. Extend `ColorThemeId` union with `"tokyo-night"`.
  2. Add `tokyo-night` (`name: "Tokyo Night"`, `description: "Tokyo Night"`, `scheme: "dark"`) to `COLOR_THEMES` with the exact reference tokens above.
  3. Add `"tokyo-night": "#16161e"` to `darkIds` in `frontend/index.html` pre-paint bootstrap so reloads have zero white flash.
- **Definition of Done**:
  - `COLOR_THEMES` exposes 6 themes including `tokyo-night`.
  - `index.html` `darkIds` matches `tokyo-night`'s `--theme-bg-canvas` (`#16161e`).

### T2 — Add Live Preview Swatch & Tokyo Night Syntax Tokens in CSS

- **Owner**: Theme Styling
- **Dependencies**: T1
- **Allowed Write Scope**:
  - `frontend/src/index.css`
- **Work**:
  1. Add `[data-preview-theme="tokyo-night"]` swatch variables (`--swatch-canvas: #16161e`, `--swatch-base: #1a1b26`, `--swatch-raised: #1f2335`, `--swatch-accent: #7aa2f7`, `--swatch-border: rgba(169, 177, 214, 0.14)`, `--swatch-text: #c0caf5`, `--swatch-muted: #565f89`).
  2. Add `[data-color-theme="tokyo-night"]` PrismJS / code-block syntax token overrides (`#bb9af7` keywords, `#9ece6a` strings, `#7dcfff` types, `#ff9e64` numbers, `#7aa2f7` functions, `#565f89` comments, `#f7768e` tags/operators) and custom selection highlight (`#283457` bg, `#c0caf5` text).
  3. Verify `.sara-home-wordmark-img` and `.sara-home-wordmark-backing` inherit dark-scheme rules cleanly against `#1a1b26`.
- **Definition of Done**:
  - Selecting `Tokyo Night` updates the live mini-IDE preview card with exact `#16161e` / `#1a1b26` / `#7aa2f7` tones.
  - Code blocks and text selection match Tokyo Night contrast.

### T3 — Update Unit & E2E Theme Tests

- **Owner**: Theme QA
- **Dependencies**: T1, T2
- **Allowed Write Scope**:
  - `frontend/src/app/theme/colorTheme.test.ts`
  - `frontend/src/app/theme/ColorThemePicker.test.ts`
  - `frontend/e2e/color-theme-picker.spec.ts`
- **Work**:
  1. Update `COLOR_THEMES.length` (`6`) and ordered ID list in `colorTheme.test.ts`, plus assert distinct canvases and `tokyo-night` switch/reload persistence.
  2. Assert `color-theme-row-tokyo-night` renders in `ColorThemePicker.test.ts`.
  3. Add `tokyo-night` selection, `#283457` computed token check, and reload persistence check to `color-theme-picker.spec.ts`.
- **Definition of Done**:
  - `node --import tsx --test --test-concurrency=2 'src/app/theme/*.test.ts'` passes 100%.
  - `npx playwright test e2e/color-theme-picker.spec.ts --project=chromium` passes 100%.

### T4 — Visual Audit Across All Workspace Screens (Playwright Screenshots)

- **Owner**: Visual Verifier
- **Dependencies**: T1, T2, T3
- **Allowed Write Scope**: None (read-only verification + artifact screenshots)
- **Work**:
  1. Capture `1440×900` screenshots of `tokyo-night` across:
     - Chat (empty hero + composer + active conversation dock)
     - Customize → Themes (studio + live preview + Appearance controls)
     - Customize → Providers
     - Benchmarks & Coding Agents
     - Projects & Artifacts
  2. Inspect every screenshot for contrast, border visibility, logo inversion, and alignment against Antigravity's Tokyo Night screenshot.
- **Definition of Done**:
  - Zero contrast regressions, zero white flashes/strips, and all 7 screens match Antigravity's `#16161e` / `#1a1b26` / `#7aa2f7` aesthetic.

### T5 — Quality Gates & Git Integration

- **Owner**: Integrator
- **Dependencies**: T4
- **Allowed Write Scope**: Verified files from T1–T3 only
- **Work**:
  1. Run from repo root:
     - `npm run format:check`
     - `npm run typecheck`
     - `npm run check:feature-boundaries`
     - `npm run lint`
     - `npm run build`
  2. Commit on `halfdev`, push `origin/halfdev`, and merge/push to `origin/main` upon user approval.
- **Definition of Done**:
  - All quality gates pass with 0 errors.
