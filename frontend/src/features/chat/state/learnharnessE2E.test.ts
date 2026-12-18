import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChatConversation, ChatMessage } from "../components/chatTypes";
import {
  DARK_CANVAS_BACKGROUND,
  DARK_DRAWING_COLOR_SWATCHES,
  DrawingPadCard,
} from "../components/drawing-pad/DrawingPadCard";
import {
  addStroke,
  captureDrawing,
  createDrawingState,
  exportToSvg,
  isDrawingPending,
  setCanvasSurface,
} from "../components/drawing-pad/drawingState";
import { RichCodeBlockCard } from "../components/rich-code-blocks/RichCodeBlockCard";
import {
  renderableRichLanguage,
  richSourceProblem,
} from "../components/rich-code-blocks/richRenderers";
import { sanitizeSvgMarkup } from "../components/rich-code-blocks/svgSanitizer";
import { PracticeProblemCard } from "../components/teaching-practice/PracticeProblemCard";
import { afterDrawingSent, isOpenDrawCommand } from "./drawingSubmission";
import {
  hydrateConversationWithSideLink,
  loadPersistedLearningState,
  savePersistedLearningState,
} from "./learningPersistence";
import {
  collectSideExchanges,
  lessonMessagesForSideThread,
  parseSideCommand,
} from "./sideQuestions";
import { shouldShowNextPracticeProblemMorph } from "./teachingPracticeMessage";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe("LearnHarness frontend E2E wiring", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "window", {
      value: { localStorage: createMemoryStorage() },
      configurable: true,
      writable: true,
    });
  });

  it("wires /practice follow-up attempts and Next problem composer morph", () => {
    const activeHtml = renderToStaticMarkup(
      React.createElement(PracticeProblemCard, {
        card: {
          kind: "problem",
          id: "prob-e2e-1",
          statement: "Compute the time complexity of merge sort.",
          mode: "recall",
        },
        onSubmitAttempt: () => undefined,
      })
    );
    assert.ok(activeHtml.includes('data-testid="practice-attempt-input"'));
    assert.ok(activeHtml.includes('data-testid="practice-submit-attempt-button"'));

    const pausedMetadata = {
      mode: "practice" as const,
      hasOpenQuestion: false,
      concludePaused: true,
    };
    assert.equal(
      shouldShowNextPracticeProblemMorph({
        isThinking: false,
        isSendDisabled: false,
        hasChapterContext: false,
        hasOtherLearningMode: false,
        teachingPracticeMetadata: pausedMetadata,
        hasNextPracticeProblemHandler: true,
        draftText: "",
        attachmentCount: 0,
        quoteCount: 0,
      }),
      true
    );
    assert.equal(
      shouldShowNextPracticeProblemMorph({
        isThinking: false,
        isSendDisabled: false,
        hasChapterContext: false,
        hasOtherLearningMode: false,
        teachingPracticeMetadata: pausedMetadata,
        hasNextPracticeProblemHandler: true,
        draftText: "Why does merge sort need O(n) extra space?",
        attachmentCount: 0,
        quoteCount: 0,
      }),
      false
    );
  });

  it("wires /draw dark-theme canvas, SVG export, reload persistence, and post-send lifecycle", () => {
    assert.equal(isOpenDrawCommand("/draw"), true);

    let sheet = setCanvasSurface(
      createDrawingState(),
      DARK_CANVAS_BACKGROUND,
      DARK_DRAWING_COLOR_SWATCHES[0]
    );
    sheet = addStroke(sheet, {
      tool: "pen",
      color: DARK_DRAWING_COLOR_SWATCHES[0],
      points: [
        { x: 10, y: 10, pressure: 0.5 },
        { x: 80, y: 40, pressure: 0.7 },
      ],
    });

    const cardHtml = renderToStaticMarkup(React.createElement(DrawingPadCard, { state: sheet }));
    assert.ok(cardHtml.includes('data-canvas-theme="dark"'));

    const svg = exportToSvg(sheet);
    assert.ok(svg && svg.includes(`fill="${DARK_CANVAS_BACKGROUND}"`));
    assert.ok(svg.includes(`stroke="${DARK_DRAWING_COLOR_SWATCHES[0]}"`));

    // Persist unsent sheet across simulated reload
    savePersistedLearningState("acct-1", {
      drawSheets: { "lesson-1": sheet },
      sideLinks: {},
      deliveredSideMessages: {},
    });
    const reloaded = loadPersistedLearningState("acct-1").drawSheets["lesson-1"];
    assert.ok(reloaded);
    assert.equal(isDrawingPending(reloaded), true);

    // Practice keeps board without resending; teaching clears sheet
    const practiceAfter = afterDrawingSent(reloaded, captureDrawing(reloaded), "practice");
    assert.equal(isDrawingPending(practiceAfter), false);
    assert.equal(practiceAfter.hasInk, true);

    const teachingAfter = afterDrawingSent(reloaded, captureDrawing(reloaded), "other");
    assert.equal(teachingAfter.hasInk, false);
  });

  it("wires /side lesson copy, reload-persisted side links, and single-delivery exchange collection", () => {
    assert.deepEqual(parseSideCommand("/side What is a red-black tree?"), {
      question: "What is a red-black tree?",
    });

    const lessonMessages: ChatMessage[] = [
      { id: "m1", role: "user", content: "/teaching Balanced Trees" },
      {
        id: "m2",
        role: "assistant",
        content: "Let's check your baseline.",
        teachingPractice: {
          mode: "teaching",
          phase: "prober",
          concludePaused: false,
        },
      },
    ];
    const copied = lessonMessagesForSideThread(lessonMessages);
    assert.equal(copied.length, 2);
    assert.equal(copied[1]?.teachingPractice, undefined);

    savePersistedLearningState("acct-1", {
      drawSheets: {},
      sideLinks: { "side-1": { sideParentId: "lesson-1", sideParentMessageCount: 2 } },
      deliveredSideMessages: {},
    });
    const persisted = loadPersistedLearningState("acct-1");

    const rawReloadedSide: ChatConversation = {
      id: "side-1",
      title: "/side: What is a red-black tree?",
      lastUpdated: "2026-12-18T00:00:00.000Z",
      messages: [
        ...copied,
        { id: "s1", role: "user", content: "What is a red-black tree?" },
        { id: "s2", role: "assistant", content: "A self-balancing BST with color invariants." },
      ],
    };
    const hydrated = hydrateConversationWithSideLink(rawReloadedSide, persisted.sideLinks);
    assert.equal(hydrated.sideParentId, "lesson-1");

    const firstPass = collectSideExchanges([hydrated], persisted.deliveredSideMessages);
    assert.equal(firstPass.exchanges.length, 1);
    assert.equal(firstPass.exchanges[0]?.question, "What is a red-black tree?");

    // Second pass with saved delivered counts does not duplicate
    const secondPass = collectSideExchanges([hydrated], firstPass.delivered);
    assert.equal(secondPass.exchanges.length, 0);
  });

  it("wires rich code blocks for smiles and abc while keeping tikz as code with SVG sanitization", () => {
    assert.equal(renderableRichLanguage("smiles"), "smiles");
    assert.equal(renderableRichLanguage("abc"), "abc");
    assert.equal(renderableRichLanguage("tikz"), null);

    assert.equal(richSourceProblem("smiles", "CCO"), null);
    assert.ok(richSourceProblem("smiles", "CCO.O"));
    assert.equal(richSourceProblem("abc", "X:1\nM:4/4\nL:1/8\nK:C\nCDEF|"), null);
    assert.ok(richSourceProblem("abc", "CDEF|"));

    const sanitized = sanitizeSvgMarkup(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><script>alert(1)</script><path d="M0 0 L10 10" stroke="#000000" onclick="evil()"/></svg>',
      { label: "Ethanol", language: "smiles" }
    );
    assert.equal(sanitized.strippedElements, 1);
    assert.ok(!sanitized.svg.includes("<script"));
    assert.ok(!sanitized.svg.includes("onclick"));

    const cardHtml = renderToStaticMarkup(
      React.createElement(RichCodeBlockCard, {
        kind: "svg",
        language: "smiles",
        label: "Chemical structure",
        source: "CCO",
        renderedSvg: sanitized.svg,
      })
    );
    assert.ok(cardHtml.includes('data-testid="rich-code-block-preview"'));
    assert.ok(cardHtml.includes("Chemical structure"));
  });
});
