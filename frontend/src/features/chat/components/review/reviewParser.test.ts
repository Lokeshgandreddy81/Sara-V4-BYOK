import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  countFindingsBySeverity,
  formatFindingFixPrompt,
  formatFixBlockingPrompt,
  formatReportMarkdown,
  parseReviewContent,
} from "./reviewParser";

describe("reviewParser", () => {
  it("returns plain prose untouched when no fence exists", () => {
    const res = parseReviewContent("Looks good overall.");
    assert.equal(res.prose, "Looks good overall.");
    assert.equal(res.report, null);
    assert.equal(res.isPartialFence, false);
  });

  it("parses a valid sara-review-report fence and sorts findings by severity", () => {
    const raw = [
      "Checked the auth diff.",
      "```sara-review-report",
      JSON.stringify({
        title: "Auth middleware review",
        verdict: "changes_requested",
        scope: "src/auth/*",
        summary: "One session fixation gap needs fixing before merge.",
        findings: [
          { id: "R2", severity: "nit", title: "Rename tmp variable" },
          {
            id: "R1",
            severity: "blocking",
            title: "Missing CSRF check on POST /logout",
            location: "src/auth/routes.ts:44",
            detail: "State-changing logout accepts cross-origin form POSTs.",
            suggestion: "Require Origin/CSRF token check.",
          },
          { id: "R3", severity: "warning", title: "Unbounded retry count" },
        ],
      }),
      "```",
    ].join("\n");

    const res = parseReviewContent(raw);
    assert.equal(res.prose, "Checked the auth diff.");
    assert.equal(res.isPartialFence, false);
    assert.ok(res.report);
    assert.equal(res.report.verdict, "changes_requested");
    assert.deepEqual(
      res.report.findings.map((f) => f.id),
      ["R1", "R3", "R2"]
    );
    assert.deepEqual(countFindingsBySeverity(res.report.findings), {
      blocking: 1,
      warning: 1,
      nit: 1,
    });
    assert.match(formatFindingFixPrompt(res.report.findings[0]!), /src\/auth\/routes\.ts:44/);
    assert.match(
      formatFixBlockingPrompt([res.report.findings[0]!]),
      /Missing CSRF check on POST \/logout/
    );
    const md = formatReportMarkdown(res.report, new Set(["R1"]));
    assert.match(md, /- \[x\] \*\*\[BLOCKING\] R1:\*\*/);
    assert.match(md, /- \[ \] \*\*\[WARNING\] R3:\*\*/);
  });

  it("hides partial streaming fence while keeping intro prose", () => {
    const res = parseReviewContent("Scanning diff.\n```sara-review-report\n{\"title\":\"WIP");
    assert.equal(res.prose, "Scanning diff.");
    assert.equal(res.report, null);
    assert.equal(res.isPartialFence, true);
  });

  it("falls back safely on malformed closed fence", () => {
    const bad = "Intro.\n```sara-review-report\n{not json}\n```";
    const res = parseReviewContent(bad);
    assert.equal(res.report, null);
    assert.equal(res.isPartialFence, false);
    assert.equal(res.prose, bad);
  });
});
