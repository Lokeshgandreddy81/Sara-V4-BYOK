# Remained Work — Post-Milestone 2 Continuation Plan

**Repository:** `/Users/lokeshgandreddy/Desktop/Sara-V4-BYOK`  
**Baseline Status (2026-12-13):**

- Milestone 1 (`T01`–`T23`) and Milestone 2 (`M2-T01`–`M2-T12`) are **complete**.
- Sara now has **24 providers** and **962 chat models**.
- All repo gates pass: `npm run typecheck`, `npm test` (contracts 134/134, backend 813/814 + 1 skipped, frontend 540/540, root 14/14), `npm run build`, `check:feature-boundaries`, `check:backend-domain-boundaries`, `audit:secrets`, and `npm run lint` (0 errors).

---

## What Works Right Now (Zero Additional Work Needed)

- All **24 providers** and **962 models** work for chat right now using BYOK keys.
- For **Azure / Google Vertex / Amazon Bedrock**: testing a specific model ID and chatting works; only the automatic `/models` list on "Check key" returns an error (and Bedrock replies non-streaming).
- For **Perplexity / GitHub Models**: enter a model ID manually via custom model ID.

---

## Remaining Work (Execute After Usage Reset)

### `R1` — Complete `T24` (Live Provider Matrix & Image Cost Ceiling) — P0

- **Blocker:** Requires live provider API keys.
- **Steps:**
  1. Create gitignored `backend/.byok-live.env` (`chmod 600`) with test provider keys and `BYOK_LIVE_CONFIRM=I_UNDERSTAND_THIS_MAY_COST`.
  2. Run the 40-call live matrix (text + `BYOK_LIVE_IMAGE_SIZE=ocr-page` 1236×1600 probes across the 20 image-capable models) per `specs/byok-catalog-adapters/README.md`.
  3. Run `npm run byok-live:summary -- <results-file>` to get per-page and 8-page worst-case token counts.
  4. Enforce the measured provider-aware image cost ceiling in scanned-PDF (`pdf.service.ts`) and receipt image paths (`receipt.service.ts`).
  5. Mark `T24` `[x]` in `byok.md` and check off the remaining `[ ]` items in `specs/byok-catalog-adapters/README.md`.

### `R2` — Unify OpenRouter (`custom` vs `openrouter`) Key Storage — P1 — [x] Done (2026-12-13)

- **Problem:** Users wanting both Sara's free models (`custom`) and OpenRouter's full catalog (`openrouter`) currently must save the same OpenRouter key twice.
- **Steps:**
  1. Allow `openrouter` and `custom` (when `customProvider === "openrouter"` or default OpenRouter) to share or fall back to the same saved OpenRouter credential in `requestCredential.ts` and `keyStore.ts`, or migrate free OpenRouter models under `openrouter` cleanly without breaking existing saved `custom` keys.
  2. Add unit tests in `requestCredential.test.ts` and `keyStore.test.ts`.
- **Resolution:**
  - **Backend:** a saved `custom` or `openrouter` key now serves the other provider when that provider has no key of its own.
  - **Frontend:** `hasKey`, `hasKeyForProvider`, `hasKeyForModel`, and `getKeyForModel` treat the two providers as one OpenRouter key.
  - **Endpoint rule:** sharing applies only when both the request and the saved credential point at OpenRouter's own endpoint. A key saved for another gateway is never sent to OpenRouter, and an OpenRouter key never follows a caller-chosen endpoint.
  - **Unchanged:** header-key precedence and the free-tier key's OpenRouter pinning.
  - **Tests:** 2 in `requestCredential.test.ts` and 2 in `keyStore.test.ts`.

### `R3` — Cloud Provider Model Listing (`azure`, `google-vertex`, `amazon-bedrock`, `cloudflare`) & Bedrock Streaming — P1

- **Problem:** `/models` listing on "Check key" fails for Azure, Vertex, and Bedrock (and is unverified for Cloudflare); Bedrock only supports API keys (not AWS SigV4 access-key pairs) and does not stream.
- **Steps:**
  1. Add provider-specific `/models` (or static/probe-backed) listing handlers in `credential.controller.ts` for `azure`, `google-vertex`, `amazon-bedrock`, and verify `cloudflare`.
  2. Add Bedrock Converse streaming (`converse-stream` event-stream parsing) in `llm.service.ts` (and optionally AWS SigV4 signing if needed).
  3. Add mocked unit tests in `credential.controller.test.ts` and `llm.service.test.ts`.

### `R4` — Extend Swarm Tool Support Beyond Original Providers — P2 — [x] Done (2026-12-13)

- **Problem:** `supportsSwarmTools` and swarm tool adapters are currently limited to the original providers.
- **Steps:**
  1. Audit which of the new OpenAI-compatible providers (`openrouter`, `groq`, `mistral`, `together`, `fireworks`, etc.) support OpenAI tool-calling reliably.
  2. Enable `supportsSwarmTools: true` in `PROVIDER_CATALOG` for verified providers and add adapter tests.
- **Resolution:**
  - **Catalog flag:** `supportsSwarmTools: true` now marks every provider served by the OpenAI Chat Completions tool adapter:
    - newly enabled: `openrouter`, `groq`, `mistral`, `together`, `fireworks`;
    - already supported, now flagged as well: `deepseek`, `qwen`, `xai`, `kimi`, `openai`, `custom`.
  - **Adapter:** `openAiCompatibleSwarmToolAdapter.ts` now builds its allowlist from that flag instead of a hard-coded list. It always excludes `anthropic` and `google`, which have their own adapters, and `google-vertex`, `azure`, and `amazon-bedrock`, whose auth or URL shape differs.
  - **Not enabled:** `perplexity`, `cohere`, `nebius`, `novita`, `nvidia`, `cloudflare`, `ollama`, and `github-models` stay off. Per model, tools still require upstream `supportsTools`.
  - **Tests:** 2 in `swarmToolAdapters.test.ts` (flag ↔ adapter consistency; request shape for each new provider; no adapter for models without tools or for unflagged providers) and extended assertions in `swarmToolSession.test.ts`.

### `R5` — Lazy-Load `modelsDevCatalog.generated.json` in Frontend — P2

- **Problem:** Shared contracts bundle in the frontend is 824 kB (104 kB gzip) due to bundling 955 imported models eagerly.
- **Steps:**
  1. Split or dynamically import `modelsDevCatalog.generated.json` when `ModelCatalogModal` / `CustomizePage` opens (keeping curated models eager).
  2. Verify `npm run build` bundle size drops and `ModelCatalogModal.test.ts` passes.

### `R6` — Repo Hygiene, `T20` Final Decision & Atomic Release — P1

- **Steps:**
  1. Confirm `T20` policy (keep signed-out live verification disabled for SSRF safety, or add a strictly rate-limited public probe locked to `defaultBaseUrl`).
  2. Delete untracked local leftovers before committing: `.cache/`, `backend/.cache/`, `python/*.egg-info/`.
  3. Run final gates (`typecheck`, `test`, `build`, `check:feature-boundaries`, `check:backend-domain-boundaries`, `audit:secrets`, `lint`) and follow `AGENTS.md` / `ORCHESTRATOR.md` release rules.

---

## Copy-Paste Prompt for Next Session (After Reset)

```markdown
You are the Executive Orchestrator / Lead Engineer for `/Users/lokeshgandreddy/Desktop/Sara-V4-BYOK`.
Read `AGENTS.md`, `byok.md`, and `remained-work.md`. Milestone 1 (`T01`–`T23`) and Milestone 2 (`M2-T01`–`M2-T12`) are complete and all repo gates pass.

Execute the remaining items in `remained-work.md` in order (`R1` through `R6`), one atomic subtask at a time with strict write scopes and verification commands:

1. If `backend/.byok-live.env` is present, run `R1` (`T24` live probes + `byok-live:summary` + enforce image cost ceiling). If not present, skip `R1` and proceed to `R2`–`R6`.
2. Execute `R2` (unify OpenRouter `custom` vs `openrouter` key fallback), `R3` (Azure/Vertex/Bedrock/Cloudflare model listing + Bedrock streaming), `R4` (swarm tools on verified new providers), `R5` (lazy-load `modelsDevCatalog.generated.json` in frontend), and `R6` (clean `.cache/`/`egg-info/` leftovers + final gates).
3. Update `remained-work.md` and `byok.md` as each item finishes, and run all final repo gates (`typecheck`, `test`, `build`, boundary checks, `audit:secrets`, `lint`) before reporting.
```
