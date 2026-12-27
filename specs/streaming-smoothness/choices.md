# Streaming smoothness and answer accuracy: triage and choices

Findings are from the [audit](../../docs/audits/2026-12-25-streaming-smoothness.md).

## Triage

| Finding                         | Verdict                 | Decision                                                                                                                                                                                        |
| ------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F-ACC-01, F-ACC-05              | **ACT NOW (P0)**        | OpenAI tool turns use the Responses API, unstored, with the model's own items sent back unchanged.                                                                                              |
| F-ACC-02                        | **ACT NOW (P1)**        | The chosen effort reaches every provider that has a reviewed effort control.                                                                                                                    |
| F-ACC-03                        | **ACT NOW (P0)**        | DeepSeek always gets the reasoning field, empty when there is nothing to send.                                                                                                                  |
| F-ACC-04                        | **ACT NOW (P0)**        | Argon chats move to Gemini 4 Carbon. The Flint entry points to v1.1.                                                                                                                            |
| F-ACC-06                        | **ACT NOW (P1)**        | The inline Markdown parser handles prices, nesting, escapes and links.                                                                                                                          |
| F-SMO-01 to F-SMO-04            | **ACT NOW (P1)**        | Adaptive reveal, stable message and block identity, eased scroll following, memoized code lines.                                                                                                |
| F-ACC-07                        | **SCALE-GATED (DEFER)** | Newer Claude models reject replayed thinking when earlier history has changed, and Sara compacts history. Trigger: compaction becomes append-only, or Anthropic's mismatch setting leaves beta. |
| F-TOOL-01 to F-TOOL-08          | **ACT NOW (P0/P1)**     | One shared list pattern, unfinished Markdown completed or held back, worded steps placed in the text where they happened.                                                                       |
| OpenAI reasoning summaries      | **ACT NOW (P1)**        | Was deferred because a key without organization verification could be refused. Sara now retries without the option and remembers the refusal for six hours.                                     |
| Responses API for xAI           | **SCALE-GATED (DEFER)** | Chat Completions works. Trigger: xAI limits tools or effort to Responses.                                                                                                                       |
| A streaming or Markdown library | **REJECT**              | The existing renderer reached the measured result without a new dependency.                                                                                                                     |
| Fixed-delay pacing              | **REJECT**              | It causes F-SMO-01.                                                                                                                                                                             |

## Choices worth knowing

1. **Which OpenAI models use Responses.** All models on OpenAI's own host. Behind a proxy, only GPT-5.3 and later, because many proxies implement only Chat Completions.
2. **Reasoning gets a larger output budget at higher effort.** Thinking counts against the output limit, so High, Extra and Max get more room. OpenRouter keeps the old budget because it refuses requests that the account's credit could not cover.
3. **Helper agents and the Teamwork lead keep provider defaults.** One chosen effort would otherwise multiply across every agent's bill.
4. **Reading and pacing.** Text trails arrival by about 300 ms. That hides gaps shorter than the trail. Longer provider pauses still show.
5. **Users who turn pacing off, or prefer reduced motion, see text the moment it arrives.**
6. **Thinking is asked for only where the model already thinks.** Claude 4.6 to 4.8 think only when told to, which costs more, so Sara leaves them alone.
7. **Study modes say that Sara is thinking, not what.** The text could give away the answer to a quiz, exercise or flashcard.
8. **Steps are saved with the message,** up to 60 steps and 6,000 characters per thought. Longer thoughts are cut, not the answer.
9. **A tool's data is hidden unless someone decided how to show it.** Only commands with their output, web results and a short subject such as a file name or search are shown. An unknown tool gets a readable name and nothing else.
10. **A step never splits a paragraph or code block.** It moves to the start of the one it interrupted.
11. **A tool call written as text runs only if the tool was offered and the turn made no proper call.**
12. **Any upward movement stops following, even close to the bottom.** Being near the bottom used to count as following, so small scrolls and jumps to an earlier message were pulled back down. Returning to the bottom starts following again.
13. **Line breaks in the middle of sentences are taken out of thoughts.** Some providers add one after every few words, seen with a free Nemotron model on 2026-12-27. The app puts the sentences back together when it shows them, so saved chats read well too. Paragraphs, titles, lists, code and breaks that look intended stay.
14. **An opened step is shown whole and does not hide the answer.** Finished answers fold at 320 pixels, and an opened thought used to count toward that. It was cut off, and a short answer below it disappeared behind "Show more".
