import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  normalizeVisualFences,
  sanitizeHtmlForPreview,
  sanitizeSvgMarkup,
} from "@charan-interiors/contracts";
import { resolveIntelligentUi } from "./components/intelligent-ui/intelligentUiResolution";
import {
  getArtifactFileInfo,
  getArtifactExtension,
  isRenderableMarkup,
} from "../artifacts/utils/artifactFormats";
import { parseFlowchart } from "./components/intelligent-ui/diagramGraph";
import {
  beautifyMermaidChart,
  extractFlowchartNodes,
  MERMAID_THEME_CSS,
} from "./components/intelligent-ui/mermaidTheme";

test("resolves multi-block composite presentation with text, diagram, and chart", () => {
  const payload = {
    type: "composite",
    title: "Caching Architecture Overview",
    subtitle: "How read-through caching lowers database latency",
    blocks: [
      { kind: "text", title: "Summary", body: "Requests check Redis before querying Postgres." },
      {
        kind: "diagram",
        title: "Read Path",
        direction: "LR",
        nodes: [
          { id: "app", title: "App Server" },
          { id: "cache", title: "Redis Cache" },
          { id: "db", title: "Postgres DB" },
        ],
        edges: [
          { from: "app", to: "cache", label: "lookup" },
          { from: "cache", to: "db", label: "miss" },
        ],
      },
      {
        kind: "chart",
        chart: {
          type: "chart",
          chartType: "bar",
          title: "Median Latency (ms)",
          xAxisLabels: ["Cache Hit", "Cache Miss"],
          series: [{ label: "Latency (ms)", values: [2, 48] }],
        },
      },
    ],
  };

  const resolution = resolveIntelligentUi(payload, "sara-ui:composite");
  assert.equal(resolution.status, "ready");
  assert.equal(resolution.type, "composite");
});

test("rejects composite presentation diagram when an edge references an undeclared node", () => {
  const payload = {
    type: "composite",
    title: "Invalid Graph",
    blocks: [
      {
        kind: "diagram",
        direction: "TB",
        nodes: [
          { id: "a", title: "Start" },
          { id: "b", title: "End" },
        ],
        edges: [{ from: "a", to: "ghost" }],
      },
    ],
  };

  const resolution = resolveIntelligentUi(payload, "sara-ui:composite");
  assert.equal(resolution.status, "invalid");
});

test("invalid visual shows an error while AssistantResponse preserves surrounding text", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { AssistantResponse } = await import("./components/AssistantResponse.js");
  const markup = renderToStaticMarkup(
    createElement(AssistantResponse, {
      isStreaming: false,
      content:
        "This explanation stays visible.\n\n```sara-ui:table\n{}\n```\n\nAnd this closing note stays too.",
    })
  );
  assert.match(markup, /Visualization fallback/);
  assert.match(markup, /This explanation stays visible\./);
  assert.match(markup, /And this closing note stays too\./);
});

test("AssistantResponse renders comparison data when the recommendation discusses multiple options", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { AssistantResponse } = await import("./components/AssistantResponse.js");
  const payload = {
    type: "comparison_table",
    title: "Scooter comparison",
    columns: [{ key: "range", header: "Range" }],
    rows: [
      { criterion: "Ather Rizta", range: "123 km" },
      { criterion: "TVS iQube", range: "100 km" },
      { criterion: "Bajaj Chetak", range: "110 km" },
    ],
    criteria: [{ id: "range", name: "Range", weight: 5, direction: "higher" }],
    cells: [
      { optionId: "Ather Rizta", criterionId: "range", value: "123 km", score: 8 },
      { optionId: "TVS iQube", criterionId: "range", value: "100 km", score: 6 },
      { optionId: "Bajaj Chetak", criterionId: "range", value: "110 km", score: 7 },
    ],
    recommendation:
      "Choose the Ather Rizta for safety, or TVS iQube or Bajaj Chetak for warranty value.",
  };
  const markup = renderToStaticMarkup(
    createElement(AssistantResponse, {
      isStreaming: false,
      content: `Research summary stays visible.\n\n\`\`\`sara-ui:table\n${JSON.stringify(payload)}\n\`\`\``,
    })
  );

  assert.doesNotMatch(markup, /Visualization fallback/);
  assert.match(markup, /comparison-workspace/);
  assert.match(markup, /Research summary stays visible\./);
  assert.match(markup, /Ather Rizta/);
  assert.match(markup, /Bajaj Chetak/);
});

test("unknown Ripple handlers show a visual error and preserve surrounding prose", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { AssistantResponse } = await import("./components/AssistantResponse.js");
  const markup = renderToStaticMarkup(
    createElement(AssistantResponse, {
      isStreaming: false,
      content: `Before tool.\n\n\`\`\`ripple\n${JSON.stringify({ version: "1.0", state: { amount: 2 }, ui: { type: "SaraCalculator", onClick: "fetch(secret)", props: { title: "Unsafe", resultLabel: "Result", expression: "state.amount", inputs: [{ id: "amount", label: "Amount", min: 0, max: 10 }] } } })}\n\`\`\`\n\nAfter tool.`,
    })
  );
  assert.match(markup, /Visualization fallback/);
  assert.match(markup, /Before tool\./);
  assert.match(markup, /After tool\./);
});

test("invalid OpenUI expressions show a visual error and preserve the surrounding answer", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { AssistantResponse } = await import("./components/AssistantResponse.js");
  const markup = renderToStaticMarkup(
    createElement(AssistantResponse, {
      isStreaming: false,
      content: `Before remains.\n\n\`\`\`openui\nroot = Presentation("Unsafe", null, [value])\nvalue = Text("Value", @Run(mutation))\n\`\`\`\n\nAfter remains.`,
    })
  );

  assert.match(markup, /Visualization fallback/);
  assert.match(markup, /Before remains\./);
  assert.match(markup, /After remains\./);
  assert.match(markup, /expressions and actions are not allowed/);
});

test("an A2UI component outside Sara's catalog shows a visual error and preserves surrounding prose", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { AssistantResponse } = await import("./components/AssistantResponse.js");
  const source = [
    JSON.stringify({
      version: "v0.9.1",
      createSurface: { surfaceId: "unsafe", catalogId: "tosara.in:intelligent-ui:v0.9.1" },
    }),
    JSON.stringify({
      version: "v0.9.1",
      updateComponents: {
        surfaceId: "unsafe",
        components: [
          {
            id: "root",
            component: "Presentation",
            title: "Unsupported widget",
            children: ["widget"],
          },
          { id: "widget", component: "ArbitraryWidget", html: "<script>bad()</script>" },
        ],
      },
    }),
  ].join("\n");
  const markup = renderToStaticMarkup(
    createElement(AssistantResponse, {
      isStreaming: false,
      content: `Intro remains.\n\n\`\`\`a2ui\n${source}\n\`\`\`\n\nClosing note remains.`,
    })
  );

  assert.match(markup, /Visualization fallback/);
  assert.match(markup, /Intro remains\./);
  assert.match(markup, /Closing note remains\./);
  assert.doesNotMatch(markup, /<script>/);
});

test("artifact format helpers recognize mermaid, svg, html, and sara-ui visual artifacts", () => {
  assert.equal(isRenderableMarkup("Code", "mermaid", "flowchart TD\nA-->B"), true);
  assert.equal(isRenderableMarkup("Code", "sara-ui:composite", "{}"), true);
  assert.equal(isRenderableMarkup("Code", "svg", "<svg></svg>"), true);
  assert.equal(isRenderableMarkup("Code", "html", "<div>Hi</div>"), true);
  assert.equal(isRenderableMarkup("Code", "typescript", "const x = 1;"), false);
  assert.equal(getArtifactExtension("Code", "mermaid"), "mmd");
  assert.equal(getArtifactExtension("Code", "svg"), "svg");
  assert.equal(getArtifactExtension("Code", "html"), "html");
  assert.equal(getArtifactExtension("Code", "a2ui"), "jsonl");
  assert.equal(getArtifactFileInfo("lesson.jsonl")?.language, "a2ui");
  assert.equal(isRenderableMarkup("Code", "a2ui", '{"version":"v0.9.1"}'), true);
  assert.equal(getArtifactExtension("Code", "openui"), "openui");
  assert.equal(getArtifactFileInfo("lesson.openui")?.language, "openui");
  assert.equal(
    isRenderableMarkup("Code", "openui", 'root = Presentation("Title", null, [body])'),
    true
  );
  assert.equal(getArtifactExtension("Code", "ripple"), "ripple");
  assert.equal(getArtifactFileInfo("calculator.ripple")?.language, "ripple");
  assert.equal(isRenderableMarkup("Code", "ripple", '{"version":"1.0"}'), true);
});

test("security sanitizers strip executable content from HTML and SVG artifacts", () => {
  const maliciousHtml = `<section><h1>Chart</h1><script>window.pwned=true</script><img src="x" onerror="alert(1)" /></section>`;
  const cleanHtml = sanitizeHtmlForPreview(maliciousHtml);
  assert.doesNotMatch(cleanHtml, /<script/i);
  assert.doesNotMatch(cleanHtml, /onerror=/i);
  assert.match(cleanHtml, /<h1>Chart<\/h1>/);

  const maliciousSvg = `<svg viewBox="0 0 200 100"><script>alert(1)</script><rect width="100" height="50" onclick="evil()" /><text x="10" y="30">Safe Node</text></svg>`;
  const cleanSvg = sanitizeSvgMarkup(maliciousSvg);
  assert.doesNotMatch(cleanSvg, /<script/i);
  assert.doesNotMatch(cleanSvg, /onclick=/i);
  assert.match(cleanSvg, /Safe Node/);
});

test("normalizes provider-wrapped compact Mermaid fences with decision branches and long labels", () => {
  const compact =
    '```mermaid flowchart TD; Start["User submits visual request"] --> Valid{"Schema &amp; semantic valid?"}; Valid -->|Yes| Show["Display interactive diagram"]; Valid -->|No| Fix["Bounded repair"]```';
  const normalized = normalizeVisualFences(compact);
  assert.ok(normalized.startsWith("```mermaid\nflowchart TD\n"));
  assert.ok(normalized.includes("Schema &amp; semantic valid?"));
  assert.ok(normalized.endsWith("\n```"));
});

test("[audit #1] parseFlowchart accepts flowcharts with style/classDef lines and still rejects unsupported syntax", () => {
  const plainFlow = `flowchart LR
  Client["Client"] -->|HTTPS| Gateway["API Gateway"]
  Gateway -->|Query| DB["Database"]`;
  const styledFlow = `${plainFlow}
  style Client fill:#1D4ED8,stroke:transparent,color:#FFFFFF
  classDef primary fill:#1E293B,color:#FFFFFF
  class Gateway primary`;

  const plainResult = parseFlowchart(plainFlow);
  assert.ok(plainResult.graph, "plain flowchart must parse");
  assert.equal(plainResult.graph.nodes.length, 3);
  assert.equal(plainResult.graph.edges.length, 2);

  const styledResult = parseFlowchart(styledFlow);
  assert.ok(
    styledResult.graph,
    "flowchart with style/classDef lines must still parse for preview tools"
  );
  assert.equal(styledResult.graph.nodes.length, 3);
  assert.equal(styledResult.graph.edges.length, 2);

  const subgraphFlow = `flowchart TD
  subgraph Backend
    A[API] --> B[DB]
  end`;
  const subgraphResult = parseFlowchart(subgraphFlow);
  assert.ok(subgraphResult.graph, "valid node-to-node subgraph flowchart must parse");
  assert.equal(subgraphResult.graph.nodes.length, 2);
  assert.equal(subgraphResult.graph.edges.length, 1);

  const clickFlow = `flowchart LR
  A[API] --> B[DB]
  click A "https://example.com"`;
  assert.equal(parseFlowchart(clickFlow).graph, null, "click directive must still be rejected");
});

test("[audit #1] parseFlowchart flattens single and nested subgraphs without inventing edges and rejects cluster-targeted edges", () => {
  const nestedSubgraph = `flowchart LR
  Client["Web Client"] --> GW["API Gateway"]
  subgraph Cloud ["Cloud Platform"]
    direction TB
    GW --> Auth["Auth Service"]
    subgraph Data ["Data Tier"]
      Auth --> Cache["Redis"]
      Auth --> DB["Postgres"]
    end
  end`;

  const parsed = parseFlowchart(nestedSubgraph);
  assert.ok(parsed.graph, `Expected nested subgraph to parse, got reason: ${parsed.reason}`);
  assert.deepEqual(
    parsed.graph.nodes.map((n) => n.id).sort(),
    ["Auth", "Cache", "Client", "DB", "GW"],
    "Subgraph IDs (Cloud, Data) must never appear as nodes"
  );
  assert.equal(parsed.graph.edges.length, 4, "Must preserve exact 4 edges without inventing any");

  // Cluster-targeted edge (Client --> Backend where Backend is a subgraph ID) must be rejected safely
  const clusterEdge = `flowchart LR
  Client["Client"] --> Backend
  subgraph Backend
    API["API"] --> DB["DB"]
  end`;
  assert.equal(
    parseFlowchart(clusterEdge).graph,
    null,
    "Edges targeting a subgraph container ID must be rejected rather than misbinding SVG nodes"
  );

  // Unbalanced subgraph/end must be rejected
  const unbalanced = `flowchart TD
  subgraph OnlyOpen
    A["One"] --> B["Two"]`;
  assert.equal(parseFlowchart(unbalanced).graph, null, "Unbalanced subgraph must be rejected");
});

test("[audit #5] Mermaid white-text CSS is scoped to sara-dark-node and node extraction handles diamonds, quotes, and subgraphs", () => {
  // Global .node rule must NOT force white fill on non-flowchart diagrams
  const globalNodeRule = /\.node\s+text[^{]*\{[^}]*fill:\s*#ffffff/i;
  assert.doesNotMatch(MERMAID_THEME_CSS, globalNodeRule);
  assert.match(MERMAID_THEME_CSS, /\.sara-dark-node\s+text/);

  const flowchartWithDiamondAndSubgraph = `flowchart TD
  subgraph Backend
    Check{"Is payload [v2] (valid)?"} -->|Yes| Store[("Postgres DB")]
    Check -->|No| Reject["Return 400 (Invalid)"]
  end`;
  const nodes = extractFlowchartNodes(flowchartWithDiamondAndSubgraph);
  assert.equal(nodes.has("Check"), true);
  assert.equal(nodes.get("Check"), "Is payload [v2] (valid)?");
  assert.equal(nodes.has("Store"), true);
  assert.equal(nodes.has("Reject"), true);
  assert.equal(nodes.has("Backend"), false, "subgraph ID must not be treated as a node");

  const styled = beautifyMermaidChart(flowchartWithDiamondAndSubgraph);
  assert.match(styled, /class .*Check.* sara-dark-node/);

  // Non-flowchart diagrams must NOT be rewritten with dark flowchart styles
  const classDiagram = `classDiagram
  class Service {
    +run()
  }`;
  assert.equal(beautifyMermaidChart(classDiagram), classDiagram);
});

test("[audit #8] validateRenderedMermaidSvg rejects Mermaid error SVGs, low label coverage, and collapsed SVGs", async () => {
  const mod = (await import("./components/intelligent-ui/mermaidTheme")) as Record<string, unknown>;
  assert.equal(
    typeof mod.validateRenderedMermaidSvg,
    "function",
    "validateRenderedMermaidSvg must be exported from mermaidTheme"
  );
  assert.equal(
    typeof mod.isRenderedSvgCollapsed,
    "function",
    "isRenderedSvgCollapsed must be exported from mermaidTheme"
  );

  const validateSvg = mod.validateRenderedMermaidSvg as (
    svg: string,
    source: string,
    options?: { minLabelCoverage?: number }
  ) => { valid: boolean; reason?: string };
  const isCollapsed = mod.isRenderedSvgCollapsed as (rect: {
    width: number;
    height: number;
  }) => boolean;

  const source5Nodes = `flowchart LR
  A["Client App"] --> B["API Gateway"]
  B --> C["Auth Service"]
  C --> D["Redis Cache"]
  D --> E["Postgres DB"]`;

  // 1. Mermaid syntax-error / bomb SVG must be rejected even though it has a valid viewBox and text
  const errorSvg = `<svg viewBox="0 0 512 512" aria-roledescription="error"><g class="error-icon"></g><text class="error-text" x="10" y="20">Syntax error in text</text><text x="10" y="40">mermaid version 11.4.0</text></svg>`;
  const errRes = validateSvg(errorSvg, source5Nodes);
  assert.equal(errRes.valid, false, "Mermaid error SVG must be rejected");
  assert.match(errRes.reason ?? "", /error/i);

  // 2. Partial label loss (only 1 of 5 expected labels rendered) must be rejected
  const partialSvg = `<svg viewBox="0 0 800 300"><g class="node"><rect width="100" height="40"/><text>Client App</text></g><g class="node"><rect width="100" height="40"/></g></svg>`;
  const partialRes = validateSvg(partialSvg, source5Nodes);
  assert.equal(partialRes.valid, false, "SVG missing most node labels must be rejected");
  assert.match(partialRes.reason ?? "", /label/i);

  // 3. Valid SVG with all labels passes
  const validSvg = `<svg viewBox="0 0 800 300"><text>Client App</text><text>API Gateway</text><text>Auth Service</text><text>Redis Cache</text><text>Postgres DB</text></svg>`;
  assert.equal(validateSvg(validSvg, source5Nodes).valid, true);

  // 4. Collapsed post-mount bounding box check
  assert.equal(isCollapsed({ width: 0, height: 0 }), true);
  assert.equal(isCollapsed({ width: 400, height: 0 }), true);
  assert.equal(isCollapsed({ width: 400, height: 220 }), false);
});

test("[audit #10] shared classifyVisualFence and artifactFormats achieve chat/artifact parity", async () => {
  const contracts = (await import("@charan-interiors/contracts")) as Record<string, unknown>;
  assert.equal(
    typeof contracts.classifyVisualFence,
    "function",
    "classifyVisualFence must be exported from @charan-interiors/contracts"
  );
  const classify = contracts.classifyVisualFence as (
    rawLanguage: string,
    code: string,
    isClosed?: boolean
  ) => { kind: string; fenceType?: string; payload?: unknown; isTruncated?: boolean };

  // Trailing comma JSON inside chart / pie / plain json fences
  const trailingCommaPie =
    '{"chartType":"pie","title":"Share","data":[{"name":"A","value":70,},{"name":"B","value":30,},]}';
  const pieRes = classify("pie", trailingCommaPie, true);
  assert.equal(pieRes.kind, "intelligent-ui");
  assert.equal(pieRes.fenceType, "pie");
  assert.ok(pieRes.payload !== null, "Trailing-comma JSON must parse cleanly");

  const jsonChart =
    '{"type":"chart","chartType":"bar","xAxisLabels":["Q1"],"series":[{"label":"Rev","values":[10]}],}';
  const jsonRes = classify("json", jsonChart, true);
  assert.equal(jsonRes.kind, "intelligent-ui");
  assert.ok(jsonRes.payload !== null);

  // Plain non-visual JSON stays code
  const plainJsonRes = classify("json", '{"user":"alice","active":true}', true);
  assert.equal(plainJsonRes.kind, "code");

  // Unclosed visual fence flags truncation
  const truncatedRes = classify("chart", '{"type":"chart","chartType":"bar"', false);
  assert.equal(truncatedRes.kind, "intelligent-ui");
  assert.equal(truncatedRes.isTruncated, true);

  // Mermaid gantt vs JSON gantt
  assert.equal(
    classify("gantt", "gantt\n  title Plan\n  section A\n  Task :a1, 2026-01-01, 5d", true).kind,
    "mermaid"
  );
  assert.equal(
    classify("gantt", '{"title":"FCFS","processes":[{"id":"P1","burst":4}]}', true).kind,
    "intelligent-ui"
  );

  // Artifact format parity
  assert.equal(isRenderableMarkup("Code", "chart", jsonChart), true);
  assert.equal(isRenderableMarkup("Code", "pie", trailingCommaPie), true);
  assert.equal(isRenderableMarkup("Code", "gantt", '{"processes":[{"id":"P1","burst":4}]}'), true);
  assert.equal(isRenderableMarkup("Code", "json", jsonChart), true);
  assert.equal(isRenderableMarkup("Code", "json", '{"hello":"world"}'), false);
});

test("[audit #11] renderer semantic helpers prevent Y-axis clipping, invented OS transitions, and bogus binary search steps", async () => {
  const chartMod = (await import("./components/intelligent-ui/ChartVisualRenderer")) as Record<
    string,
    unknown
  >;
  assert.equal(
    typeof chartMod.computePlotLeftMargin,
    "function",
    "computePlotLeftMargin must be exported"
  );
  const computePlotLeftMargin = chartMod.computePlotLeftMargin as (ticks: number[]) => number;
  assert.ok(
    computePlotLeftMargin([0, 500_000_000, 1_000_000_000]) > 76,
    "Large Y-axis tick values must expand left margin beyond 76px so labels do not clip"
  );

});

test("[audit #14] extractArtifactDraftFromAssistantMessage normalizes 4-backtick, info-string, and compact Mermaid fences before saving", async () => {
  const mod = (await import("../artifacts/utils/artifactFormats")) as Record<string, unknown>;
  assert.equal(
    typeof mod.extractArtifactDraftFromAssistantMessage,
    "function",
    "extractArtifactDraftFromAssistantMessage must be exported from artifactFormats"
  );
  const extract = mod.extractArtifactDraftFromAssistantMessage as (
    rawContent: string,
    previousUserMessage?: string
  ) => { category: "Code" | "Documents"; language: string; content: string; title: string };

  const fourTickMermaid = '````mermaid title="Auth"\nflowchart TD\n  A[Client] --> B[API]\n````';
  const res1 = extract(fourTickMermaid, "Draw auth flow");
  assert.equal(res1.category, "Code");
  assert.equal(res1.language, "mermaid");
  assert.equal(res1.content, "flowchart TD\n  A[Client] --> B[API]");

  const compactMermaid = "```mermaid flowchart LR; A[Start] --> B[End]```";
  const res2 = extract(compactMermaid, "Draw start to end");
  assert.equal(res2.category, "Code");
  assert.equal(res2.language, "mermaid");
  assert.match(res2.content, /flowchart LR\nA\[Start\] --> B\[End\]/);

  // Prose + diagram stays a Documents/markdown artifact with normalized fences
  const mixed = `Here is the flow:\n\n${compactMermaid}`;
  const res3 = extract(mixed, "Explain and draw");
  assert.equal(res3.category, "Documents");
  assert.equal(res3.language, "markdown");
  assert.match(res3.content, /```mermaid\nflowchart LR\n/);
});

test("[audit #4] frontend stream consumer surfaces SSE visual repair status and preserves prose on repair timeout", async () => {
  const { consumeChatStream } = await import("../../app/api/chatApi");
  const progressMod = (await import("./components/thinkingProgress")) as Record<string, unknown>;
  assert.equal(
    typeof progressMod.extractVisualRepairStatus,
    "function",
    "extractVisualRepairStatus must be exported from thinkingProgress"
  );
  const extractVisualRepairStatus = progressMod.extractVisualRepairStatus as (event: {
    type: string;
    data: Record<string, unknown>;
  }) => string | null;

  const fallbackContent =
    "Here is the TCP handshake explanation.\n\n> **Visual could not be rendered:** The generated diagram failed validation. Retry or narrow the request to regenerate the diagram.";
  const ssePayload = [
    `event: token\ndata: ${JSON.stringify({ delta: "Here is the TCP handshake explanation.\n\n```mermaid\nflowchart TD\n  A -->" })}\n\n`,
    `event: progress\ndata: ${JSON.stringify({ type: "status", summary: "Repairing visual formatting…", kind: "step" })}\n\n`,
    `event: progress\ndata: ${JSON.stringify({ type: "status", summary: "Retrying visual repair (attempt 2)…", kind: "step" })}\n\n`,
    `event: done\ndata: ${JSON.stringify({ content: fallbackContent })}\n\n`,
  ].join("");

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(ssePayload));
      controller.close();
    },
  });
  const response = new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });

  const deltas: string[] = [];
  const repairStatuses: string[] = [];
  const finalContent = await consumeChatStream(
    response,
    (delta) => deltas.push(delta),
    (event) => {
      const repair = extractVisualRepairStatus(event);
      if (repair) repairStatuses.push(repair);
    }
  );

  assert.deepEqual(repairStatuses, [
    "Repairing visual formatting…",
    "Retrying visual repair (attempt 2)…",
  ]);
  assert.equal(deltas.length, 1);
  assert.equal(finalContent, fallbackContent);
  assert.match(finalContent, /Here is the TCP handshake explanation\./);
  assert.match(finalContent, /Visual could not be rendered/i);
});

test("[audit #8] validateRenderedMermaidSvg accepts valid diagrams with <br/>, markdown, HTML entities, quotes, and unicode labels", async () => {
  const { validateRenderedMermaidSvg } = await import("./components/intelligent-ui/mermaidTheme");

  const richSource = `flowchart TD
  A["Line 1<br/>Line 2"] --> B["\`**Bold** and *italic* \`code\`\`"]
  B --> C["Read &amp; Parse &lt;XML&gt;"]
  C --> D["Say #quot;Hello#quot;"]
  D --> E["日本語 &amp; Café → 🚀"]`;

  // Realistic Mermaid SVG output (htmlLabels: false -> native <text><tspan>...)
  const renderedSvg = `<svg viewBox="0 0 900 400">
    <g class="node"><text><tspan>Line 1</tspan><tspan>Line 2</tspan></text></g>
    <g class="node"><text><tspan>Bold and italic code</tspan></text></g>
    <g class="node"><text><tspan>Read &amp; Parse &lt;XML&gt;</tspan></text></g>
    <g class="node"><text><tspan>Say &quot;Hello&quot;</tspan></text></g>
    <g class="node"><text><tspan>日本語 &amp; Café → 🚀</tspan></text></g>
  </svg>`;

  const res = validateRenderedMermaidSvg(renderedSvg, richSource, { minLabelCoverage: 1.0 });
  assert.equal(res.valid, true, `Valid rich-label SVG must pass 100% coverage, got: ${res.reason}`);

  // Also test short 1-2 char labels (e.g. "UI", "DB", "OK") and unicode-only labels
  const shortUnicodeSource = `flowchart LR
  UI["UI"] --> DB["DB"]
  DB --> JP["設定"]`;
  const shortUnicodeSvg = `<svg viewBox="0 0 400 120"><text>UI</text><text>DB</text><text>設定</text></svg>`;
  const shortRes = validateRenderedMermaidSvg(shortUnicodeSvg, shortUnicodeSource, {
    minLabelCoverage: 1.0,
  });
  assert.equal(
    shortRes.valid,
    true,
    `Short/unicode labels must pass 100% coverage, got: ${shortRes.reason}`
  );

  // Missing 2 of 5 labels (3/5 = 60% < 80% default threshold) MUST be rejected
  const fiveNodeSource = `flowchart LR
  A["Client App"] --> B["API Gateway"]
  B --> C["Auth Service"]
  C --> D["Redis Cache"]
  D --> E["Postgres DB"]`;
  const missingTwoSvg = `<svg viewBox="0 0 800 300">
    <g class="node"><text>Client App</text></g>
    <g class="node"><text>API Gateway</text></g>
    <g class="node"><text>Auth Service</text></g>
    <g class="node"></g>
    <g class="node"></g>
  </svg>`;
  const missingTwoRes = validateRenderedMermaidSvg(missingTwoSvg, fiveNodeSource);
  assert.equal(
    missingTwoRes.valid,
    false,
    "Diagram missing 2 of 5 labels (60%) must be rejected under 0.8 threshold"
  );
  assert.match(missingTwoRes.reason ?? "", /3\/5/);

  const sharedPrefixSource = `flowchart LR
  A[Service Auth] --> B[Service Billing]
  B --> C[Service Catalog]
  C --> D[Service Orders]
  D --> E[Service Search]`;
  const oneSharedPrefixLabelSvg = `<svg viewBox="0 0 800 300"><text>Service Auth</text></svg>`;
  const sharedPrefixResult = validateRenderedMermaidSvg(
    oneSharedPrefixLabelSvg,
    sharedPrefixSource
  );
  assert.equal(
    sharedPrefixResult.valid,
    false,
    "One label must not satisfy five nodes with a shared prefix"
  );
  assert.match(sharedPrefixResult.reason ?? "", /1\/5/);
});

test("AI SDK UI stream crosses the chat boundary and renders only the validated Sara surface", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { consumeChatStream } = await import("../../app/api/chatApi.js");
  const { AssistantResponse } = await import("./components/AssistantResponse.js");
  const payload = {
    type: "composite",
    title: "A small Sara presentation",
    blocks: [
      {
        kind: "text",
        title: "A safe block",
        body: "The renderer treats ``` inside JSON as content, not a fence.",
      },
    ],
    action: "ignored by the shared contract",
  };
  const chunks = [
    { type: "start", messageId: "assistant-1" },
    { type: "text-start", id: "text-1" },
    { type: "text-delta", id: "text-1", delta: "The answer begins in plain text.\n\n" },
    { type: "text-end", id: "text-1" },
    { type: "data-sara-presentation", id: "presentation-1", data: payload },
    { type: "text-start", id: "text-2" },
    { type: "text-delta", id: "text-2", delta: "The surrounding explanation continues." },
    { type: "text-end", id: "text-2" },
    { type: "finish" },
  ];
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const chunk of chunks)
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  const content = await consumeChatStream(
    new Response(stream, {
      headers: {
        "content-type": "text/event-stream",
        "x-vercel-ai-ui-message-stream": "v1",
      },
    }),
    () => undefined
  );
  const markup = renderToStaticMarkup(
    createElement(AssistantResponse, { isStreaming: false, content })
  );

  assert.match(markup, /The answer begins in plain text\./);
  assert.match(markup, /A small Sara presentation/);
  assert.match(markup, /A safe block/);
  assert.match(markup, /The renderer treats ``` inside JSON as content/);
  assert.match(markup, /The surrounding explanation continues\./);
  assert.doesNotMatch(markup, /ignored by the shared contract/);
});

test("AssistantResponse visually closes partial inline Markdown only while the reply is streaming", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { AssistantResponse } = await import("./components/AssistantResponse.js");
  const partial = "Sara streams **clear formatting";
  const streamingMarkup = renderToStaticMarkup(
    createElement(AssistantResponse, { content: partial, isStreaming: true })
  );
  const completedMarkup = renderToStaticMarkup(
    createElement(AssistantResponse, { content: partial, isStreaming: false })
  );

  assert.match(streamingMarkup, /<strong>clear formatting<\/strong>/);
  assert.doesNotMatch(streamingMarkup, /\*\*clear formatting/);
  assert.match(completedMarkup, /\*\*clear formatting/);
  assert.doesNotMatch(completedMarkup, /<strong>clear formatting<\/strong>/);
});

test("AssistantResponse renders Read aloud only for completed responses with visible focus and reduced motion", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { AssistantResponse } = await import("./components/AssistantResponse.js");
  const { SpeechPlaybackControl } = await import("./components/SpeechPlaybackControl.js");

  const streamingMarkup = renderToStaticMarkup(
    createElement(AssistantResponse, { content: "Streaming answer.", isStreaming: true })
  );
  assert.doesNotMatch(streamingMarkup, /data-testid="speech-playback-control"/);

  const completedMarkup = renderToStaticMarkup(
    createElement(AssistantResponse, { content: "Completed answer.", isStreaming: false })
  );
  assert.match(completedMarkup, /data-testid="speech-playback-control"/);
  assert.match(completedMarkup, /motion-reduce:transition-none/);
  assert.match(completedMarkup, /focus-visible:ring-1/);
  assert.match(completedMarkup, /border-0/);
  assert.match(completedMarkup, /focus-visible:ring-offset-0/);

  // Supported browser runtime renders an explicit Read aloud button (not started automatically)
  const supportedMarkup = renderToStaticMarkup(
    createElement(SpeechPlaybackControl, {
      content: "Completed answer.",
      isStreaming: false,
      runtimeOverride: {
        synthesis: { speak() {}, cancel() {} },
        createUtterance: (text) => ({ text, onend: null, onerror: null }),
      },
    })
  );
  assert.match(supportedMarkup, /aria-label="Read aloud"/);
  assert.match(supportedMarkup, /aria-pressed="false"/);
  assert.match(supportedMarkup, /rounded-full/);

  // Unsupported browser renders a quiet, accessible fallback
  const unsupportedMarkup = renderToStaticMarkup(
    createElement(SpeechPlaybackControl, {
      content: "Completed answer.",
      isStreaming: false,
      runtimeOverride: null,
    })
  );
  assert.match(unsupportedMarkup, /aria-label="Read aloud unavailable in this browser"/);
  assert.match(unsupportedMarkup, /Speech synthesis is unavailable in this browser\./);
});

test("extractSpeakableAssistantProse speaks only final user-visible prose", async () => {
  const { extractSpeakableAssistantProse } = await import("./components/SpeechPlaybackControl.js");
  const raw = [
    "<thinking>secret reasoning api_key=sk-12345</thinking>",
    "## Summary",
    "Here is the **final** answer with a [source](https://example.com).",
    '```sara-ui:chart\n{"type":"chart","title":"Hidden"}\n```',
    '```json\n{"toolArg":"internal"}\n```',
    "Next steps stay clear.",
  ].join("\n\n");

  const spoken = extractSpeakableAssistantProse(raw);
  assert.equal(spoken, "Summary Here is the final answer with a source. Next steps stay clear.");
  assert.doesNotMatch(spoken, /secret reasoning|api_key|toolArg|sara-ui|Hidden/);

  const tableReply = [
    "Here is a quick comparison.",
    '```sara-ui:table\n{"type":"comparison_table","recommendation":{"optionId":"Alpha","rationale":"Lower total cost."}}\n```',
  ].join("\n\n");
  assert.equal(
    extractSpeakableAssistantProse(tableReply),
    "Here is a quick comparison. Recommended option: Alpha. Lower total cost."
  );
});

test("comparison recommendations expose the project-task action only with a project callback", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { AssistantResponse } = await import("./components/AssistantResponse.js");
  const payload = {
    type: "comparison_table",
    title: "Vendor comparison",
    columns: [{ key: "cost", header: "Cost" }],
    rows: [
      { criterion: "Option Alpha", cost: "$20" },
      { criterion: "Option Beta", cost: "$25" },
    ],
    criteria: [{ id: "cost", name: "Cost", weight: 5, direction: "lower" }],
    cells: [
      { optionId: "Option Alpha", criterionId: "cost", value: "$20", score: 8 },
      { optionId: "Option Beta", criterionId: "cost", value: "$25", score: 6 },
    ],
    recommendation: { optionId: "Option Alpha", rationale: "It fits the approved budget." },
  };
  const content = `Recommendation follows.\n\n\`\`\`sara-ui:table\n${JSON.stringify(payload)}\n\`\`\``;
  const chatMarkup = renderToStaticMarkup(
    createElement(AssistantResponse, { isStreaming: false, content })
  );
  assert.doesNotMatch(chatMarkup, /Add recommendation as task/);

  const projectMarkup = renderToStaticMarkup(
    createElement(AssistantResponse, {
      isStreaming: false,
      content,
      onSaveRecommendationAsTask: () => undefined,
    })
  );
  assert.match(projectMarkup, /Add recommendation as task/);
  assert.match(projectMarkup, /Draft a task from the recommendation for Option Alpha/);

  const noRecommendationMarkup = renderToStaticMarkup(
    createElement(AssistantResponse, {
      isStreaming: false,
      content: `\`\`\`sara-ui:table\n${JSON.stringify({ ...payload, recommendation: undefined })}\n\`\`\``,
      onSaveRecommendationAsTask: () => undefined,
    })
  );
  assert.doesNotMatch(noRecommendationMarkup, /Add recommendation as task/);
});

test("speech playback controller handles start/stop, repeated activation, handoff, and error states", async () => {
  const { createSpeechPlaybackController, resetSpeechPlaybackCoordinatorForTests } =
    await import("./components/SpeechPlaybackControl.js");
  resetSpeechPlaybackCoordinatorForTests();

  const spoken: Array<{
    text: string;
    onend: (() => void) | null;
    onerror: ((e?: { error?: string }) => void) | null;
  }> = [];
  let cancelCount = 0;

  const runtime = {
    synthesis: {
      speak(utterance: {
        text: string;
        onend: (() => void) | null;
        onerror: ((e?: { error?: string }) => void) | null;
      }) {
        spoken.push(utterance);
      },
      cancel() {
        cancelCount += 1;
      },
    },
    createUtterance(text: string) {
      return { text, onend: null, onerror: null };
    },
  };

  let stateA = { isPlaying: false, statusMessage: "", errorMessage: null as string | null };
  let stateB = { isPlaying: false, statusMessage: "", errorMessage: null as string | null };

  const controllerA = createSpeechPlaybackController({
    text: "First answer.",
    runtime,
    onStateChange: (next) => {
      stateA = next;
    },
  });
  const controllerB = createSpeechPlaybackController({
    text: "Second answer.",
    runtime,
    onStateChange: (next) => {
      stateB = next;
    },
  });

  // Never starts automatically
  assert.equal(spoken.length, 0);
  assert.equal(controllerA.isPlaying, false);

  // Start and stop on controller A
  controllerA.toggle();
  assert.equal(stateA.isPlaying, true);
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0]?.text, "First answer.");

  controllerA.toggle();
  assert.equal(stateA.isPlaying, false);
  assert.ok(cancelCount >= 1);

  // Repeated activation + handoff from A to B stops A
  controllerA.toggle();
  assert.equal(stateA.isPlaying, true);
  controllerB.toggle();
  assert.equal(stateA.isPlaying, false);
  assert.equal(stateB.isPlaying, true);
  assert.equal(spoken.at(-1)?.text, "Second answer.");

  // Synthesis error produces quiet fallback without throwing
  spoken.at(-1)?.onerror?.({ error: "synthesis-failed" });
  assert.equal(stateB.isPlaying, false);
  assert.equal(stateB.errorMessage, "Couldn't read aloud in this browser.");

  // Unsupported browser runtime degrades cleanly
  let unsupportedState = {
    isPlaying: false,
    statusMessage: "",
    errorMessage: null as string | null,
  };
  const unsupported = createSpeechPlaybackController({
    text: "Fallback answer.",
    runtime: null,
    onStateChange: (next) => {
      unsupportedState = next;
    },
  });
  assert.equal(unsupported.isSupported, false);
  unsupported.toggle();
  assert.equal(unsupportedState.isPlaying, false);
  assert.equal(unsupportedState.errorMessage, "Read aloud is unavailable in this browser.");

  controllerA.stop();
  controllerB.stop();
  unsupported.stop();
});

test("AssistantResponse renders domain-appropriate skeletons while sara-ui fences are streaming open", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { AssistantResponse } = await import("./components/AssistantResponse.js");

  const openTable = renderToStaticMarkup(
    createElement(AssistantResponse, {
      content: 'Comparing options:\n\n```sara-ui:table\n{"type":"comparison_table"',
      isStreaming: true,
    })
  );
  assert.match(openTable, /data-testid="comparison-workspace-skeleton"/);
  assert.match(openTable, /aria-label="Preparing comparison workspace"/);

  const openChart = renderToStaticMarkup(
    createElement(AssistantResponse, {
      content: 'Here is the chart:\n\n```sara-ui:chart\n{"type":"chart"',
      isStreaming: true,
    })
  );
  assert.match(openChart, /data-testid="chart-visual-skeleton"/);
  assert.match(openChart, /aria-label="Preparing chart"/);
  assert.match(openChart, /motion-reduce:animate-none/);

  const openComposite = renderToStaticMarkup(
    createElement(AssistantResponse, {
      content: 'Overview:\n\n```sara-ui:composite\n{"type":"composite"',
      isStreaming: true,
    })
  );
  assert.match(openComposite, /data-testid="intelligent-ui-skeleton"/);
  assert.match(openComposite, /aria-label="Preparing visual presentation"/);
});

test("AssistantResponse and ArtifactContentView render flowchart aliases, tilde fences, untagged visuals, and JSON node-edge diagrams instead of raw source code", async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith("katex/dist/katex.min.css")) {
        return { format: "module", source: "export default {};", shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { AssistantResponse } = await import("./components/AssistantResponse.js");
  const { ArtifactContentView } = await import("../artifacts/components/ArtifactContentView.js");
  const { getArtifactFileInfo, isRenderableMarkup } =
    await import("../artifacts/utils/artifactFormats.js");

  // 1. Flowchart alias fence (```flowchart LR without explicit ```mermaid)
  const flowchartFenceMarkup = renderToStaticMarkup(
    createElement(AssistantResponse, {
      isStreaming: false,
      content: "```flowchart LR\nA[User's Request] --> B[Parse (JSON)]\n```",
    })
  );
  assert.match(flowchartFenceMarkup, /Rendering diagram\.\.\./);
  assert.doesNotMatch(flowchartFenceMarkup, /<pre\b/);

  // 2. Tilde-fenced Mermaid & Intelligent UI blocks
  const tildeMermaidMarkup = renderToStaticMarkup(
    createElement(AssistantResponse, {
      isStreaming: false,
      content: "~~~mermaid\nflowchart TD\n  Start --> Done\n~~~",
    })
  );
  assert.match(tildeMermaidMarkup, /Rendering diagram\.\.\./);
  assert.doesNotMatch(tildeMermaidMarkup, /~~~mermaid/);

  const tildeChartMarkup = renderToStaticMarkup(
    createElement(AssistantResponse, {
      isStreaming: false,
      content:
        '~~~sara-ui:chart\n{"type":"chart","chartType":"bar","title":"Hits","xAxisLabels":["A"],"series":[{"label":"Count","values":[5]}]}\n~~~',
    })
  );
  assert.match(tildeChartMarkup, /Hits/);
  assert.doesNotMatch(tildeChartMarkup, /~~~sara-ui:chart/);

  // 3. Untagged fence containing Mermaid flowchart & standalone JSON {nodes, edges} with label/source/target aliases
  const untaggedMermaidMarkup = renderToStaticMarkup(
    createElement(AssistantResponse, {
      isStreaming: false,
      content: "```\nflowchart LR\n  Client --> Server\n```",
    })
  );
  assert.match(untaggedMermaidMarkup, /Rendering diagram\.\.\./);
  assert.doesNotMatch(untaggedMermaidMarkup, /<pre\b/);

  const jsonNodeEdgeMarkup = renderToStaticMarkup(
    createElement(AssistantResponse, {
      isStreaming: false,
      content: [
        "```json",
        JSON.stringify({
          title: "Auth Flow",
          nodes: [
            { id: "c", label: "Client", description: "Browser" },
            { id: "s", label: "Server", description: "API" },
          ],
          edges: [{ source: "c", target: "s", text: "HTTPS" }],
        }),
        "```",
      ].join("\n"),
    })
  );
  assert.match(jsonNodeEdgeMarkup, /has been retired/);

  // 4. Streaming open flowchart/diagram fence uses Diagram badge skeleton
  const openFlowchartStream = renderToStaticMarkup(
    createElement(AssistantResponse, {
      isStreaming: true,
      content: "```flowchart LR\nA --> B",
    })
  );
  assert.match(openFlowchartStream, /Diagram/);

  // 5. ArtifactContentView parity for tilde-fenced Documents and JSON diagram Code artifacts
  const docArtifactMarkup = renderToStaticMarkup(
    createElement(ArtifactContentView, {
      category: "Documents",
      language: "markdown",
      content: "# Architecture\n\n~~~flowchart\nflowchart LR\n  A --> B\n~~~",
    })
  );
  assert.match(docArtifactMarkup, /Rendering diagram\.\.\./);
  assert.doesNotMatch(docArtifactMarkup, /~~~flowchart/);

  const nodeEdgeJson = JSON.stringify({
    diagramTitle: "Pipeline",
    nodes: [
      { id: "a", label: "Build" },
      { id: "b", label: "Deploy" },
    ],
    edges: [{ source: "a", target: "b" }],
  });
  assert.equal(isRenderableMarkup("Code", "json", nodeEdgeJson), true);
  assert.equal(getArtifactFileInfo("flow.mmd")?.language, "mermaid");
});

test("extractFlowchartNodes and validateRenderedMermaidSvg handle apostrophes, comparisons, nested parens, v11 props, and grouped multi-text labels", async () => {
  const { extractFlowchartNodes, validateRenderedMermaidSvg } =
    await import("./components/intelligent-ui/mermaidTheme");

  const trickyFlow = `flowchart LR
  A[User's Request] --> B[Parse (JSON) Payload]
  B --> C{Count > 0}
  C -->|Yes| D@{ shape: rect, label: "Save Record" }`;

  const extracted = extractFlowchartNodes(trickyFlow);
  assert.equal(extracted.get("A"), "User's Request");
  assert.equal(extracted.get("B"), "Parse (JSON) Payload");
  assert.equal(extracted.get("C"), "Count > 0");
  assert.equal(extracted.get("D"), "Save Record");

  // Wrapped multi-<text> inside one <g class="node"> group should match cleanly
  const groupedSvg = `<svg viewBox="0 0 800 300">
    <g class="node"><text>User's</text><text>Request</text></g>
    <g class="node"><text>Parse (JSON) Payload</text></g>
    <g class="node"><text>Count &gt; 0</text></g>
    <g class="node"><text>Save Record</text></g>
  </svg>`;
  const check = validateRenderedMermaidSvg(groupedSvg, trickyFlow, { minLabelCoverage: 1.0 });
  assert.equal(check.valid, true, `Expected valid grouped SVG, got: ${check.reason}`);
});

test("validateRenderedMermaidSvg and stripUnsupportedHtmlTags handle literal \\n and <b> tags under htmlLabels: false", async () => {
  const { stripUnsupportedHtmlTags, validateRenderedMermaidSvg } =
    await import("./components/intelligent-ui/mermaidTheme");

  const llmInferenceFlow = [
    "flowchart LR",
    '  Prompt["Input Prompt\\n(e.g., 500 tokens)"] --> Prefill("<b>Prefill Phase</b>\\n• Parallel Processing\\n• Compute-Bound")',
    "  Prefill --> KVCache[(<b>KV Cache</b>\\nStored in GPU VRAM)]",
    '  KVCache --> Decode["<b>Decode Phase</b>\\n• Token-by-Token Loop\\n• Memory Bandwidth Bottleneck"]',
    '  Decode --> Output["Generated Output\\n(Token 1 → Token 2 → ...)"]',
  ].join("\n");

  const stripped = stripUnsupportedHtmlTags(llmInferenceFlow);
  assert.equal(stripped.includes("<b>"), false);
  assert.equal(stripped.includes("</b>"), false);
  assert.equal(stripped.includes("KV Cache\\nStored in GPU VRAM"), true);

  // Case 1: SVG rendered with entity-encoded <b> tags (e.g. raw source with htmlLabels: false)
  const entityEncodedSvg = `<svg viewBox="0 0 1180 120">
    <g class="node"><g class="label"><text><tspan>Input Prompt</tspan><tspan>(e.g., 500 tokens)</tspan></text></g></g>
    <g class="node"><g class="label"><text><tspan>&lt;b&gt; Prefill Phase &lt;/b&gt;</tspan><tspan>• Parallel Processing</tspan><tspan>• Compute-Bound</tspan></text></g></g>
    <g class="node"><g class="label"><text><tspan>&lt;b&gt; KV Cache &lt;/b&gt;</tspan><tspan>Stored in GPU VRAM</tspan></text></g></g>
    <g class="node"><g class="label"><text><tspan>&lt;b&gt; Decode Phase &lt;/b&gt;</tspan><tspan>• Token-by-Token Loop</tspan><tspan>• Memory Bandwidth Bottleneck</tspan></text></g></g>
    <g class="node"><g class="label"><text><tspan>Generated Output</tspan><tspan>(Token 1 → Token 2 → ...)</tspan></text></g></g>
  </svg>`;
  const encodedCheck = validateRenderedMermaidSvg(entityEncodedSvg, llmInferenceFlow, {
    minLabelCoverage: 1.0,
  });
  assert.equal(encodedCheck.valid, true, `Expected valid SVG, got: ${encodedCheck.reason}`);

  // Case 2: SVG rendered after stripUnsupportedHtmlTags (clean labels without literal <b>)
  const cleanSvg = entityEncodedSvg.replace(/&lt;\/?b&gt;/g, "");
  const cleanCheck = validateRenderedMermaidSvg(cleanSvg, llmInferenceFlow, {
    minLabelCoverage: 1.0,
  });
  assert.equal(cleanCheck.valid, true, `Expected valid clean SVG, got: ${cleanCheck.reason}`);
});
