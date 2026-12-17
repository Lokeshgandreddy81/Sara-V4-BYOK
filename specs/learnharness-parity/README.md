# LearnHarness parity: work split

Goal: every slash-command mode ported from LearnHarness works end to end in the real app
(server → stream `done` → message metadata → rendered card → learner action → server).

## Shared plumbing (Coordinator, done 2026-12-17)

- `chat.controller.ts` forwards `teachingPractice`, `flashcards`, `coding`, `notes`, `draw`, `side` in the stream `done` event.
- `frontend/src/features/chat/state/modeMetadata.ts`: validates every mode's metadata (`parseChatModeMetadata`), stores it on the message and persists it (chatRunExecutor.ts), finds the sticky mode (`latestStickyChatMode`), and sends it back as `chatMode` on follow-ups (`resolveOutgoingChatMode`). Typed slash commands win; the pill's exit sends `"default"`.
- ChatWindow passes every mode's metadata to the composer pill; every exit uses one handler.

## Owners

| Area | Owner | Status |
|---|---|---|
| `/teaching` (T1–T7) | Coordinator | Done, awaiting live test |
| `/practice` (repeat-card fix, P4, P5) | Neon | Done, reviewed by Coordinator: cards show once, `posePracticeProblem` clears `lastConcludedProblem`, "Next problem" clears the pause, structured attempts reach the model without `modelSolution`. Known issues: the problem card's attempt box locks after the first hint, so later attempts are typed in the composer as plain messages; no "Next problem" button in the composer (LearnHarness morphs the empty send button). |
| `/flashcards` | Neon (after /practice) | Todo |
| `/coding` | Neon (after /flashcards) | Todo |
| `/notes` | Coordinator | Done: matches LearnHarness Session Notes (a learner-owned note, no model). `conversation_notes` table + migration `20261217010000_conversation_notes.sql`, `GET/PUT /api/conversations/:id/notes` (compare-and-swap on revision, 409 on conflict), `POST …/notes/append`. Frontend: `/notes` and ⌘⇧N open `ConversationNotesPanel` (SessionNotesCard, autosave, conflict recovery); "Add to Notes" on a selection and on each reply. The old model-tool `/notes` mode is no longer reachable by typing `/notes`. |
| `/draw` | Coordinator | Done: matches LearnHarness Drawing Pad (a learner scratch sheet, no model tool). `/draw` and ⌘⇧D open `DrawingPadPanel` (pen, eraser, pan, undo/redo, clear) showing the open question or active problem. Visible unsent ink is rasterized to PNG (cropped, 50% scale, 2000px cap) and attached to the learner's next message, including question-card answers. Teaching/other: the sent sheet clears. Practice: the board stays and unchanged ink is not resent; a new problem starts a fresh sheet. A "Draw (unsent)" pill reopens the pad. |
| `/side` | Coordinator | Done: matches LearnHarness side questions. On a `/teaching` or `/practice` lesson, `/side <question>` (or ⌘E on a selection, or `/btw`) opens a side thread beside the lesson instead of posting into it. The thread sends `chatMode: "side"` + `sideParentConversationId`; the server loads that lesson's state read-only and answers with the side-chat prompt, seeing the lesson as a quoted `<lesson>` plus the OPEN question/problem (text and option labels only, never the answer key). Side exchanges the teacher hasn't seen are appended to the learner's next lesson message as `<side_questions>`. Outside a lesson, `/side` behaves like `/btw`. |
| Rich code blocks | Coordinator | Done for `smiles` and `abc`: they were never rendered (the card existed but nothing used it, and no renderer libraries were installed). `smiles` (smiles-drawer 2.4.2) and `abc` (abcjs 6.7.3, score only) fences in replies now render to sanitized static SVG in `RichCodeBlockCard`, lazy-loaded, with LearnHarness's source rules (one molecule, one tune with X/M/L/K headers) and a 32-entry cache. Cut-off fences show as code, never half-rendered. Teaching/practice prompts tell the model about both. **TikZ: not done** (needs a browser TeX engine, isomorphic-tikzjax, ~8 MB); it stays a plain code block and the model is not told to use it. |

Rules: one mode per task; shared files (ChatMessages.tsx, contracts schemas index, chatRunExecutor.ts, chat.controller.ts) only get additive sibling blocks; record decisions in `choices.md`.
