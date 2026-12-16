import test from "node:test";
import assert from "node:assert/strict";
import { splitUnclosedInlineMath } from "./inlineMath";

test("streaming inline math separates an unfinished equation from readable prose", () => {
  assert.deepEqual(splitUnclosedInlineMath("Use this result: \\(x^2 +"), {
    prefix: "Use this result: ",
    expression: "x^2 +",
  });
});

test("complete equations and inline code are not treated as unfinished math", () => {
  assert.equal(splitUnclosedInlineMath("Result: \\(x^2\\)"), null);
  assert.equal(splitUnclosedInlineMath("Example: `\\(x^2`"), null);
});

test("streaming single-dollar inline math separates unfinished expressions without matching currency", () => {
  assert.deepEqual(splitUnclosedInlineMath("Compute $x^2 + \\frac{1}{2"), {
    prefix: "Compute ",
    expression: "x^2 + \\frac{1}{2",
  });
  assert.equal(splitUnclosedInlineMath("Closed $x^2 + 1$ done"), null);
  assert.equal(splitUnclosedInlineMath("It costs $50 today"), null);
  assert.equal(splitUnclosedInlineMath("Escaped \\$x^2"), null);
  assert.equal(splitUnclosedInlineMath("Code `$x^2`"), null);
});
