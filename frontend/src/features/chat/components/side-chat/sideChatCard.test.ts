import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SideChatMetadata } from "@charan-interiors/contracts";
import { SideChatCard } from "./SideChatCard.tsx";

const SAMPLE_METADATA: SideChatMetadata = {
  mode: "side",
  threadId: "side_msg_10",
  originMode: "practice",
  question: "What does overlapping subproblem mean?",
  redactedHiddenSolutions: true,
  projectedMessageCount: 5,
  anchorMessageId: "msg_10",
  anchorPassage: "Dynamic programming reuses solutions to overlapping subproblems.",
  turns: [
    {
      id: "u1",
      role: "user",
      text: "What does overlapping subproblem mean?",
      at: "2026-12-17T14:00:00.000Z",
    },
    {
      id: "a1",
      role: "assistant",
      text: "It means the same smaller subproblem is solved repeatedly.",
      status: "complete",
      at: "2026-12-17T14:00:01.000Z",
    },
  ],
};

describe("SideChatCard", () => {
  it("renders collapsed by default with origin pill, spoiler-free badge, and turn count", () => {
    const html = renderToStaticMarkup(
      React.createElement(SideChatCard, { metadata: SAMPLE_METADATA })
    );

    assert.ok(html.includes('data-testid="side-chat-card"'));
    assert.ok(html.includes('data-origin-mode="practice"'));
    assert.ok(html.includes('data-redacted="true"'));
    assert.ok(html.includes('aria-expanded="false"'));
    assert.ok(html.includes("What does overlapping subproblem mean?"));
    assert.ok(html.includes("/practice"));
    assert.ok(html.includes("Spoiler-free"));
    assert.ok(html.includes("2 turns"));
    // Body stays collapsed by default
    assert.ok(!html.includes("the same smaller subproblem is solved repeatedly."));
  });

  it("renders anchor passage and turns when defaultOpen is true", () => {
    const html = renderToStaticMarkup(
      React.createElement(SideChatCard, {
        metadata: SAMPLE_METADATA,
        defaultOpen: true,
      })
    );

    assert.ok(html.includes('aria-expanded="true"'));
    assert.ok(
      html.includes("Dynamic programming reuses solutions to overlapping subproblems.")
    );
    assert.ok(html.includes("the same smaller subproblem is solved repeatedly."));
    assert.ok(html.includes('data-role="user"'));
    assert.ok(html.includes('data-role="assistant"'));
  });

  it("hides Spoiler-free badge when no hidden solutions were redacted", () => {
    const html = renderToStaticMarkup(
      React.createElement(SideChatCard, {
        metadata: {
          mode: "side",
          threadId: "side_msg_11",
          originMode: "default",
          question: "Quick terminology check?",
          redactedHiddenSolutions: false,
          projectedMessageCount: 1,
        },
        defaultOpen: true,
      })
    );

    assert.ok(html.includes('data-redacted="false"'));
    assert.ok(!html.includes("Spoiler-free"));
    assert.ok(html.includes("0 turns"));
    assert.ok(html.includes("without modifying active session state."));
  });
});
