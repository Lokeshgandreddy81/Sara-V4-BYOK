import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { ChatConversation } from "../components/chatTypes";
import {
  addStroke,
  captureDrawing,
  createDrawingState,
  isDrawingPending,
  markSubmissionAccepted,
} from "../components/drawing-pad/drawingState";
import {
  filterPersistableDrawSheets,
  hydrateConversationWithSideLink,
  loadPersistedLearningState,
  resolveConversationSideLink,
  savePersistedLearningState,
} from "./learningPersistence";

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

describe("learningPersistence", () => {
  beforeEach(() => {
    const localStorage = createMemoryStorage();
    Object.defineProperty(globalThis, "window", {
      value: { localStorage },
      configurable: true,
      writable: true,
    });
  });

  it("persists unsent /draw sheets, /side links, and delivered counts scoped per account", () => {
    const unsent = addStroke(createDrawingState({ color: "#2563eb", backgroundColor: "#12161f" }), {
      tool: "pen",
      color: "#2563eb",
      points: [
        { x: 10, y: 12, pressure: 0.5 },
        { x: 40, y: 45, pressure: 0.6 },
      ],
    });
    const sentBase = addStroke(createDrawingState(), {
      tool: "pen",
      points: [{ x: 5, y: 5, pressure: 0.5 }],
    });
    const alreadySent = markSubmissionAccepted(sentBase, captureDrawing(sentBase));
    const empty = createDrawingState();

    savePersistedLearningState("user-a", {
      drawSheets: {
        "conv-1": unsent,
        "conv-sent": alreadySent,
        "conv-empty": empty,
      },
      sideLinks: {
        "side-1": { sideParentId: "conv-1", sideParentMessageCount: 4 },
      },
      deliveredSideMessages: {
        "side-1": 2,
      },
    });

    savePersistedLearningState("user-b", {
      drawSheets: {},
      sideLinks: {
        "side-b": { sideParentId: "conv-b", sideParentMessageCount: 1 },
      },
      deliveredSideMessages: {
        "side-b": 0,
      },
    });

    const loadedA = loadPersistedLearningState("user-a");
    assert.ok(loadedA.drawSheets["conv-1"]);
    assert.equal(loadedA.drawSheets["conv-1"]!.backgroundColor, "#12161f");
    assert.equal(loadedA.drawSheets["conv-1"]!.strokes.length, 1);
    assert.equal(isDrawingPending(loadedA.drawSheets["conv-1"]!), true);
    assert.equal(loadedA.drawSheets["conv-sent"], undefined);
    assert.equal(loadedA.drawSheets["conv-empty"], undefined);
    assert.deepEqual(loadedA.sideLinks, {
      "side-1": { sideParentId: "conv-1", sideParentMessageCount: 4 },
    });
    assert.deepEqual(loadedA.deliveredSideMessages, { "side-1": 2 });

    const loadedB = loadPersistedLearningState("user-b");
    assert.deepEqual(loadedB.drawSheets, {});
    assert.deepEqual(loadedB.sideLinks, {
      "side-b": { sideParentId: "conv-b", sideParentMessageCount: 1 },
    });
    assert.deepEqual(loadedB.deliveredSideMessages, { "side-b": 0 });
  });

  it("drops corrupted entries and restores side links onto hydrated conversations", () => {
    window.localStorage.setItem(
      "sara.chat.learningState.v1:guest",
      JSON.stringify({
        drawSheets: {
          bad: { strokes: "not-an-array" },
          empty: { strokes: [] },
        },
        sideLinks: {
          ok: { sideParentId: "lesson-1", sideParentMessageCount: 3.9 },
          bad: { sideParentId: "", sideParentMessageCount: -1 },
        },
        deliveredSideMessages: {
          ok: 2,
          bad: -4,
        },
      })
    );

    const loaded = loadPersistedLearningState(null);
    assert.deepEqual(loaded.drawSheets, {});
    assert.deepEqual(loaded.sideLinks, {
      ok: { sideParentId: "lesson-1", sideParentMessageCount: 3 },
    });
    assert.deepEqual(loaded.deliveredSideMessages, { ok: 2 });

    const conv: ChatConversation = {
      id: "ok",
      title: "/side: what is O(n)?",
      messages: [],
      lastUpdated: "2026-12-18T00:00:00.000Z",
    };
    assert.deepEqual(resolveConversationSideLink(conv, loaded.sideLinks), {
      sideParentId: "lesson-1",
      sideParentMessageCount: 3,
    });
    const hydrated = hydrateConversationWithSideLink(conv, loaded.sideLinks);
    assert.equal(hydrated.sideParentId, "lesson-1");
    assert.equal(hydrated.sideParentMessageCount, 3);
    assert.equal(hydrated.isSideQuestion, true);
  });

  it("filterPersistableDrawSheets only retains pending sheets", () => {
    const pending = addStroke(createDrawingState(), {
      tool: "pen",
      points: [{ x: 1, y: 2, pressure: 0.5 }],
    });
    const result = filterPersistableDrawSheets({
      "conv-pending": pending,
      "conv-empty": createDrawingState(),
    });
    assert.deepEqual(Object.keys(result), ["conv-pending"]);
  });
});
