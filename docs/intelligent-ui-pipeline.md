# Intelligent UI dynamic pipeline

This map follows a dynamic Intelligent UI response from adaptive prompting through validation, persistence, and rendering. Provider credentials stay in the provider adapter and are never part of visual content.

## Dynamic format selection

- **Input:** latest user message, conversation history, and active model.
- **Output:** model-selected presentation (`prose`, `sara-ui:table`, `sara-ui:chart`, `sara-ui:composite`, `sara-ui:ripple`/`ripple`, `mermaid`, `sara-ui:gantt`, `sara-ui:array`, `sara-ui:lifecycle`, `sara-ui:pipeline`, `a2ui`, or `openui`).
- **Failure behavior:** direct facts, greetings, and near-miss prompts stay on ordinary prose; no regex pre-router forces a visual.
- **Owner:** `backend/src/domains/chat/application/chat.service.ts` (`ADAPTIVE_INTELLIGENT_UI_INSTRUCTION`) and `backend/src/domains/chat/application/tools.service.ts` (`<visual_learning_protocol>`).
- **Proof:** `backend/src/domains/chat/application/intelligentUiCrossStage.test.ts`, `backend/src/domains/chat/application/promptOptimization.test.ts`, and `frontend/e2e/comparison-workspace.spec.ts` (full trace near-miss scenario).

## Flag gates

- **Input:** adaptive flag, kill-switch (`"false"`/`"0"`), optional user cohort, provider allowlist, and `provider:model` allowlist.
- **Output:** enabled by default for valid chat models unless disabled by kill-switch or restricted by explicit allowlists.
- **Failure behavior:** when disabled, adaptive UI prompting is omitted and ordinary chat runs without visual instructions.
- **Owner:** `backend/src/domains/chat/application/intelligentUiAdaptiveGate.ts`, called from `backend/src/domains/chat/application/chat.service.ts`, paired with `frontend/src/features/chat/intelligentUiFeatureFlag.ts`.
- **Proof:** `backend/src/domains/chat/application/intelligentUiAdaptiveGate.test.ts`, `backend/src/domains/chat/application/intelligentUiCrossStage.test.ts`, and `frontend/src/features/chat/intelligentUiFeatureFlag.test.ts`.

## Request build

- **Input:** user conversation, active model, adaptive gate decision (`isIntelligentUiAdaptiveEnabled`), and optional tool definitions.
- **Output:** multi-provider chat request. When the primary tool loop runs and `INTELLIGENT_UI_PROMPT_MODE` is not `full` (default `progressive`), it carries `COMPACT_ADAPTIVE_UI_INDEX`, the `load_ui_schema` tool, and the lean `<visual_learning_protocol>`; otherwise it carries `ADAPTIVE_INTELLIGENT_UI_INSTRUCTION` and the full `<visual_learning_protocol>`.
- **Failure behavior:** if the adaptive gate is disabled (`false`/`0` kill-switch or cohort/allowlist exclusion), visual instructions are omitted and ordinary chat runs without visual prompting.
- **Owner:** `backend/src/domains/chat/application/chat.service.ts` (`processChat`, `processChatStream`) and `backend/src/domains/chat/application/tools.service.ts`.
- **Proof:** `backend/src/domains/chat/application/intelligentUiCrossStage.test.ts` and `backend/src/domains/chat/application/promptOptimization.test.ts`.

## Provider call

- **Input:** built chat request and server-resolved provider credentials.
- **Output:** streamed or non-streamed provider text, tool-loop steps (`anthropicToolLoop.ts`), and provider metadata (`finishReason`).
- **Failure behavior:** provider timeouts abort the request; provider errors are redacted by the controller and mapped to user-readable responses.
- **Owner:** `backend/src/domains/chat/providers/llm.service.ts` (`generateMultiProviderChat`, `streamMultiProviderChat`) and `backend/src/domains/chat/providers/anthropicToolLoop.ts`.
- **Proof:** `backend/src/domains/chat/application/intelligentUiCrossStage.test.ts` and `backend/src/domains/chat/providers/anthropicToolLoop.test.ts`.

## Parse & Validate

- **Input:** provider response text (streamed or non-streamed) and `finishReason`.
- **Output:** validated visual fences (`sara-ui:table`, `sara-ui:comparison_table`, `sara-ui:chart`, `sara-ui:composite`, `sara-ui:ripple`/`ripple`, `sara-ui:gantt`, `sara-ui:array`, `sara-ui:lifecycle`, `sara-ui:pipeline`, `mermaid`, `a2ui`, `openui`) or ordinary prose.
- **Failure behavior:** fenced blocks are parsed and checked against `@charan-interiors/contracts` schemas by `validateVisualResponse`; invalid or truncated fences trigger bounded repair.
- **Owner:** `backend/src/domains/chat/application/presentationDelivery.ts` (`finalizePresentationResponse`) and `packages/contracts/src/utils/visualValidation.ts` (`validateVisualResponse`).
- **Proof:** `packages/contracts/src/utils/visualValidation.test.ts` and `backend/src/domains/chat/application/presentationDelivery.test.ts`.

## Repair

- **Input:** validation diagnostics, `finishReason`, and the previous model draft.
- **Output:** a repaired visual response or clean prose fallback.
- **Failure behavior:** `finalizePresentationResponse` runs at most two targeted repair passes (`MAX_VISUAL_REPAIR_ATTEMPTS = 2`) via `llm.service.ts`; if repair fails or remains invalid, broken visual fences are stripped (`stripBrokenVisualFences`) and readable prose is preserved with an honest notice.
- **Owner:** `backend/src/domains/chat/application/presentationDelivery.ts` (`finalizePresentationResponse`).
- **Proof:** `backend/src/domains/chat/application/presentationDelivery.test.ts` (valid `openui` pass-through, broken `openui` repair/stripping, and fallback notice).

## Evidence

- **Input:** parsed `sara-ui:table` / `sara-ui:comparison_table` payloads.
- **Output:** sanitized table evidence with unverified or invalid model-written URLs removed.
- **Failure behavior:** invalid URLs are stripped; unsupported claims remain unsourced and render with the estimate indicator. `comparisonGeneration.ts` still provides `sanitizeComparisonEvidence` to this production stage; its regex intent detector and generated-comparison request path are used only by evaluation and test tooling.
- **Owner:** `backend/src/domains/chat/application/presentationDelivery.ts` (`sanitizeTableEvidenceInContent`) and `frontend/src/features/chat/components/intelligent-ui/IntelligentUiDispatcher.tsx`.
- **Proof:** `backend/src/domains/chat/application/presentationDelivery.test.ts` and `frontend/src/features/chat/intelligentUiVisualPipeline.test.ts`.

## Dispatcher

- **Input:** chat request, adaptive gate decision, and streamed/non-streamed draft response.
- **Output:** validated, evidence-sanitized visual fences (`sara-ui:table`, `sara-ui:ripple`, `sara-ui:composite`, `sara-ui:chart`, `mermaid`, etc.) or ordinary prose.
- **Failure behavior:** malformed visuals run through bounded repair (`finalizePresentationResponse`); exhausted repair strips broken fences and preserves readable prose with an honest notice. Provider exceptions are mapped to redacted, user-readable errors by the HTTP handler.
- **Owner:** `backend/src/domains/chat/application/chat.service.ts` (`finalizeChatPresentation`), `backend/src/domains/chat/application/presentationDelivery.ts`, `backend/src/domains/chat/application/intelligentUiAdaptiveGate.ts`, and `backend/src/domains/chat/http/chat.controller.ts`.
- **Proof:** `backend/src/domains/chat/application/intelligentUiCrossStage.test.ts` and `backend/src/domains/chat/application/presentationDelivery.test.ts`.

## Save

- **Input:** user and assistant chat messages returned by dispatch.
- **Output:** persisted conversation messages.
- **Failure behavior:** persistence errors surface through the chat save warning/error path; they do not silently replace the assistant message with blank content.
- **Owner:** `backend/src/domains/chat/http/chat.controller.ts` and the conversation repository selected by the app.
- **Proof:** `backend/src/domains/chat/application/intelligentUiCrossStage.test.ts` (save and fetch from repository); frontend save warning is in `frontend/src/features/chat/components/ChatWindow.tsx`.

## Reopen

- **Input:** saved conversation and message content.
- **Output:** the same assistant content restored to chat history.
- **Failure behavior:** saved plain table content remains readable text; it does not require workspace parsing to display.
- **Owner:** `backend/src/domains/chat/http/chat.controller.ts` and `frontend/src/features/chat/components/ChatMessages.tsx`.
- **Proof:** `backend/src/domains/chat/application/intelligentUiCrossStage.test.ts` (reopened content equality) and `frontend/src/features/chat/components/ChatMessages.test.ts` (saved plain-table fallback reopens as text).

## Frontend render

- **Input:** assistant message text, feature flag, and validated workspace payload.
- **Output:** accessible comparison workspace or ordinary readable response.
- **Failure behavior:** invalid visual data shows a visual error while surrounding text remains; disabled flag renders legacy text/table. Workspace controls include weight-based ranking and Switch to text.
- **Owner:** `frontend/src/features/chat/components/AssistantResponse.tsx`, `frontend/src/features/chat/components/intelligent-ui/IntelligentUiDispatcher.tsx`, `frontend/src/features/chat/comparison-workspace/ComparisonWorkspace.tsx`, and `frontend/src/features/chat/comparison-workspace/comparisonWorkspaceState.tsx`.
- **Proof:** `frontend/src/features/chat/intelligentUiVisualPipeline.test.ts` (invalid visual and surrounding text), `frontend/src/features/chat/comparison-workspace/ComparisonTableSurface.test.ts` (flag-off), and `frontend/e2e/comparison-workspace.spec.ts` (full provider-to-reopen trace and controls).
