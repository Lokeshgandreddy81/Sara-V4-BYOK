# Streaming smoothness and answer accuracy

Streamed answers should appear evenly, stay in place when they finish, show thinking and tool use in plain words, and come from a request the provider accepts.

- Audit: [2026-12-25-streaming-smoothness.md](../../docs/audits/2026-12-25-streaming-smoothness.md)
- Verdicts and decisions: [choices.md](choices.md)

## Tasks

| Task                           | Findings                          | Write scope                                               | Done when                                                                                        |
| ------------------------------ | --------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| T1 OpenAI Responses adapter    | F-ACC-01, F-ACC-05                | `backend/src/domains/chat/providers/`                     | Tool turns stream, replay their items and classify failures                                      |
| T2 Effort in tool turns        | F-ACC-02                          | `backend/src/domains/chat/`                               | Each provider receives the chosen effort in its own terms                                        |
| T3 DeepSeek history            | F-ACC-03                          | `openAiCompatibleSwarmToolAdapter.ts`                     | Every earlier answer carries the field                                                           |
| T4 Retired models              | F-ACC-04                          | `packages/contracts/src/types/models.ts`                  | Saved chats resolve to a live model                                                              |
| T5 Inline Markdown             | F-ACC-06                          | `inlineMarkdown.tsx`, `inlineMath.ts`                     | Prices, nesting and links display correctly                                                      |
| T6 Paced reveal and scrolling  | F-SMO-01 to F-SMO-04              | `frontend/src/features/chat/`                             | Standstills and jumps drop in the measurements, and nothing is rebuilt on completion             |
| T7 Readable thinking and tools | F-TOOL-03 to F-TOOL-05, F-TOOL-07 | `backend/src/domains/chat/`, `packages/contracts/`        | Thoughts stream as steps, and no raw input, output or markup leaves the server                   |
| T8 Steps inside the answer     | F-TOOL-06                         | `frontend/src/features/chat/`                             | Steps appear in order, fold when done and survive a reload                                       |
| T9 Unfinished Markdown         | F-TOOL-01, F-TOOL-02, F-TOOL-08   | `streamingMarkdown.ts`, `markdownList.ts`, `pacedText.ts` | A sample answer cut off at every character renders, shows no raw markup and only grows           |
| T10 Thoughts that read well    | Choices 13 and 14                 | `thoughtLines.ts`, `ThoughtText.tsx`, `ChatMessages.tsx`  | A thought that arrives a few words per line reads as sentences, and an opened one is shown whole |

## Invariants

- Whatever decides that a line is a list item also reads it, so no text can hang the page.
- Internal tool names, JSON and provider markup are never shown.

- A tool call that was cut off never runs.
- Text the user has seen is not removed by a dropped connection.
- Scrolling up during an answer stops the page from following it.
- No provider receives an effort level it does not accept.

## Known issues

- Not yet tried with live provider keys.
- The message rail spec in `multi-chat-concurrency` fails now and then in WebKit, with or without this work. It passes in Chromium.
- Pauses longer than the reveal's trail are still visible.
- A closing `</think>` without an opening one is shown as text.
- Footnotes (`[^1]`) and `__bold__` are shown as written.
- Claude's thinking is not carried between tool calls (F-ACC-07).
- While a thought with a title is being written, the title shows twice: in the line above and at the top of the thought.
- List items in a thought have no hanging indent, so a second line starts below the bullet.
- "Show more" sits slightly to the right of the text above it.
