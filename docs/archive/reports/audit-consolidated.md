# Consolidated Audit Report — Frontend & Backend

Generated from five parallel read-only audit passes (architecture, state/data, security/a11y/perf; backend API/domains, data/auth/infra). No source files were modified.

## 1. Frontend Architecture

### Critical / High

- Giant data/component modules: `features/benchmarks/components/data/benchmarkModels.ts` (17k lines), `features/chapters/components/ResultsView.tsx` (2.9k), `features/chat/components/ChatWindow.tsx` (2.6k), `features/scheduled/components/ScheduledTasksView.tsx` (2.5k), `features/artifacts/pages/ArtifactsPage.tsx` (2.3k). Hard to review/test; split by concern.
- Monolithic global state: `features/chapters/state/AppContext.tsx` (997 lines) with module-global refs + `window.__SHOBOX_APP_CONTEXT_VALUE__` second source of truth.
- Feature boundary violations:
  - `chapters` exports global `AppProvider`/`useAppContext` and hosts marketing pages; nested `features/chapters/components/features/` imports `Reveal` via relative paths.
  - `benchmarks/publicApi.ts` exports logos consumed by chat/scheduled/customize.
  - `App.tsx` reaches into feature internals for loading skeletons; `roadmapPreview.tsx` imports page directly.
- Duplicated account-scoped localStorage+sync logic across artifactStore, projectStore, keyStore, pluginStore — extract a shared storage hook.

### Medium

- Cross-cutting hooks (useChatAuth, useFeatureIntroModal, usePrefersReducedMotion) live in `app/` but are consumed widely; consider a shared kernel.
- Porous feature boundaries: most features import `app/auth`, `app/api`, `app/files`, `app/integrations` directly.

## 2. Frontend State & Data

### Critical / High

- `ChatWindow.tsx`: N+1 conversation loading (list then per-id fetch), swallowed detail errors, no retry/error UI.
- `AppContext.tsx`: `.catch(() => ({}))` swallows JSON parse errors; batch workers `Promise.all` without outer catch in handleAddFiles/handleIngestWorkspaceFiles.
- `WorkspaceSyncModal.tsx:216`: fire-and-forget `void logout()` can reject unhandled.
- `useAppContext.ts`: falls back to global/default context instead of throwing, masking missing provider.
- `keyStore.ts`: process-global mutable caches (`cachedAccountProvidersByUser`, `pendingCredentialsFetches`) not invalidated on all deletion paths; stale after account switch.
- `ChatAuthContext.tsx`: `signOut` awaits logout without try/catch; errors propagate with no local state.

### Medium

- Inconsistent fetch wrappers (authenticatedChatFetch, safeFetch, scheduledFetch, fetchAccountCredentialRequest, raw fetch) with differing token/error handling.
- Loaders in `skillsApi.ts` and `feedbackApi.ts` swallow failures and return `[]`, hiding errors.
- PDF caches (`pdfDocumentCache.ts`, `documentCache.ts`) manual eviction; stale object URLs possible.
- Heavy `as` casts instead of runtime validation in chatApi, storageUploads, artifactStore, skillsApi, AppContext.
- `scheduledTasksApi.ts`: polling up to 120 times with fixed delays; no cancellation surface.

### Low

- `ProofPanel.tsx:299`: `fetch(photo.objectUrl)` without `res.ok` check.
- `AuthCallbackPage.tsx`: no timeout if auth never resolves.

## 3. Frontend Security / Accessibility / Performance

### Security

- No critical unguarded XSS: KaTeX (`trust:false`, strict ignore, safeHref), Mermaid (DOMPurify + strict securityLevel), artifact HTML (sandboxed iframe + CSP), pdf.js TextLayer cleared only.
- No eval/new Function/document.write.
- BYOK keys in memory + server-side; legacy keys purged on load; Google tokens in-memory only.
- Auth hardening: safeInternalPath blocks open redirects; mock auth gated to dev+flag.

### Accessibility

- Modal focus management present (ImageLightboxModal, Mermaid dialog).
- Reduced motion respected (AuthPage carousel).
- Minor: `ScheduledTasksView.tsx` lines ~1024-1031 `role="button"` div Space activation lacks `preventDefault()` (can scroll page).
- Verify consistent focus-visible styling across role="button" elements.

### Performance

- `AssistantResponse.tsx`: markdown parsed each render; `MarkdownBlocks` not memoized (costly during streaming).
- `vite.config.ts`: chunkSizeWarningLimit 1600; mermaid/katex not code-split (lazy-load recommended).
- `ArtifactContentView.tsx`: `new Blob([content]).size` computed inline each render.
- `ChatWindow.tsx` ~2.3k lines; split sub-views for render isolation.
- `PdfCanvasPages.tsx`: canvas buffers large at high DPR (acceptable with IO/RO).

## 4. Backend API & Domains

### Critical / High

- `app.ts`: `/api/conversations`, `/api/artifacts`, `/api/credentials`, `/api/projects` get extra `requireSupabaseUser`, but other routers rely only on global `/api` auth; handlers use `req.principal!` risking null deref if auth absent (non-prod optional auth).
- `scheduledTask.controller.ts`: `getUserId()` falls back to `DEFAULT_USER_ID="default"` — shared identity path.
- `feedback.controller.ts`: unvalidated `addFeedbackComment` body (no max length/schema); admin elevation via env/headers; status update/delete not consistently rate-limited.
- `skill.controller.ts`: `zipBase64`/`skillMd` JSON paths lack max-size validation (memory/DoS); query params cast without schema validation.
- `conversation.controller.ts`: reads both `projectId`/`project_id`; project ownership not checked before skill inheritance.
- `scheduledTaskService.ts`: credential persistence before task persistence (non-atomic); `update()` treats validated patch as full input and recomputes nextRunAt.
- `scheduledTaskWorker.ts`: lease recovery only at startup; stuck runs persist until restart.
- `scheduledTaskRepository.ts`: `createManualRun` always inserts (duplicate runs on repeated "Run now").
- `artifactRepository.ts`: `list()` returns all shared artifacts to any authenticated user (verify intended).
- `feedbackRepository.ts`: `updateStatus` doesn't verify existence; `toggleLike` no per-user dedup.

### Medium

- `conversation.controller.ts`: `getConversationMessageAttachment` trusts stored mimeType (mitigated by magic-byte checks).
- `chat.controller.ts`: `resolveStoredChatImages`/`resolveStoredChapterImages` ownership enforced; chapter image cleanup registered unconditionally may delete uploads on parse failure.
- `credential.controller.ts` couples to chat provider internals (`fetchProvider`/`normalizeBaseUrl`).
- `skill.controller.ts` mixes filesystem/path/sandbox logic into HTTP controller.
- Controllers instantiate repositories/services at module load (reduces testability).
- Mixed ad-hoc status mapping and direct console.* in analytics/chat controllers.

### Low

- `errorHandler.ts`: AppError branch doesn't log message (reduces debuggability); non-AppError collapsed to 500.

## 5. Backend Data / Auth / Infra

### Auth

- `identity.ts`: in non-prod, `role` can be promoted via `DEV_ROLE` even when `ALLOW_DEV_HEADER_AUTH` false (dev/staging risk).
- `supabaseAuth.ts`: in-memory token cache per instance; no global invalidation; LRU by insertion order.
- `config/index.ts`: `readDevEnvJson()` includes `/tmp/.dev.env.json` candidate (temp-file influence).

### Data layer / SQL

- `postgres.ts`: hand-rolled `?`→`$n` converter; relies on quote/comment state machine. No SQL injection (column allowlists; parameterized values).
- `conversationRepository.ts`: `getReferencedUploadPaths()` scans all chat_messages globally (no user filter) — perf + cross-tenant metadata exposure.
- `sqliteDatabaseClient.ts`: savepoint names string-interpolated from internal counters (safe).

### Storage

- `supabaseStorage.ts`: admin client process-global singleton, no reset/rotation; `deleteUserUploads` grouping by path segment fragile but safe after ownership filter.

### Observability

- `logger.ts`: default `LOG_FILE=/tmp/shoebox.log`; shared temp; `handleGetLogs` reads entire file synchronously (memory/DoS).
- Redaction broad; no secret leakage evidence.

### Config / startup

- `startupCheck.ts`: CRON_SECRET unset only warns (cron endpoints then reject all).
- BYOK and DB URL enforced in production.

### Cron

- `cron.routes.ts`: no distributed locking/idempotency across instances; concurrent invocations can duplicate runs.

### Health

- `health.controller.ts`: `/readyz` shells `python3 --version` (safe, fixed args); unauthenticated by design.

### Rate limiting

- `rateLimiter.ts`: in-memory per instance; ineffective across multi-instance/serverless.
- `feedback.routes.ts`: status update/delete lack mutation rate limiter.
- `scheduledTask.routes.ts`: no rate limiting on CRUD/run/import.

### Security (general)

- `requestId.ts`: trusts client-provided `x-request-id` without validation (log/header injection).
- `app.ts`: dev optional auth; protected paths return 401.
- `audit-secrets.mjs`: clean (0 findings). `secretsAudit.test.ts` passes.
- Tests/typecheck: 362 passed, 1 skipped.

## Cross-cutting recommendations (priority order)

1. Fix null-deref auth assumptions (`req.principal!`) and remove default-user fallback in scheduled tasks.
2. Add schema validation + size limits to skill zipBase64/skillMd and feedback comments; rate-limit mutations.
3. Make scheduled task runs idempotent / add distributed locking for cron; recover leases during normal ticks.
4. Split oversized frontend modules (ChatWindow, ResultsView, benchmark data) and extract shared storage hook.
5. Consolidate fetch wrappers and surface errors instead of swallowing; add runtime validation at API boundaries.
6. Code-split mermaid/katex; memoize markdown rendering; preventDefault on Space in ScheduledTasksView.
7. Harden dev auth role promotion and remove `/tmp/.dev.env.json` from config candidates; validate request IDs.
8. Address global scan in `getReferencedUploadPaths` (filter by user or paginate).
9. Make `/readyz` log read non-blocking/paginated; rotate log file location.

## Verification

- audit-secrets: 0 findings.
- Backend tests: 362 passed, 1 skipped.
- No source changes made during audit.
