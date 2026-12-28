import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatBrowserMarkdown, parseBrowserContent, sanitizeBrowserUrl } from "./browserParser";

describe("browserParser", () => {
  it("allows only http and https URLs", () => {
    assert.deepEqual(sanitizeBrowserUrl("https://www.example.com/docs"), {
      url: "https://www.example.com/docs",
      hostname: "example.com",
      displayUrl: "example.com/docs",
    });
    assert.equal(sanitizeBrowserUrl("javascript:alert(1)"), null);
    assert.equal(sanitizeBrowserUrl("data:text/html,<script>"), null);
    assert.equal(sanitizeBrowserUrl("not a url"), null);
  });

  it("parses valid sara-browser-brief block and strips unsafe sources", () => {
    const raw = [
      "Finished checking staging.",
      "```sara-browser-brief",
      JSON.stringify({
        title: "Staging login & dashboard check",
        status: "completed",
        summary: "Login succeeds and redirects to `/dashboard` with zero console errors.",
        actions: ["Opened `/login`", "Submitted staging credentials"],
        sources: [
          {
            title: "Staging Dashboard",
            url: "https://staging.example.com/dashboard",
            note: "Loaded in 1.2s",
          },
          {
            title: "Bad link",
            url: "javascript:void(0)",
          },
        ],
        note: "Session cookie expires in 24h.",
      }),
      "```",
    ].join("\n");

    const res = parseBrowserContent(raw);
    assert.equal(res.prose, "Finished checking staging.");
    assert.equal(res.isPartialFence, false);
    assert.ok(res.brief);
    assert.equal(res.brief.status, "completed");
    assert.equal(res.brief.sources.length, 1);
    assert.equal(res.brief.sources[0]?.hostname, "staging.example.com");

    const md = formatBrowserMarkdown(res.brief);
    assert.match(md, /\[Staging Dashboard\]\(https:\/\/staging\.example\.com\/dashboard\)/);
    assert.doesNotMatch(md, /javascript:/);
  });

  it("hides partial streaming fence while preserving intro prose", () => {
    const res = parseBrowserContent("Checking pages.\n```sara-browser-brief\n{\"title\":\"WIP");
    assert.equal(res.prose, "Checking pages.");
    assert.equal(res.brief, null);
    assert.equal(res.isPartialFence, true);
  });

  it("falls back safely on malformed closed fence", () => {
    const bad = "Done.\n```sara-browser-brief\n{bad}\n```";
    const res = parseBrowserContent(bad);
    assert.equal(res.brief, null);
    assert.equal(res.isPartialFence, false);
    assert.equal(res.prose, bad);
  });
});
