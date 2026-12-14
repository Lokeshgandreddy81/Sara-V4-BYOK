import assert from "node:assert/strict";
import test from "node:test";
import { buildSwarmGraph } from "./swarmGraph.js";

const agent = (id: string, handoffFrom?: string[]) => ({
  id,
  name: `Agent ${id}`,
  status: "completed" as const,
  ...(handoffFrom ? { handoffFrom } : {}),
});

test("handoffs become edges and agents are layered by their deepest input", () => {
  const graph = buildSwarmGraph([
    agent("a", ["coordinator"]),
    agent("b"),
    agent("c", ["a", "b"]),
    agent("d", ["Agent c", "a"]),
  ]);
  assert.deepEqual(
    graph.nodes.map(({ id, layer, row }) => [id, layer, row]),
    [
      ["a", 0, 0],
      ["b", 0, 1],
      ["c", 1, 0],
      ["d", 2, 0],
    ]
  );
  assert.deepEqual(graph.edges, [
    { from: "a", to: "c" },
    { from: "b", to: "c" },
    { from: "c", to: "d" },
    { from: "a", to: "d" },
  ]);
  assert.equal(graph.layers, 3);
  assert.equal(graph.maxRows, 2);
});

test("cycles, self references and duplicates still give every agent a finite layer", () => {
  const graph = buildSwarmGraph([agent("x", ["y", "x", "y"]), agent("y", ["x"])]);
  assert.equal(graph.edges.length, 2);
  for (const node of graph.nodes) assert.ok(Number.isFinite(node.layer));
  assert.deepEqual(buildSwarmGraph([]), { nodes: [], edges: [], layers: 0, maxRows: 0 });
});
