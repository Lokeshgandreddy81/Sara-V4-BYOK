# LearnHarness parity: choices

## `/notes` and `/draw` are client actions, not model modes

LearnHarness Session Notes and Drawing Pad never call the model: notes are the learner's own document, and drawings ride along with the learner's next submission. Sara had ported both as model tool modes (`sessionNotesTools`, `pose_drawing_exercise`/`submit_drawing`). Typing `/notes` or `/draw` now opens the panel in the browser and sends nothing. The backend tool modes stay in the code but are no longer reachable from the composer; removing them is a follow-up.

## Drawing Pad differences from LearnHarness (accepted for now)

- The exported image contains the ink only, not the rendered question behind it: the model already has the question in the transcript.
- The canvas is light with dark ink in both themes; no ink-colour or image-scale settings (fixed 50%).
- Sheets live in page memory per conversation, as in LearnHarness: a reload loses unsent ink.
- A message queued while a reply is still streaming does not carry the drawing; the next direct send does.

## `/side` reuses Sara's `/btw` side pane

LearnHarness anchors one side thread per explanation in a floating companion. Sara already had a side-question pane (`/btw`), so `/side` opens that pane; on a lesson it switches to the LearnHarness side-chat rules. Differences, accepted for now:

- A thread is opened per question or selection, not anchored to a paragraph block.
- Earlier exchanges in the same side thread reach the side model inside the `<lesson>` document rather than as separate turns.
- The link from a side thread to its lesson and the "already delivered" counts live in page memory: after a reload, side threads stop reaching the teacher.
- The old inline `/side` model mode is no longer reachable from the composer.
