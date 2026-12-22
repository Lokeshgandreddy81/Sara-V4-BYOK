# Prompt Genie & Composer Control Plan (`promptgenie.md`)

> Principal Engineering architecture & atomic task breakdown for bringing **Prompt Genie** (with full user control over defaults, edits, and reverts) and upgraded **Auto / Ask edits** ergonomics to Sara's composer.

---

## 1. Product & Engineering Vision

### Two-Stage Evolution

1. **V1 — Prompt Genie Parity + Composer Control Polish (`Auto` & `Ask edits`)**:
   - Upgrade rough user drafts into clear, structured, model-ready prompts right inside the composer.
   - Ship with curated, high-signal **built-in defaults** while giving the user full **access to edit, customize, save their own upgrade instructions/presets, or revert to the original draft** in one click — never silently overwriting or auto-sending behind their back.
   - Refine the composer's existing **Auto** (`auto | swarm | direct | plan`) and **Ask edits / Auto edits** (`ask | auto` sandbox permission gate) controls so they persist cleanly, look sharp across desktop and mobile, and feed context into Prompt Genie.
2. **V2 — Beyond Prompt Genie (Sara-Native Upgrade)**:
   - Make Prompt Genie **workspace-, mode-, and context-aware**: automatically adapt the upgraded prompt based on attached files/quotes, active routing mode (`Plan` vs `Swarm` vs `Direct`), and edit policy (`Ask edits` vs `Auto edits`), show an optional **Original ↔ Upgraded diff**, ask 1–2 optional clarifying chips when a prompt is critically underspecified, and suggest a **Swarm-ready team split** when a complex task warrants `Swarm` mode.

---

## 2. Core Principal Engineering Decisions & Invariants

1. **Zero Silent Overwrites (Non-Destructive UX)**:
   - Clicking **Upgrade prompt** transforms the draft in-place (or opens a crisp inline preview/diff bar directly above the composer) while pushing the user's raw text onto a per-composer **version/undo stack** (`Original` + each upgraded revision).
   - Pressing **Undo / Revert** (or `Cmd/Ctrl+Z`) restores the exact raw user draft before upgrade, cursor position included.
   - Upgraded prompts are **never** auto-submitted; the user always reviews, edits, or hits Send (`Enter`) explicitly.
2. **Smart Defaults + User Ownership (No Lock-In)**:
   - Sara ships sensible defaults out of the box:
     - **Default Mode**: `Balanced` (clarity, goal, constraints, expected output format without bloated fluff).
     - **Built-in Modes**: `Balanced`, `Structured`, `Code / Spec`, `Concise`, `Swarm-ready`.
     - **Fast Model Default**: Defaults to the user's currently selected model or a user-configured fast BYOK model if connected — strictly respecting BYOK rules (zero unauthorized provider fallback, zero hidden proxy calls).
   - **Full User Access & Customization**:
     - Users can add an inline **one-off tweak** (e.g., _"keep under 5 lines"_, _"format as a PR review"_, _"ask me before editing"_), **edit the Prompt Genie system instructions** in Customize/Settings (with a 1-click **Reset to Sara default**), and save/manage their own **Custom Upgrade Presets** (`localStorage` + synced `user_chat_preferences` table).
3. **Composer Integration Without Bloat (`Auto` + `Ask edits` + `Genie`)**:
   - Current composer controls in `frontend/src/features/chat/components/ChatInput.tsx`:
     - Routing mode button (`data-testid="chat-swarm-mode-trigger"`): `Auto`, `Swarm`, `Direct`, `Plan` (`Tab` shortcut).
     - Permission gate toggle (`data-testid="chat-sandbox-policy-pill"`): `Ask edits` vs `Auto edits` (`hidden sm:inline-flex` currently — invisible on mobile).
   - **Upgrades to `Auto` & `Ask edits`**:
     - Persist `sandboxPolicy` (`ask` / `auto`) and default `swarmMode` per conversation/session metadata (`sessionMetaStorage.ts`) so page reloads do not silently reset a user's choice back to `"ask"`.
     - Expose **Ask edits / Auto edits** cleanly inside the mobile `+` composer menu (`max-sm`) as well as desktop, with clear sharp-edge (`rounded-[4px]`) tooltip/menu clarity explaining what changes between `Ask edits` and `Auto edits`.
     - Feed active `swarmMode` and `sandboxPolicy` as lightweight metadata hints into Prompt Genie so e.g. `Swarm` mode structures multi-step deliverables cleanly and `Plan` mode emphasizes read-only analysis criteria.
   - **Prompt Genie placement**:
     - Single compact icon-pill trigger next to Send / Voice (only active/prominent when the draft has ≥ 3 non-whitespace characters) + keyboard shortcut (`Cmd/Ctrl+Shift+U` on desktop) + small attached chevron (`⌄`) for mode/custom instructions. Keeps the composer navbar height unchanged.
4. **Domain Boundaries & Contract-First Architecture**:
   - Shared request/response/preference Zod schemas live in `packages/contracts/src/` and build cleanly before backend/frontend typechecks.
   - Backend endpoint lives under `backend/src/domains/chat/http/chat.routes.ts` & `chat.controller.ts` using existing `chatPreferences` / BYOK provider resolution (`fetchProvider` / key lookup — fail closed with explicit error if no key is configured).
   - Upgrade requests support **AbortController cancellation** if the user edits or cancels mid-flight, and enforce strict latency/token bounds so upgrades feel snappy (~1–2s on fast models).

---

## 3. Atomic Task Breakdown (V1 — Prompt Genie Core + `Auto` / `Ask edits` Polish)

Each task is strictly scoped so one agent can implement and verify it independently before moving to the next.

### `T1` — Shared Contracts & Types for Prompt Genie + Composer Preferences

- **Owner**: Contracts Engineer
- **Allowed Write Scope**:
  - `packages/contracts/src/schemas/promptGenie.ts` (new)
  - `packages/contracts/src/schemas/index.ts`
  - `packages/contracts/src/browser.ts`
  - `packages/contracts/src/schemas/promptGenie.test.ts` (new)
- **Dependencies**: None
- **What to Build**:
  - Define Zod schemas & TypeScript types:
    - `PromptGeniePresetId`: `"balanced" | "structured" | "concise" | "code_spec" | "swarm_ready" | "custom"`
    - `PromptGenieRequestSchema`: `draftPrompt` (min 1, max 20,000 chars), `presetId`, `customInstruction` (optional max 2,000 chars), `userTemplateOverride` (optional max 4,000 chars), `providerId` (optional), `modelId` (optional), `composerContext` (`{ swarmMode, sandboxPolicy, hasAttachments, quoteCount }`).
    - `PromptGenieResponseSchema`: `upgradedPrompt`, `originalPrompt`, `appliedPresetId`, `notes` (optional array of 1–3 ultra-short bullet summaries of what improved, e.g. `"Added output format"`, `"Clarified constraints"`), `providerId`, `modelId`, `usage`.
    - `PromptGeniePreferencesSchema`: `defaultPresetId`, `preferredModelId` (optional), `customSystemTemplate` (nullable), `customPresets` (bounded list).
- **Definition of Done**:
  - `npm --workspace=@charan-interiors/contracts run build && npx tsx --test packages/contracts/src/schemas/promptGenie.test.ts` passes with 0 errors.

### `T2` — Backend Prompt Upgrade Application Service & Default Templates

- **Owner**: Backend Domain Engineer
- **Allowed Write Scope**:
  - `backend/src/domains/chat/application/promptGenie.service.ts` (new)
  - `backend/src/domains/chat/application/promptGenie.test.ts` (new)
- **Dependencies**: `T1`
- **What to Build**:
  - Built-in default system templates for `balanced`, `structured`, `concise`, `code_spec`, and `swarm_ready` exported as inspectable defaults (so the frontend can also display _"View / Customize Sara default"_).
  - Prompt sanitization & strict preservation invariant: never invent fake facts, URLs, API keys, or code symbols absent from the user's draft; preserve user intent and quoted snippets verbatim.
  - Honor `userTemplateOverride` and `customInstruction` when provided by the user, wrapping them cleanly while guarding against empty outputs.
  - Resolve BYOK provider key cleanly using the domain's existing provider lookup; fail closed with actionable 400/401 error if no usable BYOK key exists (zero hidden fallbacks).
- **Definition of Done**:
  - Unit tests cover all 5 built-in presets, custom template override handling, missing BYOK key fail-closed behavior, and strict preservation of original user constraints.

### `T3` — Backend HTTP Route, Validation & Preferences Persistence

- **Owner**: Backend API Engineer
- **Allowed Write Scope**:
  - `backend/src/domains/chat/http/chat.routes.ts`
  - `backend/src/domains/chat/http/chat.controller.ts`
  - `backend/src/domains/chat/application/chatPreferencesContext.ts` (if preferences storage extends user preferences)
  - `backend/src/domains/chat/http/chat.controller.promptGenie.test.ts` (new)
- **Dependencies**: `T1`, `T2`
- **What to Build**:
  - `POST /api/chat/prompt-genie/upgrade`: Authenticated BYOK endpoint validating `PromptGenieRequestSchema`, supporting request abort signals cleanly (`client disconnected` -> abort upstream provider call).
  - `GET /api/chat/prompt-genie/defaults`: Returns Sara's current default preset metadata & editable default template text so the UI never hardcodes stale backend copy.
  - Persist `promptGenie` user preferences alongside `chatPreferences` (`GET/PATCH` existing preferences endpoint) so the user's custom instructions/presets sync across devices.
- **Definition of Done**:
  - Controller integration tests verify auth enforcement, schema 400 validation, abort cleanup, and preference round-trip persistence.

### `T4` — Frontend Draft Revision Stack, Client API & Genie State Hook

- **Owner**: Frontend State Engineer
- **Allowed Write Scope**:
  - `frontend/src/features/chat/state/promptGenieState.ts` (new)
  - `frontend/src/features/chat/state/promptGenieState.test.ts` (new)
  - `frontend/src/features/chat/services/promptGenieApi.ts` (new)
- **Dependencies**: `T1`, `T3`
- **What to Build**:
  - Pure reducer / state manager for non-destructive prompt upgrades:
    - Holds `history: string[]` (`[originalDraft, v1, v2, ...]`), `activeIndex`, `isUpgrading`, `error`, `lastNotes`, `activePresetId`, and `oneOffInstruction`.
    - `canUndo` / `revertToOriginal()` / `stepBack()` / `clearHistoryOnSubmitOrClear()`.
    - Resets cleanly when switching conversations (`activeConversationId` changes) so drafts never bleed across chats.
  - `promptGenieApi.ts` wrapping authenticated fetch with `AbortController` support.
- **Definition of Done**:
  - Unit tests pass covering multi-round upgrades, manual user edits after upgrade, 1-click revert to original, conversation switching isolation, and abort handling.

### `T5` — `Auto` & `Ask edits` Composer Persistence & Mobile Parity

- **Owner**: Frontend Composer Engineer
- **Allowed Write Scope**:
  - `frontend/src/features/chat/state/sessionMetaStorage.ts`
  - `frontend/src/features/chat/state/sessionMetaStorage.test.ts`
  - `frontend/src/features/chat/components/ChatWindow.tsx`
  - `frontend/src/features/chat/components/ChatInput.tsx`
- **Dependencies**: None (can run in parallel with `T1`–`T4`)
- **What to Build**:
  - Persist `sandboxPolicy` (`ask` | `auto`) per conversation (with user global default fallback) in `sessionMetaStorage.ts` so refreshing doesn't lose `"Auto edits"` vs `"Ask edits"`.
  - Improve desktop & mobile ergonomics on the composer (`ChatInput.tsx`):
    - Add concise, sharp-edged dropdown/tooltip explanations on **Ask edits / Auto edits** so users clearly understand what requires approval vs auto-runs.
    - Expose **Ask edits / Auto edits** inside the mobile `+` menu (`sm:hidden`) instead of silently hiding it on small viewports.
    - Keep `Auto Tab` (`swarmMode`) and `Ask edits` aligned on height, typography, and `rounded-[4px]` menu geometry.
- **Definition of Done**:
  - Switching conversations preserves each thread's `sandboxPolicy`; mobile viewport shows edit policy toggle in `+` menu; existing `ChatInput` & `ChatWindow` typechecks pass with 0 errors.

### `T6` — Composer Prompt Genie Trigger, Preview/Revert Bar & Preset Popover UI

- **Owner**: Frontend UI Engineer
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/PromptGenieControl.tsx` (new)
  - `frontend/src/features/chat/components/PromptGenieReviewBanner.tsx` (new)
  - `frontend/src/features/chat/components/ChatInput.tsx`
  - `frontend/src/features/chat/components/PromptGenieControl.test.ts` (new)
- **Dependencies**: `T4`, `T5`
- **What to Build**:
  - **Prompt Genie button** in the composer (`data-testid="chat-prompt-genie-trigger"`):
    - Subtle sharp icon + optional split chevron (`⌄`) right before Send, disabled cleanly when draft is empty, spinning during upgrade with click-to-cancel.
    - Keyboard shortcut `Cmd/Ctrl+Shift+U` (documented in `KeyboardShortcutsModal.tsx` in a small touchup or inline tooltip).
  - **Mode & Quick-Instruction Popover** (`rounded-[4px]`, crisp neutral hover, no OS selects):
    - Pick preset (`Balanced` default, `Structured`, `Code / Spec`, `Concise`, `Swarm-ready`, or user custom presets).
    - Optional inline input: _"Tell Genie how to adjust (e.g. shorter, bullet points)…"_.
    - Link/button: _"Customize Genie defaults…"_ opening the customization modal (`T7`).
  - **Inline Review Banner** directly above the textarea after an upgrade:
    - Shows _"Upgraded (Balanced)"_ + optional 1-line improvement note + **Toggle Original / Diff** + **Re-roll** + **Revert** (`1-click back to original`) + **Dismiss**.
    - The textarea stays 100% live-editable at all times.
- **Definition of Done**:
  - Component tests verify button states, popover preset selection, inline review banner visibility, and 1-click revert restoring exact raw input.

### `T7` — User Customization Modal (Edit Default Template, Custom Presets & Genie Model)

- **Owner**: Frontend Customize UI Engineer
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/PromptGenieSettingsModal.tsx` (new)
  - `frontend/src/features/customize/pages/CustomizePage.tsx` (optional entry card/link)
  - `frontend/src/features/chat/components/PromptGenieSettingsModal.test.ts` (new)
- **Dependencies**: `T3`, `T4`, `T6`
- **What to Build**:
  - Clean centered modal (`max-w-[560px]`, capture-phase `Escape`, borderless close button matching Teams/Spend modals):
    - **Default Preset** selector (`Balanced` by default, user changeable).
    - **Genie Model** selector (`Use active chat model` default, or pick any connected BYOK fast model).
    - **Editable Instructions** textarea pre-filled with Sara's default template + **"Reset to default"** button so users have full visibility and control over how their prompts are upgraded.
    - **Custom Presets** section (Create / Edit / Delete user-defined upgrade styles, e.g. _"PR Review Prompt"_, _"Study Guide"_).
- **Definition of Done**:
  - Users can inspect/edit the default template, reset to Sara's default, save custom presets, and choose a Genie model; modal passes SSR/component tests and lint/typecheck.

### `T8` — End-to-End Verification & Acceptance Matrix (V1)

- **Owner**: QA / E2E Engineer
- **Allowed Write Scope**:
  - `frontend/e2e/prompt-genie-and-composer.spec.ts` (new)
- **Dependencies**: `T6`, `T7`
- **What to Build**:
  - Playwright E2E spec using mocked API responses verifying:
    1. Typing a rough draft -> clicking Prompt Genie -> inline review banner appears -> editing the upgraded text -> reverting restores original text.
    2. Switching presets (`Code / Spec`) & sending a one-off instruction sends the expected payload to `/api/chat/prompt-genie/upgrade`.
    3. Opening the Settings modal -> editing custom instructions -> resetting to default -> persisting preference.
    4. `Auto` / `Swarm` / `Direct` / `Plan` + `Ask edits` / `Auto edits` persist across reload and work on both desktop (`1280×800`) and mobile (`390×844`) viewports.
    5. Canceling an in-flight upgrade aborts cleanly without mutating the user's draft.
- **Definition of Done**:
  - `npx playwright test --config=frontend/playwright.config.ts frontend/e2e/prompt-genie-and-composer.spec.ts --project=chromium` passes 100%, alongside repo `npm run typecheck`, `npm test`, and `npm run build`.

---

## 3B. V1 Closeout & UI Consistency Verification (`V1-C1` → `V1-C2`)

Before starting V2, finish and verify all remaining V1 closeout gaps cleanly:

### `V1-C1` — V1 Component Tests & Sara Sharp-UI Audit

- **Owner**: Frontend Quality Engineer
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/PromptGenieControl.test.ts` (new)
  - `frontend/src/features/chat/components/PromptGenieSettingsModal.test.ts` (new)
  - `frontend/src/features/chat/components/PromptGenieControl.tsx`
  - `frontend/src/features/chat/components/PromptGenieReviewBanner.tsx`
  - `frontend/src/features/chat/components/PromptGenieSettingsModal.tsx`
- **Dependencies**: `T6`, `T7`
- **What to Build & Verify**:
  - Add SSR/component unit tests covering `PromptGenieControl` (disabled empty state, upgrading/cancel state, preset popover, custom instruction input) and `PromptGenieSettingsModal` (template editing, reset to default, custom preset CRUD, BYOK model picker).
  - Audit all Prompt Genie popovers/modals against Sara's shipped UI standards:
    - Zero native `<select>` elements — use [SharpSelectDropdown.tsx](frontend/src/features/chat/components/SharpSelectDropdown.tsx) (`rounded-[4px]`, crisp neutral hover `#fafafa`, `#f2f2f2` selected highlight).
    - Capture-phase `Escape` handling (`stopPropagation()` / `preventDefault()`) inside popovers and portals so `Escape` never leaks to `useInThreadFind` and exits the chat window to `/`.
    - Borderless modal close (`✕`) button matching Teams & Spend modals, and compact pill-aligned `PromptGenieReviewBanner` (never an oversized full-width banner).
- **Definition of Done**:
  - `PromptGenieControl.test.ts` and `PromptGenieSettingsModal.test.ts` pass 100%; zero native `<select>` elements inside Prompt Genie components; `prettier` and `eslint` report 0 errors.

### `V1-C2` — Customize Hub Entry Point & Full V1 Verification Gate

- **Owner**: Integration & QA Engineer
- **Allowed Write Scope**:
  - `frontend/src/features/customize/pages/CustomizePage.tsx` (add Prompt Genie card/action reusing existing modal or shared preferences API cleanly without breaking feature boundaries)
  - `frontend/e2e/prompt-genie-and-composer.spec.ts` (confirm desktop + mobile + keyboard + persistence coverage)
- **Dependencies**: `V1-C1`, `T8`
- **What to Build & Verify**:
  - Ensure users can also discover and configure Prompt Genie defaults directly from **Customize**, synced via the same `user_chat_preferences` endpoint.
  - Run every repo gate (`typecheck`, `test`, `build`, `lint`, `check:feature-boundaries`, `check:backend-domain-boundaries`, `audit:secrets`, and Playwright Chromium E2E `prompt-genie-and-composer.spec.ts`).
- **Definition of Done**:
  - All gates report 0 errors and `prompt-genie-and-composer.spec.ts` passes 100% before V1 commits are ready for review.

---

## 4. Phase 2 Complete Blueprint (V2 — Upgrading Beyond Standard Prompt Genie)

V2 transforms Prompt Genie from a generic prompt rewriter into a **workspace-, mode-, diff-, and swarm-aware co-pilot** while strictly preserving user ownership, reversible edits, and BYOK zero-hidden-billing guarantees.

### `T9` — Workspace Context, Attachment & Quote Awareness (Contracts + Backend + Frontend)

- **Owner**: Full-Stack Context Engineer
- **Allowed Write Scope**:
  - `packages/contracts/src/schemas/promptGenie.ts`
  - `packages/contracts/src/schemas/promptGenie.test.ts`
  - `backend/src/domains/chat/application/promptGenie.service.ts`
  - `backend/src/domains/chat/application/promptGenie.test.ts`
  - `frontend/src/features/chat/components/ChatInput.tsx`
  - `frontend/src/features/chat/services/promptGenieApi.ts`
- **Dependencies**: `V1-C2`
- **What to Build**:
  - Extend `composerContext` in `PromptGenieRequestSchema` with bounded structured metadata (no raw binary file dumps or secrets):
    - `attachments`: up to 10 `{ name, mimeType, size }` items.
    - `quotes`: up to 5 `{ textPreview (<= 240 chars), sourceLabel }` items.
    - `workspaceContext`: optional `{ projectName?, chapterTitle?, activeTeamName?, activeTeamRoles?: string[] }`.
  - Update `promptGenie.service.ts` so upgrades reference exact attached filenames/quotes and project/chapter context naturally (e.g., _"Using the attached `schema.sql` and quoted API section..."_) instead of generic placeholders like `[insert file here]`.
  - Add a subtle indicator badge in the Genie popover showing when workspace/attachment context is included (plus a 1-click toggle _"Include attached context"_ defaulting ON so users keep control).
- **Definition of Done**:
  - Contracts, backend service tests, and frontend API tests verify attachment/quote/workspace context serialization, length clamping, and zero secret/file-path leaks.

### `T10` — Word-Level Original ↔ Upgraded Diff Viewer & Section Lock

- **Owner**: Frontend Diff & UX Engineer
- **Allowed Write Scope**:
  - `frontend/src/features/chat/state/promptGenieDiff.ts` (new)
  - `frontend/src/features/chat/state/promptGenieDiff.test.ts` (new)
  - `frontend/src/features/chat/components/PromptGenieReviewBanner.tsx`
- **Dependencies**: `T6`, `V1-C1`
- **What to Build**:
  - Zero-dependency deterministic word/token diff utility (`computePromptDiff(original, upgraded)`) producing compact `{ type: "equal" | "added" | "removed", text }[]` segments.
  - Collapsible **`View diff`** pill toggle inside `PromptGenieReviewBanner` rendering an inline scannable Original ↔ Upgraded comparison (muted red strikethrough for removals, crisp emerald highlight for additions, `max-h-40 overflow-y-auto`, keyboard-accessible).
  - Compact **`Original`** peek toggle so users can compare their raw wording side-by-side without losing edits already made in the composer.
- **Definition of Done**:
  - Pure diff unit tests verify empty strings, punctuation, multiline structured prompts, and identical inputs; component tests & E2E verify diff open/close/revert without cursor or focus loss.

### `T11` — Smart Ambiguity Check (Optional Micro-Clarification Chips)

- **Owner**: Full-Stack Prompt Intelligence Engineer
- **Allowed Write Scope**:
  - `packages/contracts/src/schemas/promptGenie.ts`
  - `backend/src/domains/chat/application/promptGenie.service.ts`
  - `backend/src/domains/chat/application/promptGenie.test.ts`
  - `frontend/src/features/chat/state/promptGenieState.ts`
  - `frontend/src/features/chat/components/PromptGenieReviewBanner.tsx`
- **Dependencies**: `T9`, `T10`
- **What to Build**:
  - Extend `PromptGenieResponseSchema` with optional `clarifications?: Array<{ id: string; label: string; suggestion: string }>` (max 3 chips, omitted when the draft is already specific).
  - Instruct `promptGenie.service.ts` to emit micro-clarification chips ONLY when critical intent is missing (e.g., _"build me a dashboard"_ -> `[Target stack?]`, `[Auth needed?]`, `[Data source?]`).
  - Render clickable chips inside `PromptGenieReviewBanner`: clicking a chip opens an inline quick-fill or triggers a focused one-step refinement appending that requirement cleanly; dismissing or ignoring chips never blocks sending.
- **Definition of Done**:
  - Backend schema tests reject >3 chips or oversized chip strings; frontend state & banner tests verify clicking/ignoring clarification chips updates or preserves the draft cleanly.

### `T12` — Swarm & Team Preset Auto-Structuring (`Auto` + `Swarm` Synergy)

- **Owner**: Multi-Agent Orchestration & UI Engineer
- **Allowed Write Scope**:
  - `packages/contracts/src/schemas/promptGenie.ts`
  - `backend/src/domains/chat/application/promptGenie.service.ts`
  - `backend/src/domains/chat/application/promptGenie.test.ts`
  - `frontend/src/features/chat/components/PromptGenieControl.tsx`
  - `frontend/src/features/chat/components/ChatInput.tsx`
- **Dependencies**: `T9`
- **What to Build**:
  - When `swarmMode === "swarm"` OR an `activeTeamPreset` is selected on the composer:
    - Automatically adapt the `swarm_ready` preset to structure **Objective**, **Role Allocation / Handoffs** (matching the selected team's actual member roles when a team preset is active), and **Verification Criteria**.
    - Highlight a sharp `Swarm-structured` chip in the Prompt Genie popover and review banner so users see why the prompt was organized for parallel specialists.
- **Definition of Done**:
  - Unit tests confirm team member roles flow from `composerContext` -> `promptGenie.service.ts` cleanly without hardcoding unrelated roles; `Plan` mode (`swarmMode === "plan"`) and `Ask edits` (`sandboxPolicy === "ask"`) remain strictly read-only / approval-aware.

### `T13` — Transparent Prompt Quality Signals & Token/Latency Guardrails

- **Owner**: Backend & Frontend Telemetry Engineer
- **Allowed Write Scope**:
  - `packages/contracts/src/schemas/promptGenie.ts`
  - `backend/src/domains/chat/application/promptGenie.service.ts`
  - `frontend/src/features/chat/components/PromptGenieReviewBanner.tsx`
- **Dependencies**: `T9`
- **What to Build**:
  - Add compact client-visible upgrade metadata in `PromptGenieResponseSchema`: `improvementTags` (e.g., `Clarity`, `Constraints`, `Output format`, `Role`, capped at 3 concise tags) and `usage` (`inputTokens`, `outputTokens`, `latencyMs`) rendered subtly in `tabular-nums` inside the review banner tooltip/header.
  - Enforce hard backend bounds on Prompt Genie upgrade latency (`AbortController` timeout + max output tokens budget) so upgrades never stall the composer or burn runaway BYOK spend.
- **Definition of Done**:
  - Unit tests verify timeout abort cleanup, bounded output tokens, zero invented USD pricing on unpriced BYOK models, and accurate `tabular-nums` display.

### `T14` — V2 End-to-End Verification & Full Regression Acceptance

- **Owner**: QA / E2E Engineer
- **Allowed Write Scope**:
  - `frontend/e2e/prompt-genie-v2.spec.ts` (new)
  - `frontend/e2e/prompt-genie-and-composer.spec.ts`
- **Dependencies**: `T9`–`T13`
- **What to Build**:
  - Playwright E2E spec covering all V2 upgrades with safe mock responses:
    1. Attachment & quote context toggle + payload verification when upgrading with attached files.
    2. `View diff` Original ↔ Upgraded word-diff toggle + manual edit + 1-click Revert.
    3. Clicking a smart clarification chip (`Target stack?`) -> refines draft cleanly without auto-sending.
    4. Active Team Preset + `Swarm` mode (`Auto Tab`) shaping `swarm_ready` structured prompt output.
    5. Desktop (`1280×800`) + Phone (`390×844`) responsive check + capture-phase `Escape` isolation.
- **Definition of Done**:
  - `npx playwright test --config=frontend/playwright.config.ts frontend/e2e/prompt-genie-and-composer.spec.ts frontend/e2e/prompt-genie-v2.spec.ts --project=chromium` passes 100%, alongside all root quality gates.

---

## 4B. Phase 3 Complete Blueprint (V3 — Closed-Loop Prompt Engineering System)

V3 turns Prompt Genie from a one-shot prompt rewriter into a **closed-loop prompt engineering system** built directly on Sara's BYOK and side-by-side workspace primitives (`BranchedChatSidePane`, `SharpSelectDropdown`, local-first storage), executed one atomic task at a time:

### `T15` — Pre-Flight Local Prompt Linter & Readiness Signals (Zero-Cost Client Heuristic)

- **Owner**: Frontend Prompt Analysis Engineer
- **Allowed Write Scope**:
  - `frontend/src/features/chat/state/promptGenieLint.ts` (new)
  - `frontend/src/features/chat/state/promptGenieLint.test.ts` (new)
  - `frontend/src/features/chat/components/PromptGenieControl.tsx`
  - `frontend/src/features/chat/components/ChatInput.tsx`
- **Dependencies**: `T14`
- **What to Build**:
  - Pure, deterministic client-side heuristic analyzer (`analyzeDraftPrompt(draft, context)` — zero LLM calls, runs on debounced idle or before upgrade):
    - Detects underspecified requests (`< 4` words without concrete object/output), conflicting directives (e.g., _"brief one-liner"_ + _"comprehensive deep dive"_), unmentioned attachments when `attachments.length > 0`, and missing acceptance criteria on code/build prompts.
    - Returns bounded local quick-fix chips (e.g., `"Specify output format"`, `"Reference attached file"`).
  - Surface a subtle, non-blocking readiness indicator inside `PromptGenieControl` / popover (never auto-rewrites or blocks Send; dismissible per draft).
- **Definition of Done**:
  - Unit tests cover all heuristic detectors, conflict detection, empty/short strings, and debounce/dismiss semantics with zero network dependencies.

### `T16` — Section Lock (`[[lock]]` / Selection Preserve) Byte-for-Byte Protection

- **Owner**: Full-Stack Schema & Rewrite Safety Engineer
- **Allowed Write Scope**:
  - `packages/contracts/src/schemas/promptGenie.ts`
  - `packages/contracts/src/schemas/promptGenie.test.ts`
  - `backend/src/domains/chat/application/promptGenie.service.ts`
  - `backend/src/domains/chat/application/promptGenie.test.ts`
  - `frontend/src/features/chat/state/promptGenieLock.ts` (new)
  - `frontend/src/features/chat/state/promptGenieLock.test.ts` (new)
  - `frontend/src/features/chat/components/PromptGenieControl.tsx`
  - `frontend/src/features/chat/components/ChatInput.tsx`
- **Dependencies**: `T15`
- **What to Build**:
  - Extract locked segments (`[[lock]]...[[/lock]]` fences or user-highlighted selection locked via **"Lock selection"** in `PromptGenieControl`) into bounded `lockedSegments` on `PromptGenieRequestSchema` (max 8 segments, verified byte-for-byte).
  - In `promptGenie.service.ts`, substitute locked segments with opaque deterministic placeholders (`__SARA_LOCK_0__`) before the model rewrite, restore them cleanly afterwards, and **fail closed / repair deterministically** if a model alters or drops a placeholder so locked code/URLs/brand terms never mutate.
- **Definition of Done**:
  - Backend + contracts + frontend unit tests prove locked blocks survive multiple upgrades byte-for-byte without delimiter leaks even when surrounding prose changes completely.

### `T17` — Original vs Upgraded Side-by-Side Bake-Off (`BranchedChatSidePane`)

- **Owner**: Frontend Workspace Orchestration Engineer
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/PromptGenieReviewBanner.tsx`
  - `frontend/src/features/chat/components/ChatInput.tsx`
  - `frontend/src/features/chat/components/ChatWindow.tsx`
  - `frontend/src/features/chat/components/PromptGenieReviewBanner.test.ts`
- **Dependencies**: `T10`, `T14`
- **What to Build**:
  - Add a compact **"Bake-off"** (`Compare outputs`) pill inside `PromptGenieReviewBanner` whenever both `originalPrompt` and upgraded text differ:
    - Clicking **Bake-off** creates a temporary/forked sibling run in the active conversation (`sideBranchesByParent[parentId]`), dispatches `originalPrompt` in one pane and the Genie-upgraded prompt in `BranchedChatSidePane` simultaneously (same model & effort, explicit user click — never auto-triggered).
    - Keeps existing `⤢ Open in main view` and pane close buttons so the user can visually compare both live answers side-by-side and continue in whichever branch wins.
- **Definition of Done**:
  - Both prompts execute independently without overwriting each other's run keys or abort controllers; works cleanly with `Active` team presets and URL `?conversation=` sync.

### `T18` — Adaptive Personal Taste Memory & Editable Learned Rules

- **Owner**: Frontend Preferences & Personalization Engineer
- **Allowed Write Scope**:
  - `frontend/src/features/chat/state/promptGenieTasteStorage.ts` (new)
  - `frontend/src/features/chat/state/promptGenieTasteStorage.test.ts` (new)
  - `frontend/src/features/chat/state/promptGenieState.ts`
  - `frontend/src/features/chat/components/PromptGenieSettingsModal.tsx`
  - `frontend/src/features/chat/components/PromptGenieSettingsModal.test.ts`
- **Dependencies**: `T7`, `T14`
- **What to Build**:
  - Account-scoped local taste store (`sara.promptGenie.taste.v1:<userId>`) recording reversible user signals (reverts, post-upgrade length edits, preferred presets) with a clear toggle (`Learn from my edits`, ON by default with 1-click pause/clear).
  - Surfaces concrete candidate suggestions inside `PromptGenieSettingsModal` (e.g., _"You reverted verbose upgrades 3 times — add rule: Keep upgrades crisp without filler preamble?"_) that the user explicitly clicks **Approve**, **Edit**, or **Dismiss** before anything touches `customSystemTemplate` or preferences.
- **Definition of Done**:
  - Unit & component tests verify strict per-user isolation, threshold counting (never suggests from 1 sample), explicit approval gating, and 1-click wipe.

### `T19` — Post-Miss Auto-Refine Loop (`Refine prompt from miss`)

- **Owner**: Full-Stack Turn Recovery Engineer
- **Allowed Write Scope**:
  - `packages/contracts/src/schemas/promptGenie.ts`
  - `backend/src/domains/chat/application/promptGenie.service.ts`
  - `backend/src/domains/chat/application/promptGenie.test.ts`
  - `frontend/src/features/chat/components/ChatMessages.tsx`
  - `frontend/src/features/chat/components/ChatMessages.test.ts`
  - `frontend/src/features/chat/components/ChatWindow.tsx`
  - `frontend/src/features/chat/components/PromptGenieReviewBanner.tsx`
- **Dependencies**: `T14`
- **What to Build**:
  - Add optional `missFeedback?: { reason: "too_verbose" | "missed_constraint" | "wrong_format" | "ignored_attachment" | "too_shallow"; note?: string }` to `PromptGenieRequestSchema` and teach `promptGenie.service.ts` to produce targeted corrective rewrites when present.
  - On completed assistant responses in `ChatMessages.tsx`, add a compact **"Refine prompt"** action (with sharp `rounded-[4px]` popover to pick miss reason: `Too verbose`, `Missed constraint`, `Wrong format`, `Ignored attachment`, `Too shallow`) that restores the originating prompt into the composer, triggers the targeted upgrade, and lets the user review/send cleanly.
- **Definition of Done**:
  - Backend + frontend unit tests verify targeted miss feedback flows end-to-end without deleting prior conversation history unexpectedly or auto-sending without review.

### `T20` — V3 End-to-End Verification & Full Regression Acceptance

- **Owner**: QA / E2E Engineer
- **Allowed Write Scope**:
  - `frontend/e2e/prompt-genie-v3.spec.ts` (new)
  - `frontend/playwright.config.ts`
- **Dependencies**: `T15`–`T19`
- **What to Build**:
  - Playwright E2E spec registered in `frontend/playwright.config.ts` verifying with safe mocks:
    1. Pre-flight local linter flags vague/contradictory draft with 1-click fix before network call.
    2. `[[lock]]...[[/lock]]` section remains byte-for-byte identical across upgrade + diff view.
    3. Side-by-side **Bake-off** launches both Original and Upgraded prompts cleanly in `BranchedChatSidePane`.
    4. `PromptGenieSettingsModal` surfaces learned taste suggestion and lets user approve or clear it cleanly.
    5. Post-miss **"Refine prompt"** (`Missed constraint`) upgrades the originating turn into composer review banner without auto-sending, across desktop (`1280×800`) and phone (`390×844`) viewports.
- **Definition of Done**:
  - `npx playwright test --config=frontend/playwright.config.ts frontend/e2e/prompt-genie-and-composer.spec.ts frontend/e2e/prompt-genie-v2.spec.ts frontend/e2e/prompt-genie-v3.spec.ts --project=chromium` passes 100%, alongside all root quality gates.

---

## 5. Quality Gates Before Any Merge to `main`

Run from the repository root (`/Users/lokeshgandreddy/Desktop/Sara-V4-BYOK`):

1. `npm run typecheck` (0 errors; builds `@charan-interiors/contracts` first)
2. `npm test` (100% pass across contracts, backend, and frontend unit suites)
3. `npm run build` (clean production build)
4. `npm run lint` (0 errors) & `npx prettier --check <changed files>`
5. `npm run check:feature-boundaries` (valid) & `npm run check:backend-domain-boundaries` (must stay at 34 edges)
6. `npm run audit:secrets` (0 leaks)
7. `npx playwright test --config=frontend/playwright.config.ts frontend/e2e/prompt-genie-and-composer.spec.ts frontend/e2e/prompt-genie-v2.spec.ts frontend/e2e/prompt-genie-v3.spec.ts --project=chromium`

---

## 6. Neon Agent Execution Profile (Mandatory Traits, Skills & Hard Rules)

Any agent executing `promptgenie.md` MUST embody these traits and apply these skills strictly:

### Engineering Traits

- **Principal Systems Engineer**: Contract-first design (`packages/contracts`), zero duplicated helpers, small single-responsibility functions with shallow nesting and early returns, explicit error handling.
- **Zero Assumptions / Strict BYOK**: Never invent model prices, never hardcode hidden proxy credentials or silent provider fallbacks; resolve only the user's connected BYOK key via existing `chat` provider lookup and fail closed with actionable errors.
- **Product-Craft UI Discipline**: Sharp menus (`rounded-[4px]` container, `rounded-[3px]` items, neutral hover `#fafafa`, selected `#f2f2f2` + checkmark), **zero native `<select>` controls** (always reuse `SharpSelectDropdown`), borderless modal close (`✕`), capture-phase `Escape` isolation (`preventDefault` + `stopPropagation`) so closing modals/popovers never exits `ChatWindow` to `/`, crisp `tabular-nums`, and mobile touch parity.
- **Adversarial QA Discipline**: Never trust happy-path mocks alone — test failure modes (abort mid-flight, missing BYOK key, empty output, reload persistence, mobile `390×844`, rapid conversation switching).

### Skills to Apply

1. **`write-tests`**: Pin real behavior (revert stacks, word diffs, contract clamping, BYOK fail-closed, abort cancellation), not CSS class snapshots.
2. **`refactor-clean`**: Extract shared UI (`SharpSelectDropdown`) and state helpers (`promptGenieDiff`, `promptGenieState`) rather than duplicating logic inside `ChatInput.tsx` or `ChatWindow.tsx`.
3. **`code-review`**: Audit naming, unused props/imports, zero new ESLint warnings, zero stale references, and clean TS types before declaring any task done.
4. **`verification`**: Run `prettier`, `eslint`, `typecheck`, unit tests, build, and live Playwright browser E2E end-to-end after final edits.
5. **`react-best-practices` & Security**: Keep `ChatInput` fast with `React.memo` / minimal re-renders, use `AbortController` cleanup on unmount/edit, sanitize untrusted markdown/template inputs, and keep backend cross-domain edges at 34.

### Protected Files (DO NOT TOUCH)

- Never edit, stage, or revert `AGENTS.md` or `frontend/src/features/benchmarks/*`.
- Never push to `origin/main` unless the user explicitly asks to push.
