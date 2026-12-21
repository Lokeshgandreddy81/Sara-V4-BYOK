import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

test("a saved plain-table fallback reopens as text and keeps its Retry action", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { ChatMessages } = await import("./ChatMessages.js");
  const fallback = "| Option | Detail |\n|---|---|\n| A | Plain fallback |";
  const markup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        {
          id: "fallback-message",
          role: "assistant",
          content: fallback,
          retryPayload: {
            prompt: "Compare A and B",
            model: "gemini-3.8-flash",
            effort: "Medium",
            attachments: [],
          },
        },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
    })
  );
  assert.match(markup, /Plain fallback/);
  assert.match(markup, /aria-label="Retry response"/);
});

test("an archived swarm shows the saved thought duration once", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { ChatMessages } = await import("./ChatMessages.js");
  const markup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        {
          id: "swarm-answer",
          role: "assistant",
          content: "Assessment complete.",
          thinkingTime: "15s",
          swarmState: {
            swarmId: "completed-run",
            goal: "Review the system",
            phase: "completed",
            agents: [
              {
                id: "architecture",
                name: "Architecture specialist",
                role: "Architecture",
                objective: "Review the architecture.",
                status: "completed",
              },
            ],
            messages: [],
            toolEvents: [],
          },
        },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
    })
  );

  assert.doesNotMatch(markup, /Thought for 15s/);
  assert.doesNotMatch(markup, /Thought for 0s/);
});

test("Branch action renders for completed non-error assistant responses when onForkFromMessage is provided", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { ChatMessages } = await import("./ChatMessages.js");

  const withForkMarkup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        {
          id: "assistant-ok",
          role: "assistant",
          content: "Here is a completed response.",
        },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
      onForkFromMessage: () => {},
    })
  );
  assert.match(withForkMarkup, /aria-label="More response actions"/);

  const forkingMarkup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        {
          id: "assistant-forking",
          role: "assistant",
          content: "Here is a completed response.",
        },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
      onForkFromMessage: () => {},
      forkingMessageId: "assistant-forking",
    })
  );
  assert.match(forkingMarkup, /aria-label="More response actions"/);
  assert.match(forkingMarkup, />Branching…</);

  const errorMarkup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        {
          id: "assistant-err",
          role: "assistant",
          content: "Partial failed response.",
          generationStatus: "error",
        },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
      onForkFromMessage: () => {},
    })
  );
  assert.doesNotMatch(errorMarkup, /More response actions/);

  const withoutHandlerMarkup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        {
          id: "assistant-no-handler",
          role: "assistant",
          content: "Completed response without fork callback.",
        },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
    })
  );
  assert.doesNotMatch(withoutHandlerMarkup, /More response actions/);
});

test("in-thread find props mark matched and active user and assistant rows", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { ChatMessages } = await import("./ChatMessages.js");

  const markup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        { id: "user-1", role: "user", content: "First needle question" },
        { id: "assistant-1", role: "assistant", content: "Unrelated answer" },
        { id: "assistant-2", role: "assistant", content: "Second needle answer" },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
      findMatchedMessageIds: new Set(["user-1", "assistant-2"]),
      activeFindMessageId: "assistant-2",
    })
  );

  assert.match(
    markup,
    /<div data-message-id="user-1" data-message-role="user" data-find-match="true" class="[^"]*ring-1 ring-neutral-200[^"]*"/
  );
  assert.doesNotMatch(markup, /<div data-message-id="user-1"[^>]*data-find-active="true"/);
  assert.doesNotMatch(markup, /<div data-message-id="assistant-1"[^>]*data-find-match="true"/);
  assert.match(
    markup,
    /<div data-message-id="assistant-2" data-message-role="assistant" data-find-match="true" data-find-active="true" class="[^"]*ring-2 ring-neutral-400\/80[^"]*"/
  );
});

test("ChatMessages renders compact execution trace timing, tool call count, and cached token breakdown", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { ChatMessages } = await import("./ChatMessages.js");

  const markup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        {
          id: "assistant-trace",
          role: "assistant",
          content: "Finished.\n```ts\nexport const ok = true;\n```",
          thinkingTime: "14s",
          executionTrace: { durationMs: 14_000, toolCallsCount: 3, stepsCount: 4 },
          usage: { inputTokens: 1200, cachedTokens: 640, outputTokens: 320, totalTokens: 1520 },
        },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
    })
  );

  assert.match(markup, /1\.2K in \(53% cached\) · 320 out · 1 output/);
  assert.doesNotMatch(markup, /Thought · 3 tool calls · 14s/);
});

test("ChatMessages renders OpenCode-style split hairline dividers and hover-reveal footer on older turns", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { ChatMessages } = await import("./ChatMessages.js");

  const markup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        {
          id: "a1",
          role: "assistant",
          content: "First answer.",
          model: "gemini-3.5-flash-lite",
          thinkingTime: "4s",
        },
        {
          id: "u2",
          role: "user",
          content: "Switch model and stop",
        },
        {
          id: "a2",
          role: "assistant",
          content: "Partial stopped answer.",
          model: "claude-opus-5.5",
          generationStatus: "stopped",
        },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
    })
  );

  assert.match(markup, /data-testid="chat-turn-model-divider"/);
  assert.match(markup, /Switched to /);
  assert.match(markup, /data-testid="chat-turn-interrupted-divider"/);
  assert.match(markup, /Interrupted/);
  assert.match(markup, /sm:opacity-0 sm:group-hover\/assistant:opacity-100/);
});

test("ChatMessages renders inline compaction started, failed, and checkpoint dividers", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { ChatMessages } = await import("./ChatMessages.js");

  const compactingMarkup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        { id: "u1", role: "user", content: "Hello" },
        { id: "a1", role: "assistant", content: "Hi there." },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
      isCompacting: true,
      onCancelCompaction: () => {},
    })
  );
  assert.match(compactingMarkup, /data-testid="chat-compaction-started-divider"/);
  assert.match(compactingMarkup, /Session compaction started/);
  assert.match(compactingMarkup, /Cancel/);

  const failedMarkup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        { id: "u1", role: "user", content: "Hello" },
        { id: "a1", role: "assistant", content: "Hi there." },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
      isCompacting: false,
      compactionStatus: "Could not compact this conversation.",
    })
  );
  assert.match(failedMarkup, /data-testid="chat-compaction-failed-divider"/);
  assert.match(failedMarkup, /Session compaction failed/);

  const checkpointMarkup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        { id: "u1", role: "user", content: "Hello", sequence: 1 },
        { id: "a1", role: "assistant", content: "Hi there.", sequence: 2 },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
      checkpoint: {
        summary: "Earlier discussion summary",
        coveredThroughSequence: 2,
        createdAt: 1_700_000_000_000,
      },
    })
  );
  assert.match(checkpointMarkup, /data-testid="conversation-checkpoint-divider"/);
  assert.match(checkpointMarkup, /Session compacted/);
});

test("completed assistant message does not permanently render model name in static footer markup while keeping thinking time", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { ChatMessages } = await import("./ChatMessages.js");
  const markup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        {
          id: "completed-assistant",
          role: "assistant",
          content: "Finished answer.",
          model: "gemini-3.5-flash-lite",
          thinkingTime: "14s",
        },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
    })
  );

  assert.doesNotMatch(markup, /Gemini 3\.5 Flash-Lite/);
  assert.doesNotMatch(markup, /tok\/s/);
});

test("sent user messages render inline visible Edit, Revert, and Copy controls without stacked-bubble overlap", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { ChatMessages } = await import("./ChatMessages.js");
  const markup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        { id: "u-first", role: "user", content: "First prompt" },
        { id: "a-first", role: "assistant", content: "Could you clarify?" },
        { id: "u-second", role: "user", content: "Clarification answers" },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
      onEditMessage: () => {},
      onRevertMessage: () => {},
    })
  );

  assert.equal(markup.match(/data-slot="user-message-actions"/g)?.length, 2);
  assert.equal(markup.match(/aria-label="Edit input"/g)?.length, 2);
  assert.equal(markup.match(/aria-label="Copy input"/g)?.length, 2);
  assert.equal(markup.match(/aria-label="More message actions"/g)?.length, 2);
  // Revert & Save to memory are tucked behind the labelled overflow menu rather than always bare.
  assert.doesNotMatch(markup, /aria-label="Revert turn into composer"/);
  assert.doesNotMatch(markup, /aria-label="Save to memory"/);
  assert.doesNotMatch(markup, /sm:opacity-0 sm:group-hover\/user-msg:opacity-100/);
  assert.doesNotMatch(markup, /sm:absolute sm:right-0 sm:top-full/);
  assert.doesNotMatch(markup, /-mt-3/);
});

test("ChatMessages never attaches InlineChaptersEntryCard to a mismatched PDF message", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { ChatMessages } = await import("./ChatMessages");

  const mismatchedMarkup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        {
          id: "u-pdf",
          role: "user",
          content: "Study this",
          attachments: [
            {
              id: "att-1",
              name: "07_Prompt_Engineering_Masterclass.pdf",
              size: 1024,
              mimeType: "application/pdf",
            },
          ],
        },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
      linkedDocument: {
        documentId: "16-prompt-chaining-mastery-bible-pdf",
        documentTitle: "16_Prompt_Chaining_Mastery_Bible.pdf",
        updatedAt: Date.now(),
      },
      onOpenChapters: () => {},
    })
  );
  assert.doesNotMatch(mismatchedMarkup, /inline-chapters-entry-card/);

  const matchedMarkup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        {
          id: "u-pdf-match",
          role: "user",
          content: "Study this",
          attachments: [
            {
              id: "att-2",
              name: "07_Prompt_Engineering_Masterclass.pdf",
              size: 1024,
              mimeType: "application/pdf",
            },
          ],
        },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
      linkedDocument: {
        documentId: "a".repeat(64),
        documentTitle: "07_Prompt_Engineering_Masterclass.pdf",
        updatedAt: Date.now(),
      },
      onOpenChapters: () => {},
    })
  );
  assert.match(matchedMarkup, /inline-chapters-entry-card/);
});

test("ChatMessages renders compact clickable inline PDF page citation chips when onOpenPageInChapters is set", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { ChatMessages } = await import("./ChatMessages");

  const markup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        {
          id: "a-cited",
          role: "assistant",
          content: "Evaluation harnesses prevent silent regressions.",
          sources: [
            { title: "Prompt_V4.pdf · p. 14", snippet: "Evaluation harnesses..." },
            { title: "Prompt_V4.pdf · p. 3", snippet: "Modality..." },
            { title: "Prompt_V4.pdf · p. 14", snippet: "Duplicate page deduped" },
            { title: "Example", url: "https://example.com" },
          ],
        },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
      onOpenPageInChapters: () => {},
    })
  );

  assert.match(markup, /data-testid="inline-page-citations"/);
  assert.match(markup, /data-testid="inline-cite-page-3"/);
  assert.match(markup, /data-testid="inline-cite-page-14"/);
  assert.equal(markup.match(/data-testid="inline-cite-page-14"/g)?.length, 1);

  const withoutHandler = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        {
          id: "a-cited-no-handler",
          role: "assistant",
          content: "Evaluation harnesses prevent silent regressions.",
          sources: [{ title: "Prompt_V4.pdf · p. 14", snippet: "Evaluation harnesses..." }],
        },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
    })
  );
  assert.doesNotMatch(withoutHandler, /inline-page-citations/);
});

test("ChatMessages collapses consecutive unanswered user prompts even when wording differs", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { ChatMessages } = await import("./ChatMessages.js");
  const markup = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        { id: "u-1", role: "user", content: "explain in multistep what is cpu scheduling ?" },
        { id: "u-2", role: "user", content: "tell me about cpu scheduling" },
        { id: "u-3", role: "user", content: "tell me about cpu scheduling" },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
    })
  );

  assert.equal(markup.match(/data-message-role="user"/g)?.length, 1);
  assert.doesNotMatch(markup, /explain in multistep what is cpu scheduling/);
  assert.match(markup, /tell me about cpu scheduling/);
});

test("ChatMessages renders Refine prompt trigger only on completed non-error assistant replies with an originating user prompt", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { ChatMessages } = await import("./ChatMessages.js");

  const withOriginatingUser = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        { id: "u-1", role: "user", content: "Summarize Q4 metrics in 3 bullets" },
        { id: "a-1", role: "assistant", content: "Here is a 5-paragraph essay on Q4..." },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
      onRefinePromptFromMiss: () => {},
    })
  );
  assert.match(withOriginatingUser, /aria-label="More response actions"/);
  assert.doesNotMatch(withOriginatingUser, /data-testid="chat-refine-from-miss-trigger"/);

  const errorAssistant = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [
        { id: "u-1", role: "user", content: "Summarize Q4 metrics" },
        {
          id: "a-err",
          role: "assistant",
          content: "Error output",
          generationStatus: "error",
        },
      ],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
      onRefinePromptFromMiss: () => {},
    })
  );
  assert.doesNotMatch(errorAssistant, /chat-refine-from-miss-trigger/);

  const orphanAssistant = renderToStaticMarkup(
    createElement(ChatMessages, {
      messages: [{ id: "a-orphan", role: "assistant", content: "Welcome message" }],
      isThinking: false,
      isResponding: false,
      thinkingElapsedSeconds: 0,
      onRefinePromptFromMiss: () => {},
    })
  );
  assert.doesNotMatch(orphanAssistant, /chat-refine-from-miss-trigger/);
});
