# Remained Work — Post-Milestone 2 Continuation Plan

**Repository:** `Sara-V4-BYOK` on `halfdev`
**Baseline Status (2026-12-13):**

- Milestone 1 (`T01`–`T23`) and Milestone 2 (`M2-T01`–`M2-T12`) are **complete**.
- Sara now has **24 providers** and **962 chat models**.
- All repo gates pass: `npm run typecheck`, `npm test` (contracts 134/134, backend 813/814 + 1 skipped, frontend 540/540, root 14/14), `npm run build`, `check:feature-boundaries`, `check:backend-domain-boundaries`, `audit:secrets`, and `npm run lint` (0 errors).

---

## Current status

- The catalog contains 24 providers and 962 chat models. Live coverage is pending under R1.
- Azure lists model offerings. Chat still requires the correct deployment name. Vertex checks one Flash model without generating a reply. Bedrock lists regional text models with list permission and streams Converse responses. Cloudflare uses Workers AI model search.
- For Perplexity and GitHub Models, enter a custom model ID.

## Continuation tasks

### `R1` — Complete `T24` (Live Provider Matrix & Image Cost Ceiling) — P0 — [ ] Pending

- **Blocker:** `backend/.byok-live.env` was absent on 2026-12-13. No live measurements were taken and no cost ceiling was inferred.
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

### `R3` — Cloud Provider Model Listing (`azure`, `google-vertex`, `amazon-bedrock`, `cloudflare`) & Bedrock Streaming — P1 — [x] Done (2026-12-13)

- Discovery uses protected requests for Azure, Vertex, Bedrock and Cloudflare. The Vertex list reports only the model verified by `countTokens`.
- Bedrock uses bearer keys and validates binary event checksums before delivering text, finish status and usage. Non-streaming Converse remains available.
- Mocked verification passed all 12 credential controller tests and 78 LLM service tests.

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

### `R5` — Lazy-load the browser model catalog — P2 — [x] Done (2026-12-13)

- The browser starts with 25 curated chat models. Model pickers, Customize and saved generated selections can request the full catalog. Node resolves all 962 chat models synchronously.
- The shared browser chunk decreased from 824.02 kB (104.39 kB gzip) to 229.23 kB (61.91 kB gzip). The generated snapshot has its own 594.95 kB chunk (42.63 kB gzip) with only a dynamic importer.
- Saved model requests withhold credentials until the exact model resolves. Catalog and credential tests cover loading and this guard.

### `R6` — Repository hygiene and verification — P1 — [x] Done (2026-12-13)

- Keep the existing T20 public probe. It requires a draft key, locks the host and path to the catalog default, bypasses the vault and limits each IP to ten probes per minute.
- Keep commits local to `halfdev`. No release or remote push.
- Removed untracked `.cache/` and `backend/.cache/` after testing. No `python/*.egg-info/` directories were present.
- All seven requested gates exited 0. See [verification details](specs/byok-continuation/README.md#verification).

---

## Multiagent Workspace Continuation (Active Queue)

- Tracked in full in [remained.md](remained.md) and [specs/multiagent-workspace/README.md](specs/multiagent-workspace/README.md).
- Completed through `da28101e` on `halfdev`: Milestone 1 (`F01`–`F05`, `F08`–`F09`, `F11`, `F29`), Milestone 2 (`F06`, `F07`, `F14`, `F15`, `F16`, `F20`, `F21`), and Milestone 5 (`F27`, `F28`).
- Remaining queue in [remained.md](remained.md): Milestone 2 (`F10`, `F12`, `F13`, `F17`, `F18`, `F19`), Milestone 5 (`F25`, `F26`, `F30`, reusable teams/selective re-execution), Milestone 3 (`F22`–`F24`, scoped specialists, isolated patch review), Milestone 4 (workspace UI), Milestone 6 (benchmarks & acceptance matrix), and BYOK `R1` (`T24`).
