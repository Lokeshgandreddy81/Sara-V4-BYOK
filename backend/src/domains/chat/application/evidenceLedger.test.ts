import assert from "node:assert/strict";
import test from "node:test";
import { EvidenceLedger } from "./evidenceLedger.js";

test("ledger issues sequential deterministic IDs independently per specialist slot", () => {
  const ledger = new EvidenceLedger(100, () => 175);
  const first = ledger.register({
    slotIndex: 0,
    capabilityId: "workspace_files",
    toolName: "read_file",
    sourceLabel: "docs/plan.md",
    excerpt: "Plan evidence.",
    status: "ok",
  });
  const otherSlot = ledger.register({
    slotIndex: 1,
    capabilityId: "workspace_files",
    toolName: "read_file",
    sourceLabel: "docs/plan.md",
    excerpt: "Same shared result.",
    status: "ok",
  });
  const second = ledger.register({
    slotIndex: 0,
    capabilityId: "workspace_files",
    toolName: "search_files",
    sourceLabel: "docs",
    excerpt: "Search evidence.",
    status: "empty",
  });

  assert.equal(first.id, "ev_s0_1");
  assert.equal(otherSlot.id, "ev_s1_1");
  assert.equal(second.id, "ev_s0_2");
  assert.equal(first.capturedAtOffsetMs, 75);
  assert.equal(ledger.get("ev_s1_1")?.slotIndex, 1);
  assert.deepEqual(
    ledger.forSlot(0).map(({ id }) => id),
    ["ev_s0_1", "ev_s0_2"]
  );
});

test("inherited upstream evidence stays out of the downstream slot's own observations", () => {
  const ledger = new EvidenceLedger(0, () => 0);
  const register = (slotIndex: number, status: "ok" | "empty") =>
    ledger.register({
      slotIndex,
      capabilityId: "workspace_files",
      toolName: "read_file",
      sourceLabel: "src/auth.ts",
      excerpt: "Session tokens rotate hourly.",
      status,
    });
  const upstreamOk = register(0, "ok");
  const upstreamEmpty = register(0, "empty");
  const downstreamOwn = register(1, "ok");

  const inherited = ledger.inheritForSlot(1, [
    upstreamOk.id,
    upstreamOk.id,
    upstreamEmpty.id,
    downstreamOwn.id,
    "ev_s9_404",
  ]);

  assert.deepEqual(
    inherited.map((record) => record.id),
    [upstreamOk.id]
  );
  assert.deepEqual(
    ledger.inheritedForSlot(1).map((record) => record.id),
    [upstreamOk.id]
  );
  assert.deepEqual(
    ledger.forSlot(1).map((record) => record.id),
    [downstreamOwn.id]
  );
  assert.equal(ledger.inheritedForSlot(2).length, 0);
  assert.deepEqual(ledger.inheritForSlot(1, [upstreamOk.id]), []);
});
