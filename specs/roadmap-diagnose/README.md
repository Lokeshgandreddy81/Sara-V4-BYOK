# /diagnose — Roadmap Diagnostic & Adaptive Skip-Ahead

Goal: `/diagnose <topic or roadmap>` (or an explicit "am I ready for X?") grounds the target in
Sara's Roadmaps catalog with `lookup_roadmap_node`, asks 2–3 server-held diagnostic questions on
the target node's prerequisites, then issues a structured readiness verdict (**Verified** /
**Exact Gap** / **Next Step**) and starts teaching from that gap in the same response.

Decisions and their rationale live in [choices.md](choices.md).

## Flow

1. **Enter** — `/diagnose <topic>` (or a readiness phrase in default mode) puts the conversation
   into `mode: "diagnose"`, prompt agent `diagnoser`.
2. **Ground** — Sara calls `lookup_roadmap_node`. The server records the top matched node (roadmap,
   node, stage context, previous/next nodes) as the diagnostic anchor. Questions are refused until
   a lookup has run.
3. **Probe (2–3)** — Sara poses one `probe` (multiple choice, preferred) or `recall` question per
   turn through the existing server-held question card. The answer key never leaves the server
   until the learner submits; the server grades the submission and counts the check.
4. **Verdict** — once ≥2 checks are answered (and at most 3 were asked) Sara calls
   `diagnose_verdict { verified[], gap, nextStep }`. The server stores the verdict, converts it to
   the teacher's probe assessment, and switches the session to `/teaching` (teacher phase).
5. **Teach from the gap** — the teacher turn runs immediately with a handoff message carrying the
   verdict and the roadmap anchor, so the plan starts at the gap and skips what was verified.

## Invariants

- I1: Correct answers / explanations are never in learner-facing metadata before submission
  (`toLearnerQuestionCard` path is reused unchanged).
- I2: In `diagnose` mode, `probe`/`recall` are refused until `lookup_roadmap_node` ran, and
  after 3 questions were posed.
- I3: `diagnose_verdict` is refused while a question is open, before 2 answered checks, or twice.
- I4: Diagnose tools are only offered/executed for the `diagnoser` agent; `diagnose_verdict` is
  refused in every other phase (existing per-agent allowlist).
- I5: Entering `/teaching`, `/practice`, or default mode drops all diagnostic state.
- I6: Persisted session state round-trips the diagnostic record (schema includes it).

## Tasks

| ID  | Owner       | Status | Write scope                                                                                                                                                                                                                                                                                                                    | Depends on | Definition of Done                                                                                                                                                                                                                                        |
| --- | ----------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T0  | coordinator | done   | `specs/roadmap-diagnose/**`                                                                                                                                                                                                                                                                                                    | —          | Spec + choices written before code.                                                                                                                                                                                                                       |
| T1  | coordinator | done   | `packages/contracts/src/types/teachingPractice.ts`, `packages/contracts/src/schemas/teachingPractice.ts`, `packages/contracts/src/schemas/teachingPractice.test.ts`, `packages/contracts/src/schemas/index.ts` (chatMode only), `packages/contracts/src/types/sideChat.ts` (origin modes)                                      | T0         | `diagnose` mode, `diagnoser` agent, `diagnose_verdict` tool name, diagnostic state/metadata types + schemas, verdict input schema; contracts tests pass.                                                                                                  |
| T2  | coordinator | done   | `backend/src/domains/chat/application/teachingPracticeState.ts`, `teachingPracticeTools.ts`, `diagnoseSession.ts` (new), their tests, `backend/src/domains/chat/prompts/teaching-practice/diagnoser/**`, `promptSegments.ts`                                                                                                   | T1         | Store: enter/record lookup/record check/verdict→teacher; tools: gating I2–I4; prompt composes for `diagnoser`; unit tests for gating + grading count.                                                                                                     |
| T3  | coordinator | done   | `backend/src/domains/chat/application/slashCommands.ts`, `chat.service.ts` (diagnose wiring only), their tests                                                                                                                                                                                                                 | T2         | `/diagnose` + readiness phrase parse; turn resolves `diagnoser` prompt + tools (incl. `lookup_roadmap_node`); card answers graded and counted; lookup recorded; verdict hands off to the teacher in the same response; unavailable reason names Diagnose. |
| T4  | coordinator | done   | `frontend/src/features/chat/components/{composerAutocomplete.ts,ChatInput.tsx,ChatWindow.tsx,ChatMessages.tsx,TeachingPracticeModePill.tsx}`, `frontend/src/features/chat/components/teaching-practice/ReadinessVerdictCard.tsx` (new), `frontend/src/features/chat/state/{modeMetadata.ts,teachingPracticeMessage.ts}`, tests | T1         | `/diagnose` in autocomplete + executeSlashCommand; direct submit forwards to backend; sticky mode round-trips; pill shows "Diagnose · n/3"; question card renders in diagnose mode; verdict card renders once.                                            |
| T5  | verifier    | done   | `specs/roadmap-diagnose/README.md` (Known Issues / verification only)                                                                                                                                                                                                                                                          | T1–T4      | Independent review against invariants; required gates green.                                                                                                                                                                                              |
| T6  | coordinator | done   | `backend/src/domains/chat/application/teachingPracticeTools.ts` (`withoutAnswerKeyPayload`), its test, `chat.service.ts` (`emitLeadToolEvent` only)                                                                                                                                                                            | T5         | Rework round 1 for T5 finding F1: teaching/practice tool activity events carry no `input`/`output`; regression test proves a probe's key never reaches the emitted row.                                                                                   |
| T7  | coordinator | done   | `backend/src/domains/chat/application/slashCommands.ts`, `chat.service.ts` (turn tool-capability + unavailable path only), `diagnoseSession.test.ts`                                                                                                                                                                           | T5         | Known issue F2: an unavailable readiness phrase stays plain chat; an explicitly entered mode is released on `MODE_UNAVAILABLE`; tests pin both and that an active mode is kept.                                                                           |

Gates after each slice: the owning workspace's tests + root `npm run typecheck`.
Final gates (repo root): `npm run typecheck`, `npm test`, `npm run build`, `npm run lint`,
`npm run check:feature-boundaries`, `npm run check:backend-domain-boundaries`,
`npm run check:knowledge-grounding`, `npx prettier --check <touched files>`.

## Verification

T5 independent review (2026-12-24, HEAD `ddb3a0ad`): I2–I6, C5, C6 and the T1–T4 DoDs PASS with
code-path evidence; I1 FAILED on one path, fixed in rework round 1 (T6).

- **F1 (BLOCKING, fixed in T6):** `providerToolLoop` attaches up to 400 chars of tool input and
  800 chars of tool result to every tool event, and `chat.service` relayed them as SSE `activity`
  events that the Activity Timeline shows as Input/Output. A `probe`/`recall`/`quiz` call's
  `correctAnswer` + `explanation` (and `/practice` `modelSolution`) reached the learner while the
  card was open. Introduced by `399e5e9b`; affected `/teaching` and `/practice` too. Fix:
  `withoutAnswerKeyPayload` strips both previews for teaching/practice tools at
  `emitLeadToolEvent`, the single choke point feeding `onToolEvent` and the SSE relay.
- Targeted suites: backend `diagnoseSession` 14/14, `slashCommands` 8/8, `teachingPracticeTools`
  - `learnharnessE2E` green; frontend `diagnoseMode` 8/8; contracts `teachingPractice` 9/9.
- Repo gates: see the closing commit message.

## Known Issues

Non-blocking T5 findings, logged per Rule 11 (not fixed in rework):

- **F2 (fixed, T7):** a readiness phrase on a turn that cannot run tools switched the in-memory
  session to diagnose before `MODE_UNAVAILABLE` was thrown, so follow-up plain messages kept
  failing (worst on the shared `"ephemeral"` key). Now a readiness phrase on such a turn is plain
  chat (`toolsAvailable`), and a mode an explicit slash command entered on an unavailable turn is
  released before the error (`releaseUnavailableTeachingPracticeTurn`); an already-active mode is
  kept.
- **F3:** C6's phrase list also matches non-learning readiness questions ("am I ready for
  lunch?"). Accepted by C6; track false positives.
- **F4:** `ReadinessVerdictCard` keys `verified` items by text and the verdict schema does not
  dedupe them; a repeated concept triggers a React duplicate-key warning.
- **F1 follow-up:** the fix is covered by a unit test of `withoutAnswerKeyPayload`, not an
  end-to-end `chat.service` turn; activity rows persisted before the fix may still hold keys.
