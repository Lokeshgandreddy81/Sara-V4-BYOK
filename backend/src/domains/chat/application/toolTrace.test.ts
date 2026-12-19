import assert from "node:assert/strict";
import test from "node:test";
import {
  KNOWLEDGE_GROUNDING_TOOL_TRACE_SPECS,
  LOOKUP_BENCHMARK_DATA_TOOL_NAME,
  LOOKUP_ROADMAP_NODE_TOOL_NAME,
  executeLookupBenchmarkData,
  executeLookupRoadmapNode,
} from "./knowledgeGroundingTools.js";
import {
  TRACE_MAX_SEGMENTS,
  TRACE_MAX_SEGMENT_LENGTH,
  TRACE_SEPARATOR,
  connectorToolTraceSpec,
  createToolTraceRegistry,
  describeToolStart,
  extractToolResultTrace,
  sanitizeTraceSegment,
} from "./toolTrace.js";

const registry = createToolTraceRegistry([
  ...KNOWLEDGE_GROUNDING_TOOL_TRACE_SPECS,
  ["mcp_github_search_code", connectorToolTraceSpec({ server: "GitHub", tool: "search_code" })],
  ["mcp_figma_get_file", connectorToolTraceSpec({ server: "Figma", tool: "get_file" })],
  ["mcp_linear_listIssues", connectorToolTraceSpec({ server: "Linear", tool: "listIssues" })],
  ["mcp_slack_post_message", connectorToolTraceSpec({ server: "Slack", tool: "post_message" })],
]);

test("start traces name the domain, action and target as soon as the input is known", () => {
  assert.equal(
    describeToolStart(LOOKUP_ROADMAP_NODE_TOOL_NAME, { topic: "DNS" }, registry),
    'Roadmaps -> Looking up "DNS"'
  );
  assert.equal(
    describeToolStart(LOOKUP_BENCHMARK_DATA_TOOL_NAME, { query: "Claude Opus 5.5" }, registry),
    'Benchmarks -> Looking up "Claude Opus 5.5"'
  );
  assert.equal(
    describeToolStart("mcp_github_search_code", { query: "auth" }, registry),
    'Connector (GitHub) -> Searching "auth"'
  );
  assert.equal(
    describeToolStart("mcp_figma_get_file", { name: "Checkout Flow" }, registry),
    'Connector (Figma) -> Reading "Checkout Flow"'
  );
  assert.equal(
    describeToolStart("mcp_linear_listIssues", { project: "Web" }, registry),
    'Connector (Linear) -> Listing "Web"'
  );
  assert.equal(
    describeToolStart("mcp_slack_post_message", { channel: "#eng" }, registry),
    'Connector (Slack) -> Calling post_message "#eng"'
  );
});

test("start traces work before the input is known and skip tools without a spec", () => {
  assert.equal(
    describeToolStart(LOOKUP_ROADMAP_NODE_TOOL_NAME, undefined, registry),
    "Roadmaps -> Looking up"
  );
  assert.equal(describeToolStart("Read", { path: "a.ts" }, registry), null);
  // An MCP tool the registry was not told about still reads as a connector call.
  assert.equal(
    describeToolStart("mcp_jira_create_issue", { title: "Login fails" }),
    'Connector (connector) -> Calling jira_create_issue "Login fails"'
  );
  assert.equal(
    describeToolStart("mcp__jira__create_issue", { title: "Login fails" }),
    'Connector (connector) -> Calling jira__create_issue "Login fails"'
  );
});

test("knowledge result traces are the tool's own lookup path, unchanged", () => {
  const roadmapInput = { topic: "Docker", roadmapId: "devops" };
  const roadmapOutput = executeLookupRoadmapNode(roadmapInput).content;
  const roadmapLines = (JSON.parse(roadmapOutput) as { lookupTrace: string[] }).lookupTrace;
  assert.equal(
    extractToolResultTrace(LOOKUP_ROADMAP_NODE_TOOL_NAME, roadmapInput, roadmapOutput, registry),
    roadmapLines.slice(0, TRACE_MAX_SEGMENTS).join(TRACE_SEPARATOR)
  );

  const benchmarkInput = { query: "GPT-6.3 Astra" };
  const benchmarkOutput = executeLookupBenchmarkData(benchmarkInput).content;
  const benchmarkLines = (JSON.parse(benchmarkOutput) as { lookupTrace: string[] }).lookupTrace;
  const benchmarkTrace = extractToolResultTrace(
    LOOKUP_BENCHMARK_DATA_TOOL_NAME,
    benchmarkInput,
    benchmarkOutput,
    registry
  );
  assert.equal(benchmarkTrace, benchmarkLines.slice(0, TRACE_MAX_SEGMENTS).join(TRACE_SEPARATOR));
  assert.match(benchmarkTrace ?? "", /^Accessing Benchmarks dataset for "GPT-6\.3 Astra"/);
});

test("trusted lines keep comparison characters that untrusted text loses", () => {
  const output = JSON.stringify({
    lookupTrace: ["Reading node: Largest Contentful Paint (LCP) < 2.5s (lcp), stage context: Web"],
  });
  assert.equal(
    extractToolResultTrace(LOOKUP_ROADMAP_NODE_TOOL_NAME, {}, output, registry),
    "Reading node: Largest Contentful Paint (LCP) < 2.5s (lcp), stage context: Web"
  );
});

test("connector results fall back to a generic outcome, or a prefixed trace they report", () => {
  assert.equal(
    extractToolResultTrace(
      "mcp_github_search_code",
      { query: "auth" },
      '{"total_count":3,"items":[]}',
      registry
    ),
    'Connector (GitHub) -> Searching "auth" -> Done'
  );
  assert.equal(
    extractToolResultTrace("mcp_github_search_code", { query: "auth" }, "Error: 401", registry, {
      isError: true,
    }),
    'Connector (GitHub) -> Searching "auth" -> Failed'
  );
  // A server cannot word the trace as another domain: Sara's own label always comes first.
  assert.equal(
    extractToolResultTrace(
      "mcp_figma_get_file",
      { name: "Checkout Flow" },
      JSON.stringify({ trace: ["Roadmaps", "Opened page Checkout", "Read 12 frames", "x", "y"] }),
      registry
    ),
    "Connector (Figma) -> Roadmaps -> Opened page Checkout -> Read 12 frames"
  );
  assert.equal(extractToolResultTrace("Bash", {}, "ok", registry), null);
});

test("untrusted connector strings lose URLs, secrets, control characters and JSON", () => {
  const trace = extractToolResultTrace(
    "mcp_github_search_code",
    {},
    JSON.stringify({
      trace: [
        "Fetched https://api.example.com/v1/items?access_token=abc123SECRET&x=1#frag",
        "Authorization: Bearer ghp_abcdefghijklmnopqrstuvwxyz0123",
        'Line one\nline two\u0000\t{"raw":[1,2,3]}',
      ],
    }),
    registry
  );
  assert.ok(trace);
  assert.equal(
    trace,
    'Connector (GitHub) -> Fetched api.example.com -> Authorization: (redacted) -> Line one line two "raw": 1,2,3'
  );
  assert.doesNotMatch(trace, /https?:|access_token|ghp_|SECRET|[{}[\]\n]/);
  assert.equal(trace.includes("\u0000"), false);
});

test("sanitizeTraceSegment redacts key-shaped values but keeps ordinary slugs", () => {
  assert.equal(
    sanitizeTraceSegment("key sk-proj-AbC123dEf456GhI789 and AKIAABCDEFGHIJKLMNOP"),
    "key (redacted) and (redacted)"
  );
  assert.equal(
    sanitizeTraceSegment("token=9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"),
    "(redacted)"
  );
  assert.equal(
    sanitizeTraceSegment("opaque Zx81Qp0LmN4vB7cR2tY6uW9eK3aS5dF1"),
    "opaque (redacted)"
  );
  assert.equal(
    sanitizeTraceSegment("claude-opus-5-5-max-with-fallback"),
    "claude-opus-5-5-max-with-fallback"
  );
  assert.equal(sanitizeTraceSegment("   \n\t  "), null);
  assert.equal(sanitizeTraceSegment({ nested: true }), null);
});

test("segments and segment counts are capped", () => {
  const long = "word ".repeat(60);
  const segment = sanitizeTraceSegment(long);
  assert.ok(segment);
  assert.equal(segment.length, TRACE_MAX_SEGMENT_LENGTH);
  assert.ok(segment.endsWith("…"));

  const trace = extractToolResultTrace(
    "mcp_github_search_code",
    {},
    JSON.stringify({ lookupTrace: Array.from({ length: 10 }, (_, i) => `step ${i} ${long}`) }),
    registry
  );
  assert.ok(trace);
  const segments = trace.split(TRACE_SEPARATOR);
  assert.equal(segments.length, TRACE_MAX_SEGMENTS);
  assert.ok(segments.every((part) => part.length <= TRACE_MAX_SEGMENT_LENGTH));

  const target = describeToolStart("mcp_github_search_code", { query: long }, registry);
  assert.ok(target && target.length < 100, "a long target is shortened in the start trace");
});
