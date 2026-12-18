# /diagnose — decisions

Owner for every entry: coordinator. Date: 2026-12-18.

## C1 — Extend the teaching/practice session instead of a parallel mode store

**Decision:** `"diagnose"` is added to `CHAT_MODES`, with a new prompt agent `"diagnoser"` and one
new tool name `"diagnose_verdict"` in `TEACHING_PRACTICE_TOOL_NAMES`. Diagnostic state is an
optional `diagnostic` record on `TeachingPracticeSessionState`.

**Why:** the server-held question mechanism (`probe`/`recall` → stored `openQuestion` →
`toLearnerQuestionCard` → `gradeQuestionAnswer`), persistence (`teachingPracticeStateRepository`),
the stream metadata (`teachingPractice`), and the `LearnerQuestionCard` UI are all keyed on this
session. A separate store would duplicate all of it and the answer-key invariant with it.
Diagnose is the teaching prober with a fixed budget and a roadmap anchor, so it sits naturally in
the same state machine.

**Rejected:** reusing `mode: "teaching"` with a flag — the prober's open-ended doctrine, its
`probe_done` tool and the teaching pill would all need special cases, and sticky-mode round trips
could not tell the two apart.

## C2 — Reuse `probe` / `recall`; no new `pose_question` tool

**Decision:** the brief's "`pose_question`" is the existing `probe` (multiple choice) and `recall`
(free recall) tools. The diagnoser gets `probe`, `recall`, `diagnose_verdict`, plus
`lookup_roadmap_node`.

**Why:** identical server-held semantics already exist and are tested; a new name would only add
another code path that could leak the key.

## C3 — Server-enforced budget and grounding (not prompt-only)

**Decision:** in `diagnose` mode the tool executor refuses `probe`/`recall` until a
`lookup_roadmap_node` call has been recorded, and after 3 questions were posed;
`diagnose_verdict` is refused with an open question, fewer than 2 answered checks, or after a
verdict.

**Why:** "2–3 questions" and "lookup first" are product rules; a model that drifts should get a
tool error it can recover from, not silently run a 7-question probe.

A check counts as answered when the learner's next turn closes the open question — graded through
the card (`correct: true|false`) or typed in prose (`correct: null`, the model judges) — so a
learner who ignores the card never deadlocks the verdict.

## C4 — The verdict hands off to `/teaching` (teacher phase)

**Decision:** a successful `diagnose_verdict` switches the session to `mode: "teaching"`,
`teachingPhase: "teacher"`, `probeDone: true`, with the verdict converted into the probe
assessment (verified strands → "verified, skip"; the gap → "exact gap, start here"). The existing
same-response handoff (`runSkillsToolLoopWithTeachingHandoff`) runs the teacher immediately with a
diagnose-specific handoff message carrying the verdict and the roadmap anchor (stage + next
unlocks).

**Why:** "Next Step: starts teaching directly from that exact gap" is exactly the teacher phase
with a known starting point. Reusing it gives plan cards, quiz/explain and persistence for free.
The pill changes to "Teaching · Teacher", which is truthful about what happens next.

## C5 — Roadmap anchor is recorded by the server from the tool result

**Decision:** when the diagnoser calls `lookup_roadmap_node`, the server parses the tool's own JSON
result and stores the top matched node (roadmap id/title, node id/title, stage context, previous
and next node titles) as the anchor — only the first successful match, so later prerequisite
lookups do not move the target. The model never supplies the anchor.

**Why:** IDs come from the catalog, not from the model (no fabricated node IDs), and the verdict
card / teacher handoff can show the real stage and next unlocks.

## C6 — Natural-language entry is a narrow, start-anchored phrase match

**Decision:** besides `/diagnose`, a message that _starts with_ an explicit readiness phrase
("am I ready for …", "check my readiness for …", "diagnose my readiness/level for …") enters
diagnose mode — only when the conversation is in default mode.

**Why:** the brief asks for "asks to check readiness for a topic". A start-anchored phrase list keeps
false positives near zero and never hijacks an active teaching/practice session.

## C7 — Frontend: no new direct-submit branch in `handleSubmit`

**Decision:** `executeSlashCommand` gets `diagnose` alongside `teaching`/`practice` (inserts
`/diagnose `). `handleSubmit` needs no new branch: a typed `/diagnose …` already reaches the
backend verbatim (it is not a directive, and `resolveOutgoingChatMode` sends no sticky mode for
slash-prefixed text), and the backend parses it. Tests pin that path instead.

**Why:** adding a branch that does nothing different would be dead code; the round trip is what
has to hold.

## C8 — Verdict is shown once as a card

**Decision:** `TeachingPracticeMetadata.diagnostic` carries learner-safe progress (anchor, asked,
answered, max) and, once made, the verdict. A `ReadinessVerdictCard` renders on the first
assistant message that carries a given verdict (same pattern as `introducesTeachingPlan`).

**Why:** the verdict persists on the session after the handoff (teacher turns keep it in
metadata for the pill/history), so rendering on every message would repeat it.
