import assert from "node:assert/strict";
import test from "node:test";
import { createDoomLoopGuard } from "./doomLoopGuard.js";

const runTests = { command: "npm test" };

test("the same command may run again after a file was changed", () => {
  const guard = createDoomLoopGuard();
  for (let round = 0; round < 6; round += 1) {
    assert.equal(guard.checkBeforeExecute("Bash", runTests).blocked, false, `round ${round}`);
    guard.recordResult("Bash", runTests, true);
    guard.recordResult("Edit", { path: "a.ts", oldString: `${round}`, newString: "x" }, false);
  }
});

test("without a change, or when the change failed, repeating is still stopped", () => {
  const guard = createDoomLoopGuard();
  for (let round = 0; round < 2; round += 1) {
    guard.recordResult("Bash", runTests, true);
    guard.recordResult("Edit", { path: "a.ts", oldString: `${round}`, newString: "x" }, true);
  }
  assert.equal(guard.checkBeforeExecute("Bash", runTests).blocked, true);
});

test("a change that is made again and again is stopped", () => {
  const guard = createDoomLoopGuard();
  const [there, back] = [
    { path: "a", content: "1" },
    { path: "a", content: "2" },
  ];
  for (let round = 0; round < 3; round += 1) {
    guard.recordResult("Write", there, false);
    guard.recordResult("Write", back, false);
  }
  assert.equal(guard.checkBeforeExecute("Write", there).blocked, true);
});

test("a running command may be looked at as often as it takes", () => {
  const guard = createDoomLoopGuard();
  for (let round = 0; round < 10; round += 1) {
    assert.equal(guard.checkBeforeExecute("BashSession", { id: "cmd-1" }).blocked, false);
    guard.recordResult("BashSession", { id: "cmd-1" }, false);
  }
});
