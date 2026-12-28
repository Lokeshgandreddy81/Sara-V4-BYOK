import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatBoostMarkdown, parseBoostContent } from "./boostParser";

describe("boostParser", () => {
  it("leaves plain prose untouched when no fence exists", () => {
    const res = parseBoostContent("Regular deep answer.");
    assert.equal(res.prose, "Regular deep answer.");
    assert.equal(res.brief, null);
    assert.equal(res.isPartialFence, false);
  });

  it("parses a valid sara-boost-brief fence and formats markdown export", () => {
    const raw = [
      "Analyzed all three migration strategies.",
      "```sara-boost-brief",
      JSON.stringify({
        title: "Use expand-and-contract migration",
        confidence: "high",
        conclusion: "Dual-write with backfill avoids locking `sessions` during peak traffic.",
        checks: [
          { status: "verified", label: "Zero table rewrite", note: "Nullable column only" },
          { status: "caution", label: "Rollback window", note: "Keep old reader for 48h" },
          { status: "open", label: "Staging latency test" },
        ],
        assumptions: ["Peak write rate stays under 2k/s"],
        nextStep: "Run the staging backfill script first.",
      }),
      "```",
    ].join("\n");

    const res = parseBoostContent(raw);
    assert.equal(res.prose, "Analyzed all three migration strategies.");
    assert.equal(res.isPartialFence, false);
    assert.ok(res.brief);
    assert.equal(res.brief.confidence, "high");
    assert.equal(res.brief.checks.length, 3);
    assert.equal(res.brief.checks[0]?.status, "verified");
    assert.equal(res.brief.checks[1]?.status, "caution");
    assert.equal(res.brief.checks[2]?.status, "open");

    const md = formatBoostMarkdown(res.brief);
    assert.match(md, /- \[x\] \*\*Zero table rewrite\*\*/);
    assert.match(md, /- \[!\] \*\*Rollback window\*\*/);
    assert.match(md, /- \[ \] \*\*Staging latency test\*\*/);
  });

  it("hides partial streaming fence while preserving intro prose", () => {
    const res = parseBoostContent("Thinking through trade-offs.\n```sara-boost-brief\n{\"title\":\"W");
    assert.equal(res.prose, "Thinking through trade-offs.");
    assert.equal(res.brief, null);
    assert.equal(res.isPartialFence, true);
  });

  it("falls back cleanly on malformed closed fence", () => {
    const bad = "Done.\n```sara-boost-brief\n{oops}\n```";
    const res = parseBoostContent(bad);
    assert.equal(res.brief, null);
    assert.equal(res.isPartialFence, false);
    assert.equal(res.prose, bad);
  });
});
