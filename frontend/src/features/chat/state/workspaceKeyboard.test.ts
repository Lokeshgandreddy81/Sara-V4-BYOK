import assert from "node:assert/strict";
import test from "node:test";
import { moveFocusInContainer, nextGraphNodeId, nextLinearIndex } from "./workspaceKeyboard";
import type { SwarmGraphNode } from "./swarmGraph";

test("nextLinearIndex handles horizontal, vertical, Home/End, wrapping, and empty lists", () => {
  assert.equal(nextLinearIndex(0, 0, "ArrowDown", "vertical"), null);
  assert.equal(nextLinearIndex(0, 3, "Enter", "vertical"), null);
  assert.equal(nextLinearIndex(0, 3, "ArrowRight", "vertical"), null);
  assert.equal(nextLinearIndex(0, 3, "ArrowDown", "horizontal"), null);

  assert.equal(nextLinearIndex(0, 3, "ArrowDown", "vertical"), 1);
  assert.equal(nextLinearIndex(2, 3, "ArrowDown", "vertical"), 0);
  assert.equal(nextLinearIndex(0, 3, "ArrowUp", "vertical"), 2);
  assert.equal(nextLinearIndex(1, 3, "Home", "vertical"), 0);
  assert.equal(nextLinearIndex(1, 3, "End", "vertical"), 2);

  assert.equal(nextLinearIndex(0, 4, "ArrowRight", "horizontal"), 1);
  assert.equal(nextLinearIndex(0, 4, "ArrowLeft", "horizontal"), 3);
  assert.equal(nextLinearIndex(-1, 4, "ArrowRight", "horizontal"), 0);
  assert.equal(nextLinearIndex(-1, 4, "ArrowLeft", "horizontal"), 3);

  assert.equal(nextLinearIndex(1, 3, "ArrowRight", "both"), 2);
  assert.equal(nextLinearIndex(1, 3, "ArrowUp", "both"), 0);
});

function makeNode(id: string, layer: number, row: number): SwarmGraphNode {
  return {
    id,
    name: id,
    status: "completed",
    layer,
    row,
  };
}

test("nextGraphNodeId navigates 2D graph layers and rows", () => {
  const nodes: SwarmGraphNode[] = [
    makeNode("plan", 0, 0),
    makeNode("impl-a", 1, 0),
    makeNode("impl-b", 1, 1),
    makeNode("impl-c", 1, 2),
    makeNode("review", 2, 1),
  ];

  assert.equal(nextGraphNodeId([], "plan", "ArrowRight"), null);
  assert.equal(nextGraphNodeId(nodes, "impl-b", "Home"), "plan");
  assert.equal(nextGraphNodeId(nodes, "plan", "End"), "review");

  // Vertical within layer 1 wraps around
  assert.equal(nextGraphNodeId(nodes, "impl-a", "ArrowDown"), "impl-b");
  assert.equal(nextGraphNodeId(nodes, "impl-c", "ArrowDown"), "impl-a");
  assert.equal(nextGraphNodeId(nodes, "impl-a", "ArrowUp"), "impl-c");

  // Horizontal across layers picks closest row and wraps across layers
  assert.equal(nextGraphNodeId(nodes, "plan", "ArrowRight"), "impl-a");
  assert.equal(nextGraphNodeId(nodes, "impl-c", "ArrowRight"), "review");
  assert.equal(nextGraphNodeId(nodes, "review", "ArrowRight"), "plan");
  assert.equal(nextGraphNodeId(nodes, "review", "ArrowLeft"), "impl-b");
  assert.equal(nextGraphNodeId(nodes, "plan", "ArrowLeft"), "review");

  // Unknown currentId falls back to first or last
  assert.equal(nextGraphNodeId(nodes, "missing", "ArrowRight"), "plan");
  assert.equal(nextGraphNodeId(nodes, "missing", "ArrowLeft"), "review");
});

test("moveFocusInContainer skips disabled elements, prevents default, and focuses target", () => {
  const focused: string[] = [];
  const makeEl = (id: string, disabled = false) =>
    ({
      id,
      hasAttribute: (attr: string) => disabled && attr === "disabled",
      contains: (other: unknown) => other === elMap.get(id),
      focus: () => focused.push(id),
    }) as unknown as HTMLElement;

  const el0 = makeEl("row-0");
  const el1 = makeEl("row-1", true);
  const el2 = makeEl("row-2");
  const elMap = new Map<string, HTMLElement>([
    ["row-0", el0],
    ["row-1", el1],
    ["row-2", el2],
  ]);

  const container = {
    querySelectorAll: () => [el0, el1, el2],
  } as unknown as HTMLElement;

  let prevented = false;
  const moved = moveFocusInContainer(
    container,
    "[data-row]",
    {
      key: "ArrowDown",
      preventDefault: () => {
        prevented = true;
      },
    },
    "vertical",
    el0
  );

  assert.equal(moved, true);
  assert.equal(prevented, true);
  assert.deepEqual(focused, ["row-2"]);

  assert.equal(
    moveFocusInContainer(
      null,
      "[data-row]",
      { key: "ArrowDown", preventDefault: () => undefined },
      "vertical",
      el0
    ),
    false
  );
  assert.equal(
    moveFocusInContainer(
      container,
      "[data-row]",
      { key: "Tab", preventDefault: () => undefined },
      "vertical",
      el0
    ),
    false
  );
});
