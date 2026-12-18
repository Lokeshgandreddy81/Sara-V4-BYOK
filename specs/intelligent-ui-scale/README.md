# Intelligent UI — measure, harden, scale

Goal: make the current adaptive presentation pipeline measurably reliable, then scale formats without growing prompt cost.

## Tasks

| ID  | Task                                                             | Status                              | Depends |
| --- | ---------------------------------------------------------------- | ----------------------------------- | ------- |
| T1  | Per-response presentation outcome telemetry                      | Done                                | —       |
| T2  | Golden prompt set + scorer per model (baseline)                  | Todo                                | T1      |
| T3  | Deterministic pre-repair before LLM repair                       | Done                                | T1, T2  |
| T4  | Progressive catalog as default prompt; compare to baseline       | Done (comparison run pending a key) | T2      |
| T5  | Format registry (schema, prompt, renderer, fixture in one entry) | Todo                                | T2      |
| T6  | Streaming skeleton rendering for visual fences                   | Todo                                | T5      |

## T1 — Presentation outcome telemetry

- **Write scope:** `backend/src/domains/chat/application/presentationDelivery.ts`, its test, and the `finalizeChatPresentation` call in `chat.service.ts`.
- **Change:** `finalizePresentationResponse` accepts `onOutcome` and reports exactly once per response: `result` (`prose | valid_first_pass | repaired | repaired_to_prose | chart_without_data | stripped_to_prose | honest_fallback`), `intent`, `attemptedFormats`, `deliveredFormats`, `repairAttempts`, `hadTruncatedFence`, `initialIssueCount`, `durationMs`. The chat service logs it as `event: "intelligent_ui_presentation"` with `modelId` and `customProvider`.
- **Invariants:** telemetry never changes the delivered answer (listener errors are swallowed); no message content, prompts, or credentials are logged.
- **DoD:** unit tests cover prose, first-pass, repaired, fallback, and throwing listener; typecheck, test, build pass.

Derived metrics: first-pass validity = `valid_first_pass / (all − prose)`; repair rescue rate = `repaired / (repaired + honest_fallback)`; format mix from `attemptedFormats`.

## T2 — Golden prompt set and scorer

- **Write scope:** `backend/scripts/intelligentUiGoldenCore.ts` (+ test), `backend/scripts/runIntelligentUiGoldenEval.ts`, the `eval:intelligent-ui:live` script, and exporting `attemptedVisualFormats` from `presentationDelivery.ts`.
- **Set:** 30 cases — 10 must-stay-prose (greetings, facts, code-only, near misses, chart without data) and 20 visual (comparison, chart, diagram, trace, calculator, decision). Each visual case lists acceptable formats; composite blocks score as `composite:<kind>`, so a text-only card never satisfies a diagram request.
- **Scores per model:** accuracy, prose accuracy (no false visuals), visual accuracy, first-pass validity, repair rescue rate, average latency, per-category pass counts.
- **Run (opt-in, costs tokens):** `IUI_GOLDEN_EVAL_CONFIRM=I_UNDERSTAND_THIS_MAY_COST BYOK_LIVE_PROVIDER=… BYOK_LIVE_MODEL_ID=… BYOK_LIVE_API_KEY=… [IUI_GOLDEN_EVAL_CASE=<id|category>] [IUI_GOLDEN_EVAL_RESULTS_FILE=out.jsonl] npm run eval:intelligent-ui:live -w backend`
- **DoD:** scorer unit tests pass offline; runner refuses without confirmation; gates pass. Baseline numbers are recorded here once a key is supplied.

### Baseline

_Not yet run._

## T3 — Deterministic pre-repair

- **Write scope:** new `backend/src/domains/chat/application/visualPreRepair.ts` (+ test), the pre-repair step in `finalizePresentationResponse`, the `pre_repaired` outcome and `preRepairFixes` field, and `preRepaired` in the golden summary.
- **Order:** validate → chart-without-data check → **syntax-only pre-repair, re-validate** → model repair (unchanged) → fallback (unchanged).
- **Fixes (`preRepairFixes`):** `json_syntax` (raw newlines/tabs in strings, comments, trailing or doubled commas, missing commas between values, typographic quotes used as JSON quotes, `\'` escapes, Python `True`/`False`/`None`); `missing_json_closers` (only inside a fence the model closed); `missing_closing_fence` (close after the first complete JSON value, keep the prose that followed).
- **Invariants:** never adds, removes, or guesses a value; string contents are untouched; no-op when `finishReason` is a length limit or `STREAM_INTERRUPTED`; unterminated strings and incomplete JSON are left to model repair; Mermaid, A2UI/OpenUI, valid, and schema-invalid JSON fences are not touched.
- **DoD:** unit tests for each fix and each refusal; integration tests show zero model calls when syntax fixes suffice and an unchanged model-repair path when they do not; gates pass.

## T4 — Progressive catalog by default

- **Finding:** progressive mode (compact index + `load_ui_schema`) was already chosen whenever the primary tool loop runs, but the base prompt still carried the full `<visual_learning_protocol>` format catalog (~9.7K chars), so progressive turns sent format contracts twice in two wordings.
- **Change:** on progressive turns the base prompt's protocol is replaced by `LEAN_VISUAL_LEARNING_PROTOCOL` (goal-first guidance, truth and evidence rules, no-ASCII rule, pointer to `load_ui_schema`). Full mode, turns without the tool loop, and adaptive-off prompts are byte-for-byte unchanged.
- **Switch:** `INTELLIGENT_UI_PROMPT_MODE=full` restores inline contracts everywhere (rollback, and the comparison arm). Default is `progressive`.
- **Telemetry:** `intelligent_ui_presentation` now carries `promptMode` (`progressive | full | off`); the golden runner records it per case and in the summary.
- **Effect (system prompt, default base, adaptive on):** progressive turn 29,388 → 21,544 chars (≈7.3K → 5.4K tokens, −27%); full mode 37,697 chars, unchanged.
- **Compare:** run the T2 golden eval twice on the same model, once with `INTELLIGENT_UI_PROMPT_MODE=full`, and compare `visualAccuracy`, `firstPassValidity`, `proseAccuracy`, and `avgLatencyMs`. Roll back with the switch if progressive loses on accuracy.
- **DoD:** prompt tests prove the lean swap, unchanged full/off prompts, and section order; resolver tests cover the switch; gates pass.

## Fix — adaptive kill-switch now removes visual instructions

- **Was:** with adaptive UI disabled (`INTELLIGENT_UI_ADAPTIVE=false|0` or allowlist exclusion), only the adaptive block was dropped; the base prompt's full `<visual_learning_protocol>` stayed, so visuals continued, contrary to `docs/intelligent-ui-pipeline.md`.
- **Now:** `buildCompositeSystemInstruction` removes the protocol when `adaptiveUiEnabled === false` (non-voice), matching the documented contract. Callers that do not state the flag are unchanged. Model output is still validated and repaired as before if the model writes a visual on its own.
- **Proof:** `promptOptimization.test.ts` — "disabling adaptive UI removes all visual instructions from the prompt".

## Known Issues

- Pre-repair covers syntax only; schema slips (e.g. wrong field names) still cost a model call. Pick the next deterministic fixes from T2 baseline data, not guesses.
- Model repair still receives the original draft, not the syntax-fixed one.
- Most of the base prompt is a cached prefix on providers with prompt caching, so the token saving is mainly context size and contract duplication, less so billed cost. Not a defect; no change.
- Turns without the tool loop (models without tool support, swarm-routed turns) still send ~37.7K chars, because they cannot load contracts on demand. Measured alternative: one inline catalog from `UI_FORMAT_SPECS` plus the lean protocol is ~36K (−4%), not worth an unmeasured prompt change. Revisit after the T2/T4 comparison; the protocol and the adaptive block overlap on decision/intelligence blocks and Ripple, and give two Ripple shapes.
- Golden set is single-turn English; multi-turn and other-language cases are a follow-up.
- Streaming path's mid-stream render failures (frontend) are not captured; only the server-side finalize outcome is.
