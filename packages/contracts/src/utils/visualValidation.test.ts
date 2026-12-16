import assert from "node:assert/strict";
import test from "node:test";
import {
  ChartVisualPayloadSchema,
  CompositePresentationPayloadSchema,
  ExecutionPipelinePayloadSchema,
  GanttChartPayloadSchema,
  ProcessLifecyclePayloadSchema,
} from "../schemas/intelligentUi.js";
import {
  classifyVisualFence,
  classifyVisualRequest,
  extractFencedBlocks,
  normalizeVisualFences,
  prepareArtifactExportContent,
  sanitizeHtmlForPreview,
  sanitizeSvgMarkup,
  validateMermaidSource,
  validateVisualResponse,
} from "./visualValidation.js";

test("validates supported Mermaid diagram types and rejects malformed/truncated/unsafe input", () => {
  const validFlowchart = `flowchart TD
  Start["Receive user request with long descriptive label"] --> Check{"Is payload valid?"}
  Check -->|Yes| Render["Render diagram in Sara"]
  Check -->|No| Repair["Run bounded repair"]`;
  assert.equal(validateMermaidSource(validFlowchart).valid, true);

  const validSequence = `sequenceDiagram
  User->>API: Request diagram
  API-->>User: Validated visual`;
  assert.equal(validateMermaidSource(validSequence).valid, true);

  const validState = `stateDiagram-v2
  [*] --> Ready
  Ready --> Running: dispatch
  Running --> [*]`;
  assert.equal(validateMermaidSource(validState).valid, true);

  const validClass = `classDiagram
  class VisualValidator {
    +validate()
  }`;
  assert.equal(validateMermaidSource(validClass).valid, true);

  // Truncated / dangling edge
  const truncated = `flowchart LR
  A["Client"] --> B["Gateway"]
  B -->`;
  const truncatedRes = validateMermaidSource(truncated);
  assert.equal(truncatedRes.valid, false);
  assert.ok(truncatedRes.issues.some((i) => /incomplete edge/i.test(i)));

  // Unbalanced subgraph
  const unbalancedSubgraph = `flowchart TD
  subgraph Backend
    A[API] --> B[DB]`;
  assert.equal(validateMermaidSource(unbalancedSubgraph).valid, false);

  // Unclosed quote
  const unclosedQuote = `flowchart LR
  A["Unclosed label --> B[End]`;
  assert.equal(validateMermaidSource(unclosedQuote).valid, false);

  // Script injection
  const unsafe = `flowchart LR
  A["<script>alert(1)</script>"] --> B[End]`;
  const unsafeRes = validateMermaidSource(unsafe);
  assert.equal(unsafeRes.valid, false);
  assert.ok(unsafeRes.issues.some((i) => /disallowed script/i.test(i)));
});

test("normalizes compact single-line, 4-backtick, indented, and aliased visual fences", () => {
  const compactMermaid = '```mermaid flowchart LR; A["Read &amp; Parse"] --> B["Render"]```';
  const normalized = normalizeVisualFences(compactMermaid);
  assert.match(
    normalized,
    /^```mermaid\nflowchart LR\nA\["Read &amp; Parse"\] --> B\["Render"\]\n```$/
  );

  const fourBackticks = "````mermaid:flowchart\nflowchart TD\n  A[Start] --> B[End]\n````";
  const normFour = normalizeVisualFences(fourBackticks);
  assert.match(normFour, /^```mermaid\nflowchart TD\n {2}A\[Start\] --> B\[End\]\n```$/);

  const indented = "  ```mmd\n  sequenceDiagram\n    A->>B: ping\n  ```";
  const normIndented = normalizeVisualFences(indented);
  assert.match(normIndented, /^```mermaid\n {2}sequenceDiagram\n {4}A->>B: ping\n```$/);

  const compactJson =
    '```sara-ui:chart {"type":"chart","chartType":"bar","xAxisLabels":["A"],"series":[{"label":"S","values":[1]}]}```';
  const normJson = normalizeVisualFences(compactJson);
  assert.match(normJson, /^```sara-ui:chart\n\{.*"chartType":"bar".*\}\n```$/);
});

test("extractFencedBlocks detects unclosed truncated visual fences", () => {
  const unclosed = 'Here is the chart:\n\n```sara-ui:chart\n{"type":"chart","chartType":"bar"';
  const blocks = extractFencedBlocks(unclosed);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0]?.isClosed, false);
  assert.equal(blocks[0]?.language, "sara-ui:chart");
});

test("enforces semantic cross-reference rules in structured schemas", () => {
  // Diagram edge referencing undeclared node
  const badDiagram = CompositePresentationPayloadSchema.safeParse({
    type: "composite",
    title: "Broken graph",
    blocks: [
      {
        kind: "diagram",
        direction: "LR",
        nodes: [
          { id: "a", title: "Node A" },
          { id: "b", title: "Node B" },
        ],
        edges: [{ from: "a", to: "missing_node" }],
      },
    ],
  });
  assert.equal(badDiagram.success, false);

  // Gantt table referencing undeclared process
  const badGantt = GanttChartPayloadSchema.safeParse({
    type: "gantt",
    processes: [{ id: "P1", label: "P1", start: 0, end: 4, duration: 4 }],
    table: [{ id: "P2", burstTime: 4, completionTime: 4, turnaroundTime: 4, waitingTime: 0 }],
  });
  assert.equal(badGantt.success, false);

  // Lifecycle with invalid initialStateId
  const badLifecycle = ProcessLifecyclePayloadSchema.safeParse({
    type: "process_lifecycle",
    initialStateId: "nonexistent",
    states: [
      {
        id: "ready",
        name: "Ready",
        shortDesc: "Waiting",
        detailedExplanation: "Waiting for CPU",
        transitionsTo: [],
      },
    ],
  });
  assert.equal(badLifecycle.success, false);

  // Pipeline with duplicate stage IDs
  const badPipeline = ExecutionPipelinePayloadSchema.safeParse({
    type: "execution_pipeline",
    title: "Pipeline",
    technology: "Node",
    stages: [
      { id: "parse", title: "Parse", description: "Parse", internalMechanism: "AST" },
      { id: "parse", title: "Parse 2", description: "Dup", internalMechanism: "Dup" },
    ],
  });
  assert.equal(badPipeline.success, false);

  // Chart with blank whitespace label
  const badChart = ChartVisualPayloadSchema.safeParse({
    type: "chart",
    chartType: "bar",
    xAxisLabels: ["  "],
    series: [{ label: "Count", values: [5] }],
  });
  assert.equal(badChart.success, false);
});

test("validateVisualResponse rejects text-only presentation card when a diagram was requested", () => {
  const textOnlyCard = `\`\`\`sara-ui:composite
{"type":"composite","title":"Presentation","blocks":[{"kind":"text","body":"Just prose, no diagram."}]}
\`\`\``;
  const result = validateVisualResponse("Draw a flowchart diagram of OAuth2.", textOnlyCard);
  assert.equal(result.status, "needs_repair");
  assert.equal(result.hasOnlyTextPresentation, true);
  assert.equal(classifyVisualRequest("Draw a flowchart diagram of OAuth2."), "diagram");
});

test("a presentation that explicitly includes a diagram requires a diagram block", () => {
  const request = "Create a presentation with a diagram of the checkout flow.";
  const textOnlyCard = `\`\`\`sara-ui:composite
{"type":"composite","title":"Checkout flow","blocks":[{"kind":"text","title":"Overview","body":"The process includes payment and confirmation."}]}
\`\`\``;
  const textOnlyResult = validateVisualResponse(request, textOnlyCard);
  assert.equal(classifyVisualRequest(request), "presentation");
  assert.equal(textOnlyResult.status, "needs_repair");
  assert.match(textOnlyResult.issues.join(" "), /did not include.*diagram/i);

  const diagramCard = `\`\`\`sara-ui:composite
{"type":"composite","title":"Checkout flow","blocks":[{"kind":"diagram","title":"Checkout flow","direction":"LR","nodes":[{"id":"cart","title":"Cart"},{"id":"payment","title":"Payment"}],"edges":[{"from":"cart","to":"payment","label":"Submit"}]}]}
\`\`\``;
  assert.equal(validateVisualResponse(request, diagramCard).status, "valid");
});

test("a chart alone does not satisfy a requested diagram in a presentation", () => {
  const request = "Create a presentation including a diagram of the checkout flow.";
  const chartOnlyCard = `\`\`\`sara-ui:composite
{"type":"composite","title":"Checkout flow","blocks":[{"kind":"chart","chart":{"type":"chart","chartType":"bar","title":"Steps","xAxisLabels":["Cart","Payment"],"series":[{"label":"Count","values":[1,1]}]}}]}
\`\`\``;
  const result = validateVisualResponse(request, chartOnlyCard);
  assert.equal(result.status, "needs_repair");
  assert.match(result.issues.join(" "), /did not include.*diagram/i);
});

test("plain presentation requests still accept a text-only presentation", () => {
  const request = "Create a presentation on Raft consensus.";
  const textOnlyCard = `\`\`\`sara-ui:composite
{"type":"composite","title":"Raft consensus","blocks":[{"kind":"text","title":"Overview","body":"Raft is a consensus algorithm."}]}
\`\`\``;
  assert.equal(validateVisualResponse(request, textOnlyCard).status, "valid");
});

test("sanitizeHtmlForPreview and sanitizeSvgMarkup strip scripts, event handlers, and unsafe URLs", () => {
  const dirtyHtml = `<div onclick="alert(1)"><script>steal()</script><a href="javascript:evil()">Click</a><iframe src="https://evil.test"></iframe><p>Safe text</p></div>`;
  const cleanHtml = sanitizeHtmlForPreview(dirtyHtml);
  assert.doesNotMatch(cleanHtml, /<script/i);
  assert.doesNotMatch(cleanHtml, /onclick=/i);
  assert.doesNotMatch(cleanHtml, /javascript:/i);
  assert.doesNotMatch(cleanHtml, /<iframe/i);
  assert.match(cleanHtml, /Safe text/);

  const dirtySvg = `<svg viewBox="0 0 100 100" onload="alert(1)"><script>x()</script><foreignObject><div>bad</div></foreignObject><a xlink:href="https://evil.test/x"><rect width="10" height="10"/></a><text x="10" y="20">Label</text></svg>`;
  const cleanSvg = sanitizeSvgMarkup(dirtySvg);
  assert.doesNotMatch(cleanSvg, /<script/i);
  assert.doesNotMatch(cleanSvg, /onload=/i);
  assert.doesNotMatch(cleanSvg, /foreignObject/i);
  assert.doesNotMatch(cleanSvg, /https:\/\/evil\.test/i);
  assert.match(cleanSvg, /Label/);
});

test("[audit #7] normalizeVisualFences handles info-string metadata, header-on-fence-line Mermaid, CommonMark nesting, indented code, and idempotency", () => {
  // 1. Info-string metadata after language (e.g. title="Auth Flow")
  const withInfoMeta = '````mermaid title="Auth Flow"\nflowchart TD\n  A[Start] --> B[End]\n````';
  const normInfo = normalizeVisualFences(withInfoMeta);
  assert.equal(normInfo, "```mermaid\nflowchart TD\n  A[Start] --> B[End]\n```");

  // 2. Compact Mermaid with header on fence line and body on following lines
  const headerOnFenceLine = '```mermaid flowchart TD\n  A["Login"] --> B["Verify"]\n```';
  const normHeader = normalizeVisualFences(headerOnFenceLine);
  assert.equal(normHeader, '```mermaid\nflowchart TD\n  A["Login"] --> B["Verify"]\n```');

  // 3. CommonMark closing fence rule: nested ``` inside 4-backtick composite fence must NOT close outer fence
  const nestedTicksInComposite = [
    "````sara-ui:composite",
    "{",
    '  "type": "composite",',
    '  "title": "Code Example",',
    '  "blocks": [{ "kind": "text", "body": "Example:\\n```\\nconst x = 1;\\n```" }]',
    "}",
    "````",
  ].join("\n");
  const normNested = normalizeVisualFences(nestedTicksInComposite);
  const extracted = extractFencedBlocks(normNested);
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0]?.isClosed, true);
  assert.match(extracted[0]?.body ?? "", /const x = 1;/);

  // 4. Indented Markdown code block (4 spaces) must NOT be corrupted
  const indentedMarkdownCode =
    "Here is prose.\n\n    ```mermaid\n    not a real fence\n    ```\n\nMore prose.";
  assert.equal(normalizeVisualFences(indentedMarkdownCode), indentedMarkdownCode);

  // 5. Idempotency + prose preservation
  const samples = [withInfoMeta, headerOnFenceLine, nestedTicksInComposite, indentedMarkdownCode];
  for (const sample of samples) {
    const once = normalizeVisualFences(sample);
    const twice = normalizeVisualFences(once);
    assert.equal(twice, once, "normalizeVisualFences must be idempotent");
  }
  const withProse = `Intro with \`inline\` & symbols.\n\n${headerOnFenceLine}\n\nOutro paragraph unchanged.`;
  const normProse = normalizeVisualFences(withProse);
  assert.ok(normProse.startsWith("Intro with `inline` & symbols.\n\n"));
  assert.ok(normProse.endsWith("\n\nOutro paragraph unchanged."));
});

test("[audit #3] validateVisualResponse accepts all valid frontend-normalized aliases without repair", () => {
  const cases: Array<{ name: string; request: string; fence: string }> = [
    {
      name: "chart with data:[{name,value}]",
      request: "Plot a pie chart of market share",
      fence:
        '```sara-ui:chart\n{"chartType":"pie","title":"Market Share","data":[{"name":"Brand A","value":65},{"name":"Brand B","value":35}]}\n```',
    },
    {
      name: "multi-series single-point pie",
      request: "Chart atmospheric gas composition",
      fence:
        '```sara-ui:chart\n{"type":"chart","chartType":"pie","title":"Dry Air","xAxisLabels":["N2","O2"],"series":[{"label":"N2","values":[78]},{"label":"O2","values":[22]}]}\n```',
    },
    {
      name: "gantt with burst instead of duration",
      request: "Draw a gantt chart for FCFS scheduling",
      fence:
        '```sara-ui:gantt\n{"title":"FCFS","processes":[{"id":"P1","burst":5},{"id":"P2","burst":3}]}\n```',
    },
    {
      name: "array with eliminate_left action",
      request: "Visualize binary search array",
      fence:
        '```sara-ui:array\n{"type":"array","array":[2,5,8,12],"target":8,"steps":[{"step":1,"low":0,"high":3,"mid":1,"action":"eliminate_left","explanation":"discard left"}]}\n```',
    },
    {
      name: "lifecycle with dictionary states",
      request: "Draw a process lifecycle diagram",
      fence:
        '```sara-ui:lifecycle\n{"title":"OS Lifecycle","states":{"new":{"title":"New","description":"Created"},"ready":{"title":"Ready","description":"Waiting"}}}\n```',
    },
    {
      name: "provider-wrapped visualization envelope on non-composite chart",
      request: "Show a bar chart of scores",
      fence:
        '```sara-ui:chart\n{"visualization":{"type":"chart","chartType":"bar","title":"Scores","xAxisLabels":["A","B"],"series":[{"label":"Score","values":[10,20]}]}}\n```',
    },
  ];

  for (const tc of cases) {
    const res = validateVisualResponse(tc.request, tc.fence);
    assert.equal(
      res.status,
      "valid",
      `${tc.name} should validate without repair, got issues: ${res.issues.join("; ")}`
    );
  }
});

test("[audit #2] HTML and SVG sanitizers neutralize full XSS bypass corpus using a real DOM parser", () => {
  const htmlBypasses: Array<{ name: string; input: string }> = [
    { name: "unclosed script", input: "<div>Hello</div><script>alert(1)" },
    { name: "nested script", input: "<scr<script>ipt>alert(1)</scr</script>ipt><p>Safe</p>" },
    {
      name: "entity-encoded javascript href",
      input: '<a href="&#106;avascript:alert(1)">Click</a>',
    },
    {
      name: "style breakout script",
      input: "<style>p{color:red}</style><script>alert(1)</script><p>OK</p>",
    },
    { name: "mixed case onerror", input: '<ImG sRc="x" OnErRoR="alert(1)" />' },
    { name: "null byte in script", input: "<scr\u0000ipt>alert(1)</script><p>Clean</p>" },
    {
      name: "iframe embed object form meta link base",
      input:
        '<iframe src="https://evil.test"></iframe><object data="x"></object><embed src="x"><form action="https://evil.test"></form><meta http-equiv="refresh" content="0;url=https://evil.test"><link rel="stylesheet" href="https://evil.test"><base href="https://evil.test"><p>Safe</p>',
    },
  ];

  for (const tc of htmlBypasses) {
    const out = sanitizeHtmlForPreview(tc.input);
    assert.doesNotMatch(out, /<\s*script\b/i, `${tc.name}: script tag survived -> ${out}`);
    assert.doesNotMatch(out, /\bon[a-z]+\s*=/i, `${tc.name}: event handler survived -> ${out}`);
    assert.doesNotMatch(out, /javascript\s*:/i, `${tc.name}: javascript URL survived -> ${out}`);
    assert.doesNotMatch(
      out,
      /&#106;avascript/i,
      `${tc.name}: entity-encoded javascript URL survived -> ${out}`
    );
    assert.doesNotMatch(
      out,
      /<\s*(?:iframe|object|embed|form|meta|link|base)\b/i,
      `${tc.name}: forbidden tag survived -> ${out}`
    );
  }

  const svgBypasses: Array<{ name: string; input: string }> = [
    {
      name: "animate targeting href",
      input:
        '<svg viewBox="0 0 10 10"><a href="#ok"><animate attributeName="href" to="javascript:alert(1)" /><rect width="10" height="10"/></a></svg>',
    },
    {
      name: "set targeting xlink:href",
      input:
        '<svg viewBox="0 0 10 10"><a href="#ok"><set attributeName="xlink:href" to="javascript:alert(1)" /><rect width="10" height="10"/></a></svg>',
    },
    {
      name: "use with data:image/svg+xml",
      input: '<svg viewBox="0 0 10 10"><use href="data:image/svg+xml;base64,PHN2Zz4=" /></svg>',
    },
    {
      name: "use with external https href",
      input: '<svg viewBox="0 0 10 10"><use xlink:href="https://evil.test/x.svg#id" /></svg>',
    },
    {
      name: "foreignObject script",
      input:
        '<svg viewBox="0 0 10 10"><foreignObject><div onload="alert(1)"><script>alert(1)</script></div></foreignObject><text x="1" y="5">Visible</text></svg>',
    },
    {
      name: "onload mixed case",
      input: '<svg viewBox="0 0 10 10" OnLoAd="alert(1)"><text x="1" y="5">Visible</text></svg>',
    },
  ];

  for (const tc of svgBypasses) {
    const out = sanitizeSvgMarkup(tc.input);
    assert.doesNotMatch(out, /<\s*script\b/i, `${tc.name}: script survived -> ${out}`);
    assert.doesNotMatch(out, /\bon[a-z]+\s*=/i, `${tc.name}: event handler survived -> ${out}`);
    assert.doesNotMatch(out, /javascript\s*:/i, `${tc.name}: javascript URL survived -> ${out}`);
    assert.doesNotMatch(
      out,
      /<\s*(?:foreignObject|animate|set)\b/i,
      `${tc.name}: forbidden SVG tag survived -> ${out}`
    );
    assert.doesNotMatch(
      out,
      /data:image\/svg\+xml|https:\/\/evil\.test/i,
      `${tc.name}: unsafe SVG href survived -> ${out}`
    );
  }

  // Internal fragment #id on <use> MUST still work for valid SVG
  const validSvg =
    '<svg viewBox="0 0 20 20"><defs><circle id="dot" r="5"/></defs><use href="#dot"/><text x="2" y="10">Safe</text></svg>';
  const cleanValid = sanitizeSvgMarkup(validSvg);
  assert.match(cleanValid, /#dot/);
  assert.match(cleanValid, /Safe/);

  // Exported HTML and SVG must be sanitized and HTML must include restrictive CSP
  const exportedHtml = prepareArtifactExportContent("<p>Hi</p><script>alert(1)</script>", "html");
  assert.doesNotMatch(exportedHtml, /<script/i);
  assert.match(exportedHtml, /Content-Security-Policy/);
  assert.match(exportedHtml, /script-src 'none'/);
  const exportedSvg = prepareArtifactExportContent(
    '<svg onload="alert(1)"><text>OK</text></svg>',
    "svg"
  );
  assert.doesNotMatch(exportedSvg, /onload=/i);
  assert.match(exportedSvg, /OK/);
});

test("[audit #6] classifyVisualRequest achieves high precision and recall across >=40 positive and >=40 negative prompts", () => {
  const positives: Array<{
    prompt: string;
    expected: "diagram" | "chart" | "presentation" | "visual";
  }> = [
    { prompt: "Draw a flowchart of OAuth2 authorization code flow", expected: "diagram" },
    { prompt: "Create a sequence diagram for TLS 1.3 handshake", expected: "diagram" },
    { prompt: "Show me a state diagram of an OS process lifecycle", expected: "diagram" },
    { prompt: "Generate a class diagram for a library management system", expected: "diagram" },
    { prompt: "Make an ER diagram for an e-commerce schema", expected: "diagram" },
    { prompt: "Build an architecture diagram for a microservices backend", expected: "diagram" },
    { prompt: "Sketch a mind map of machine learning subfields", expected: "diagram" },
    { prompt: "Draw a Gantt chart for FCFS CPU scheduling", expected: "diagram" },
    { prompt: "Give me a pipeline diagram of a 5-stage RISC CPU", expected: "diagram" },
    { prompt: "Diagram the TCP 3-way handshake", expected: "diagram" },
    { prompt: "Render a flowchart for binary search", expected: "diagram" },
    { prompt: "Illustrate the HTTP request lifecycle as a diagram", expected: "diagram" },
    { prompt: "Can you draw a lifecycle diagram for React hooks?", expected: "diagram" },
    { prompt: "Please produce a sequence diagram showing JWT refresh", expected: "diagram" },
    { prompt: "Map out the CI/CD workflow in a flowchart", expected: "diagram" },
    { prompt: "Plot a bar chart comparing Q1-Q4 revenue: 10, 20, 30, 40", expected: "chart" },
    { prompt: "Create a line chart of monthly active users", expected: "chart" },
    {
      prompt: "Show a pie chart of dry air composition (78% N2, 21% O2, 1% Ar)",
      expected: "chart",
    },
    { prompt: "Generate a doughnut chart for browser market share", expected: "chart" },
    { prompt: "Make an area chart of memory usage over time", expected: "chart" },
    { prompt: "Graph y = x^2 from -5 to 5", expected: "chart" },
    { prompt: "Plot the latency percentiles p50=12ms, p95=45ms, p99=120ms", expected: "chart" },
    { prompt: "Chart the quarterly churn rates for 2025", expected: "chart" },
    { prompt: "Build a scatter plot of study hours vs exam score", expected: "chart" },
    { prompt: "Render a bar chart for algorithm runtimes", expected: "chart" },
    { prompt: "Display a radar chart of model benchmarks", expected: "chart" },
    { prompt: "Create a presentation on Raft consensus", expected: "presentation" },
    { prompt: "Build a slide deck summarizing Kubernetes networking", expected: "presentation" },
    { prompt: "Make an infographic about HTTP/3 vs HTTP/2", expected: "presentation" },
    { prompt: "Generate slides for a 5-minute pitch on Sara", expected: "presentation" },
    { prompt: "Design a storyboard for onboarding a new user", expected: "presentation" },
    { prompt: "Prepare a presentation card comparing SQL and NoSQL", expected: "presentation" },
    { prompt: "Turn these notes into a slide deck", expected: "presentation" },
    { prompt: "Visualize binary search on [2, 5, 8, 12, 16] for target 12", expected: "visual" },
    { prompt: "Explain Docker containers visually", expected: "visual" },
    { prompt: "Give me a visual breakdown of how DNS resolution works", expected: "visual" },
    { prompt: "Create a visualization of bubble sort", expected: "visual" },
    { prompt: "Show visually how virtual memory paging maps addresses", expected: "visual" },
    { prompt: "Walk me through Git rebase with a visual", expected: "visual" },
    { prompt: "Provide a visual overview of Transformer self-attention", expected: "visual" },
    { prompt: "Make a visual summary of CAP theorem", expected: "visual" },
  ];

  const negatives: string[] = [
    "What is a Gantt chart?",
    "Explain what a Venn diagram is",
    "What is a bipartite graph in graph theory?",
    "Why is visual memory important?",
    "At present, how does TLS 1.3 work?",
    "Present me with 3 pros and cons of GraphQL",
    "What is the difference between a bar chart and a histogram?",
    "Define a directed acyclic graph",
    "How do you prove Euler's formula for planar graphs?",
    "What are the main types of UML diagrams?",
    "In the present day, why do databases use B-trees?",
    "Tell me about the history of pie charts",
    "What does a state diagram represent in software engineering?",
    "Why do we use sequence diagrams in design reviews?",
    "Explain graph coloring and chromatic number",
    "What is a flowchart used for in programming?",
    "How does Dijkstra's shortest path algorithm work on weighted graphs?",
    "Can you explain the visual cortex in neuroscience?",
    "What makes a good technical presentation?",
    "Tips for giving a confident conference presentation",
    "How do I structure slides for an investor pitch?",
    "What is the time complexity of depth-first search on a graph?",
    "When should I choose a line chart over a scatter plot?",
    "Explain the concept of a mind map and who invented it",
    "What is an ER diagram in DBMS?",
    "Describe how a class diagram differs from an object diagram",
    "Is a tree always a connected acyclic graph?",
    "What are the drawbacks of using too many charts in a report?",
    "How does the human visual system process color?",
    "Compare depth-first and breadth-first traversal in graph theory",
    "What is the present value of an annuity?",
    "Present a brief argument for static typing in TypeScript",
    "What is a visual novel in Japanese media?",
    "Explain the role of a storyboard artist in animation",
    "Why is a Gantt chart hard to maintain in Agile?",
    "What is a knowledge graph?",
    "How do graph neural networks aggregate neighbor features?",
    "List 5 common mistakes when designing infographics",
    "What does 'visual regression testing' mean?",
    "How do I debug a React component that won't re-render?",
    "Summarize the key ideas of the Raft paper in plain text",
  ];

  assert.ok(positives.length >= 40, "Must have >= 40 positive cases");
  assert.ok(negatives.length >= 40, "Must have >= 40 negative cases");

  const falseNegatives: string[] = [];
  for (const tc of positives) {
    const got = classifyVisualRequest(tc.prompt);
    if (got !== tc.expected) {
      falseNegatives.push(`"${tc.prompt}" -> got ${got}, expected ${tc.expected}`);
    }
  }

  const falsePositives: string[] = [];
  for (const prompt of negatives) {
    const got = classifyVisualRequest(prompt);
    if (got !== "none") {
      falsePositives.push(`"${prompt}" -> got ${got}, expected none`);
    }
  }

  assert.equal(
    falsePositives.length,
    0,
    `False positives (${falsePositives.length}):\n${falsePositives.join("\n")}`
  );
  assert.equal(
    falseNegatives.length,
    0,
    `False negatives (${falseNegatives.length}):\n${falseNegatives.join("\n")}`
  );
});

test("[audit #11] ChartVisualPayloadSchema rejects all-zero pie and doughnut charts", () => {
  const zeroPie = ChartVisualPayloadSchema.safeParse({
    type: "chart",
    chartType: "pie",
    title: "Empty Share",
    xAxisLabels: ["A", "B"],
    series: [{ label: "Share", values: [0, 0] }],
  });
  assert.equal(zeroPie.success, false, "All-zero pie chart must be rejected at contract level");

  const zeroDoughnut = ChartVisualPayloadSchema.safeParse({
    type: "chart",
    chartType: "doughnut",
    title: "Empty Doughnut",
    xAxisLabels: ["A", "B"],
    series: [{ label: "Share", values: [0, 0] }],
  });
  assert.equal(
    zeroDoughnut.success,
    false,
    "All-zero doughnut chart must be rejected at contract level"
  );
});

test("[audit #12] ProcessLifecyclePayloadSchema rejects transitions referencing undeclared targetStateId", () => {
  const badTransition = ProcessLifecyclePayloadSchema.safeParse({
    type: "process_lifecycle",
    initialStateId: "ready",
    states: [
      {
        id: "ready",
        name: "Ready",
        shortDesc: "Waiting",
        detailedExplanation: "Waiting for CPU",
        transitionsTo: [{ targetStateId: "ghost_state", eventLabel: "Dispatch" }],
      },
    ],
  });
  assert.equal(
    badTransition.success,
    false,
    "Transition to undeclared targetStateId must be rejected"
  );
});

test("[audit #2] SVG and HTML sanitizers block CSS url() exfiltration, @import, expression(), and escaped CSS bypasses", () => {
  const cssExfilCases: Array<{ name: string; input: string; mode: "svg" | "html" }> = [
    {
      name: "SVG <style> url() exfiltration",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><style>.node { background-image: url("https://evil.test/exfil?x=1"); fill: #1e293b; }</style><rect class="node" width="50" height="50"/><text x="10" y="20">OK</text></svg>',
    },
    {
      name: "SVG <style> @import exfiltration",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><style>@import url("https://evil.test/steal.css"); .a { fill: red; }</style><text x="10" y="20">OK</text></svg>',
    },
    {
      name: "SVG <style> @import bare string",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><style>@import "https://evil.test/steal.css"; text { fill: #000; }</style><text x="10" y="20">OK</text></svg>',
    },
    {
      name: "SVG <style> CSS hex-escaped url()",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><style>rect { background: \\75\\72\\6c(https://evil.test/leak); }</style><text x="10" y="20">OK</text></svg>',
    },
    {
      name: "SVG <style> expression() and behavior",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><style>rect { width: expression(alert(1)); behavior: url(evil.htc); }</style><text x="10" y="20">OK</text></svg>',
    },
    {
      name: "SVG inline style attribute url() exfiltration",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><rect style="background: url(https://evil.test/p.png); fill: #1e293b;" width="50" height="50"/><text x="10" y="20">OK</text></svg>',
    },
    {
      name: "HTML inline style attribute url() exfiltration",
      mode: "html",
      input:
        '<div style="background-image: url(https://evil.test/track.gif); color: black;">Safe</div>',
    },
  ];

  for (const tc of cssExfilCases) {
    const out = tc.mode === "svg" ? sanitizeSvgMarkup(tc.input) : sanitizeHtmlForPreview(tc.input);
    assert.doesNotMatch(
      out,
      /https:\/\/evil\.test/i,
      `${tc.name}: external URL survived -> ${out}`
    );
    assert.doesNotMatch(out, /@import/i, `${tc.name}: @import survived -> ${out}`);
    assert.doesNotMatch(out, /\bexpression\s*\(/i, `${tc.name}: expression() survived -> ${out}`);
    assert.doesNotMatch(out, /\bbehavior\s*:/i, `${tc.name}: behavior: survived -> ${out}`);
  }

  // Safe Mermaid SVG <style> rules (colors, fonts, strokes, internal filter url(#id)) must remain functional
  const safeMermaidSvg =
    '<svg viewBox="0 0 100 100"><style>.node rect { fill: #1e293b; stroke: none; } .edgePath path { marker-end: url(#arrow); }</style><defs><marker id="arrow"/></defs><rect class="node" width="40" height="20"/><text x="5" y="15">Safe</text></svg>';
  const cleanSafe = sanitizeSvgMarkup(safeMermaidSvg);
  assert.match(cleanSafe, /#1e293b/);
  assert.match(cleanSafe, /url\(#arrow\)/);
  assert.match(cleanSafe, /Safe/);
});

test("[audit #6] held-out >=60-prompt evaluation (terse, colloquial, and adversarial prompts)", () => {
  const heldOutPositives: Array<{
    prompt: string;
    expected: "diagram" | "chart" | "presentation" | "visual";
  }> = [
    { prompt: "sequence diagram for login", expected: "diagram" },
    { prompt: "flowchart: signup -> verify -> done", expected: "diagram" },
    { prompt: "gantt for a 6-week launch", expected: "diagram" },
    { prompt: "compare SQL vs NoSQL in a table", expected: "visual" },
    { prompt: "bar chart: Q1 10, Q2 20, Q3 35", expected: "chart" },
    {
      prompt: "pie chart of browser share (Chrome 65%, Safari 18%, Firefox 17%)",
      expected: "chart",
    },
    { prompt: "ER diagram: users, orders, items", expected: "diagram" },
    { prompt: "state diagram of an e-commerce order", expected: "diagram" },
    { prompt: "class diagram for a bank account", expected: "diagram" },
    { prompt: "architecture diagram for a realtime chat app", expected: "diagram" },
    { prompt: "mind map of system design topics", expected: "diagram" },
    { prompt: "line chart showing CPU load over 24h", expected: "chart" },
    { prompt: "doughnut chart: iOS 55%, Android 45%", expected: "chart" },
    { prompt: "area chart of daily signups this month", expected: "chart" },
    { prompt: "scatter plot: latency vs throughput", expected: "chart" },
    { prompt: "radar chart comparing 3 LLMs on speed, cost, quality", expected: "chart" },
    { prompt: "infographic: HTTP/2 vs HTTP/3", expected: "presentation" },
    { prompt: "slide deck on vector databases", expected: "presentation" },
    { prompt: "presentation: Q3 engineering roadmap", expected: "presentation" },
    { prompt: "storyboard for passwordless checkout", expected: "presentation" },
    { prompt: "visual breakdown of TLS 1.3", expected: "visual" },
    { prompt: "diagram of DNS lookup", expected: "diagram" },
    { prompt: "flowchart for refund approval", expected: "diagram" },
    { prompt: "gantt chart: Design 2w, Build 3w, QA 1w", expected: "diagram" },
    { prompt: "pipeline diagram for CI/CD", expected: "diagram" },
    { prompt: "lifecycle diagram of a Kubernetes pod", expected: "diagram" },
    { prompt: "comparison table of Postgres vs MySQL vs SQLite", expected: "visual" },
    { prompt: "put Redis vs Memcached into a comparison table", expected: "visual" },
    { prompt: "can I get a flowchart of JWT refresh?", expected: "diagram" },
    { prompt: "need a bar chart for latency: p50=10, p95=40, p99=95", expected: "chart" },
    { prompt: "need a sequence diagram for Stripe webhooks", expected: "diagram" },
    { prompt: "quick visual overview of consistent hashing", expected: "visual" },
  ];

  const heldOutNegatives: string[] = [
    "is a sequence diagram better than a flowchart?",
    "compare SQL vs NoSQL",
    "what is a table of contents?",
    "explain how signup -> verify -> done works",
    "why do teams use gantt charts for a 6-week launch?",
    "what should go into a slide deck for Series A?",
    "difference between pie chart and doughnut chart",
    "how do I read a scatter plot?",
    "in HTML, how do I style a table?",
    "what is a hash table in data structures?",
    "how does routing table lookup work in IPv4?",
    "when is an ER diagram normalized to 3NF?",
    "pros and cons of microservices architecture",
    "explain the difference between REST and gRPC",
    "what is a truth table in boolean algebra?",
    "how do SQL table locks affect concurrency?",
    "why does my chart library flicker on resize?",
    "what is a lookup table in embedded systems?",
    "how do you write a good architecture decision record?",
    "can a state machine have unreachable states?",
    "what is the history of the Gantt chart?",
    "how do I export a PowerPoint presentation to PDF?",
    "explain bipartite matching in graph theory",
    "what is a page table in virtual memory?",
    "difference between a flowchart and pseudocode",
    "how do I center a div in CSS?",
    "what does visual acuity 20/20 mean?",
    "why are radar charts sometimes misleading?",
    "explain database partitioning and sharding",
    "how do I add a column to a Postgres table?",
    "what is a symbol table in a compiler?",
    "how does an index speed up a database table scan?",
  ];

  assert.ok(heldOutPositives.length + heldOutNegatives.length >= 60);

  let tp = 0;
  let fn = 0;
  let fp = 0;
  const fnList: string[] = [];
  const fpList: string[] = [];

  for (const tc of heldOutPositives) {
    const got = classifyVisualRequest(tc.prompt);
    if (got === tc.expected) {
      tp += 1;
    } else {
      fn += 1;
      fnList.push(`"${tc.prompt}" -> got ${got}, expected ${tc.expected}`);
    }
  }
  for (const prompt of heldOutNegatives) {
    const got = classifyVisualRequest(prompt);
    if (got !== "none") {
      fp += 1;
      fpList.push(`"${prompt}" -> got ${got}, expected none`);
    }
  }

  const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
  assert.equal(
    fp,
    0,
    `Held-out false positives (${fp}), precision=${(precision * 100).toFixed(1)}%:\n${fpList.join("\n")}`
  );
  assert.equal(
    fn,
    0,
    `Held-out false negatives (${fn}), recall=${(recall * 100).toFixed(1)}%:\n${fnList.join("\n")}`
  );
});

test("[audit #2] CSS allowlist drops image-set, -webkit-image-set, cursor:url(), @font-face, @namespace, element(), attr(), comment-split tokens, and unicode escapes", () => {
  const allowlistBypasses: Array<{
    name: string;
    input: string;
    mode: "svg" | "html";
    forbidden: RegExp;
  }> = [
    {
      name: "image-set() exfiltration",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><style>rect { background-image: image-set("https://evil.test/a.png" 1x); }</style><text>OK</text></svg>',
      forbidden: /image-set|evil\.test/i,
    },
    {
      name: "-webkit-image-set() exfiltration",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><style>rect { background: -webkit-image-set("https://evil.test/b.png" 1x); }</style><text>OK</text></svg>',
      forbidden: /-webkit-image-set|evil\.test/i,
    },
    {
      name: "cursor: url() exfiltration",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><style>svg { cursor: url(https://evil.test/c.cur), auto; }</style><text>OK</text></svg>',
      forbidden: /cursor|evil\.test/i,
    },
    {
      name: "@font-face exfiltration",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><style>@font-face { font-family: leak; src: url("https://evil.test/f.woff2"); } text { font-family: leak; }</style><text>OK</text></svg>',
      forbidden: /@font-face|evil\.test/i,
    },
    {
      name: "@namespace rule",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><style>@namespace url(http://www.w3.org/1999/xhtml); text { fill: #0f172a; }</style><text>OK</text></svg>',
      forbidden: /@namespace/i,
    },
    {
      name: "element() CSS function",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><style>rect { background: element(#secret); }</style><text>OK</text></svg>',
      forbidden: /element\(/i,
    },
    {
      name: "attr() CSS function",
      mode: "html",
      input: '<div style="background: attr(data-url url); color: #0f172a;">OK</div>',
      forbidden: /attr\(/i,
    },
    {
      name: "CSS comment splitting url() token",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><style>rect { background: u/**/rl(https://evil.test/split.png); fill: #1e293b; }</style><text>OK</text></svg>',
      forbidden: /evil\.test|u\/\*|\burl\(/i,
    },
    {
      name: "CSS comment splitting @import token",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><style>@im/**/port "https://evil.test/s.css"; text { fill: #0f172a; }</style><text>OK</text></svg>',
      forbidden: /evil\.test|import/i,
    },
    {
      name: "CSS unicode escape for @import and url()",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><style>\\000040import "https://evil.test/u.css"; rect { background: \\75\\72\\6c(https://evil.test/u.png); }</style><text>OK</text></svg>',
      forbidden: /evil\.test|import/i,
    },
    {
      name: "non-allowlisted property dropped",
      mode: "svg",
      input:
        '<svg viewBox="0 0 100 100"><style>text { content: "hijack"; fill: #0f172a; }</style><text>OK</text></svg>',
      forbidden: /content\s*:/i,
    },
  ];

  for (const tc of allowlistBypasses) {
    const out = tc.mode === "svg" ? sanitizeSvgMarkup(tc.input) : sanitizeHtmlForPreview(tc.input);
    assert.doesNotMatch(out, tc.forbidden, `${tc.name}: unsafe CSS survived -> ${out}`);
    assert.match(out, /OK/);
  }

  // Real Mermaid + Sara theme CSS properties and functions MUST survive intact
  const mermaidRealCss = `<svg viewBox="0 0 300 200"><style>
    .node rect { fill: #1e293b; stroke: transparent; rx: 8px; ry: 8px; filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.10)) !important; transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1) !important; }
    .sara-dark-node text { font-family: ui-sans-serif, system-ui, sans-serif; font-size: 12.5px; font-weight: 600; fill: #ffffff !important; }
    .edgePath path { stroke: #64748b; stroke-width: 1.75px; stroke-dasharray: 4 4; marker-end: url(#arrow); }
  </style><defs><marker id="arrow"/></defs><g class="node sara-dark-node"><rect width="100" height="40"/><text>Mermaid OK</text></g></svg>`;
  const cleanMermaid = sanitizeSvgMarkup(mermaidRealCss);
  assert.match(cleanMermaid, /fill:\s*#1e293b/i);
  assert.match(cleanMermaid, /drop-shadow\(/i);
  assert.match(cleanMermaid, /cubic-bezier\(/i);
  assert.match(cleanMermaid, /marker-end:\s*url\(#arrow\)/i);
  assert.match(cleanMermaid, /Mermaid OK/);
});

test("classifyVisualFence handles untagged json ripple_calculator and validateVisualResponse catches invalid a2ui/openui", () => {
  const rippleJson = JSON.stringify({
    type: "ripple_calculator",
    title: "Ohm's Law",
    expression: "current * resistance",
    resultLabel: "Voltage (V)",
    inputs: [
      { id: "current", label: "Current (A)", initialValue: 2, min: 0, max: 50 },
      { id: "resistance", label: "Resistance (Ω)", initialValue: 10, min: 1, max: 1000 },
    ],
  });
  const classified = classifyVisualFence("json", rippleJson, true);
  assert.equal(classified.kind, "intelligent-ui");

  const brokenA2ui = [
    "```a2ui",
    '{"version":"v0.9.1","createSurface":{"surfaceId":"bad","catalogId":"https://evil.example/catalog.json"}}',
    '{"version":"v0.9.1","updateComponents":{"surfaceId":"bad","components":[]}}',
    "```",
  ].join("\n");
  const a2uiCheck = validateVisualResponse("Explain event loop", brokenA2ui);
  assert.equal(a2uiCheck.status, "needs_repair");

  const brokenOpenUi = [
    "```openui",
    'root = Presentation("Broken", null, [x])',
    'x = Text("X", @Run(mutation))',
    "```",
  ].join("\n");
  const openUiCheck = validateVisualResponse("Explain event loop", brokenOpenUi);
  assert.equal(openUiCheck.status, "needs_repair");
});

test("regression: SVG CSS scoping, multi-line Mermaid init, negated visual request, and sara-ui:openui", () => {
  const svgWithHostCss = `<svg viewBox="0 0 100 100"><style>body { display: none; } .node rect { fill: #0f172a; }</style><g class="node"><rect width="10" height="10"/></g></svg>`;
  const cleanSvg = sanitizeSvgMarkup(svgWithHostCss);
  assert.doesNotMatch(cleanSvg, /body\s*\{/i);
  assert.match(cleanSvg, /\.node rect/i);

  const multilineInitMermaid = [
    "%%{init: {",
    "  'theme': 'base'",
    "}}%%",
    "flowchart LR",
    "  A[Start] --> B[End]",
  ].join("\n");
  assert.equal(validateMermaidSource(multilineInitMermaid).valid, true);

  assert.equal(classifyVisualRequest("Don't draw a diagram of OAuth2."), "none");

  const validSaraOpenUi = [
    "```sara-ui:openui",
    'root = Presentation("Event Loop", null, [stepOne]);',
    'stepOne = Text("Call Stack", "Runs synchronous frames.");',
    "```",
  ].join("\n");
  assert.equal(validateVisualResponse("Explain event loop", validSaraOpenUi).status, "valid");

  const snakeCaseRiskScenario = [
    "```sara-ui:composite",
    JSON.stringify({
      type: "composite",
      title: "Supplier delay review",
      blocks: [
        {
          kind: "risk_scenario",
          title: "Supplier delay",
          risk: { title: "Late shipment", basis: "Port congestion", likelihood: "medium" },
          baseline: { finish_date: "2026-06-30" },
          scenarios: [
            { id: "delay-14", title: "14-day delay", delay_calendar_days: 14, budget_delta: 2000 },
          ],
        },
      ],
    }),
    "```",
  ].join("\n");
  assert.equal(
    validateVisualResponse("Compare risk scenario", snakeCaseRiskScenario).status,
    "valid"
  );
});

test("Mermaid fence aliases, diagram headers, tilde fences, and untagged fences normalize and classify accurately", () => {
  // Wrapper aliases
  for (const lang of ["mermaidjs", "mermaid-flowchart", "mermaid_sequence", "mermaid:v2", "mmd"]) {
    const fenced = `\`\`\`${lang}\nsequenceDiagram\n  Alice->>Bob: Hello\n\`\`\``;
    const norm = normalizeVisualFences(fenced);
    assert.equal(norm, "```mermaid\nsequenceDiagram\n  Alice->>Bob: Hello\n```");
    assert.equal(
      classifyVisualFence(lang, "sequenceDiagram\n  Alice->>Bob: Hello").kind,
      "mermaid"
    );
  }

  // Header-as-fence-language without header in body -> prepends header
  const headerAliases: Array<{ fenceLang: string; body: string; expectedHeader: string }> = [
    { fenceLang: "flowchart LR", body: "  A[Start] --> B[End]", expectedHeader: "flowchart LR" },
    { fenceLang: "flowchart-v2 TD", body: "  A --> B", expectedHeader: "flowchart-v2 TD" },
    { fenceLang: "flowchart-elk LR", body: "  A --> B", expectedHeader: "flowchart-elk LR" },
    { fenceLang: "graph TD", body: "  A --> B", expectedHeader: "graph TD" },
    { fenceLang: "sequenceDiagram", body: "  User->>API: Call", expectedHeader: "sequenceDiagram" },
    { fenceLang: "classDiagram-v2", body: "  class Order", expectedHeader: "classDiagram-v2" },
    { fenceLang: "stateDiagram-v2", body: "  [*] --> Idle", expectedHeader: "stateDiagram-v2" },
    { fenceLang: "erDiagram", body: "  USER ||--o{ ORDER : places", expectedHeader: "erDiagram" },
    { fenceLang: "mindmap", body: "  root((Core))\n    Leaf", expectedHeader: "mindmap" },
    { fenceLang: "timeline", body: "  2024 : Launch\n  2025 : Scale", expectedHeader: "timeline" },
    { fenceLang: "gitGraph", body: "  commit\n  branch main", expectedHeader: "gitGraph" },
    {
      fenceLang: "quadrantChart",
      body: "  title Matrix\n  x-axis Low --> High",
      expectedHeader: "quadrantChart",
    },
    {
      fenceLang: "journey",
      body: "  title Day\n  section AM\n    Coffee: 5: Me",
      expectedHeader: "journey",
    },
  ];

  for (const tc of headerAliases) {
    const fenced = `\`\`\`${tc.fenceLang}\n${tc.body}\n\`\`\``;
    const norm = normalizeVisualFences(fenced);
    assert.equal(
      norm,
      `\`\`\`mermaid\n${tc.expectedHeader}\n${tc.body}\n\`\`\``,
      `normalize failed for ${tc.fenceLang}`
    );
    assert.equal(normalizeVisualFences(norm), norm, `idempotency failed for ${tc.fenceLang}`);

    const directClassified = classifyVisualFence(tc.fenceLang, tc.body, true);
    assert.equal(directClassified.kind, "mermaid");
    if (directClassified.kind === "mermaid") {
      assert.ok(directClassified.chart.startsWith(`${tc.expectedHeader}\n`));
    }
    assert.equal(validateVisualResponse("Draw a diagram", fenced).status, "valid");
  }

  // Header-as-fence-language when body already starts with header -> no duplication
  const noDup = normalizeVisualFences("```flowchart\nflowchart TD\n  A --> B\n```");
  assert.equal(noDup, "```mermaid\nflowchart TD\n  A --> B\n```");

  // Compact single-line header fence
  const compactHeader = normalizeVisualFences("```flowchart LR; A[In] --> B[Out]```");
  assert.equal(compactHeader, "```mermaid\nflowchart LR\nA[In] --> B[Out]\n```");

  // diagram / sara-ui:diagram / sara-ui:flowchart / json:diagram / json:flowchart with Mermaid vs JSON
  for (const lang of [
    "diagram",
    "sara-ui:diagram",
    "sara-ui:flowchart",
    "json:diagram",
    "json:flowchart",
  ]) {
    const mermaidBody =
      '%%{init: {"theme": "base"}}%%\n%% leading comment\nflowchart LR\n  A --> B';
    const norm = normalizeVisualFences(`\`\`\`${lang}\n${mermaidBody}\n\`\`\``);
    assert.equal(norm, `\`\`\`mermaid\n${mermaidBody}\n\`\`\``);
    assert.equal(classifyVisualFence(lang, mermaidBody).kind, "mermaid");
  }

  const jsonDiagramBody = JSON.stringify({
    nodes: [
      { id: "a", label: "Client" },
      { id: "b", label: "Server" },
    ],
    edges: [{ source: "a", target: "b", text: "HTTP" }],
  });
  assert.equal(classifyVisualFence("sara-ui:diagram", jsonDiagramBody).kind, "intelligent-ui");
  assert.equal(classifyVisualFence("json:diagram", jsonDiagramBody).kind, "intelligent-ui");

  // Untagged Mermaid vs plain prose starting with "Graph"
  const untaggedMermaid = "```\nflowchart LR\n  A[Client] --> B[Server]\n```";
  assert.equal(
    normalizeVisualFences(untaggedMermaid),
    "```mermaid\nflowchart LR\n  A[Client] --> B[Server]\n```"
  );
  assert.equal(classifyVisualFence("", "sequenceDiagram\n  A->>B: Hi").kind, "mermaid");

  const proseWithGraph =
    "```\nGraph algorithms are foundational.\nBreadth-first search explores level by level.\n```";
  assert.equal(normalizeVisualFences(proseWithGraph), proseWithGraph);
  assert.equal(
    classifyVisualFence(
      "",
      "Graph algorithms are foundational.\nBreadth-first search explores level by level."
    ).kind,
    "code"
  );

  // Tilde fences: CommonMark extraction + normalizing visual tilde fences + preserving non-visual tilde fences
  const mixedTildes = [
    "~~~~mermaid",
    "flowchart TD",
    "~~~",
    "  A[Start] --> B[End]",
    "~~~~",
    "",
    "~~~python",
    "print('hello')",
    "~~~",
    "",
    "~~~json",
    '{"name": "plain-config", "port": 3000}',
    "~~~",
    "",
    "~~~flowchart LR",
    "  X[One] --> Y[Two]",
    "~~~",
  ].join("\n");

  const extractedBefore = extractFencedBlocks(mixedTildes);
  assert.equal(extractedBefore.length, 4);
  assert.equal(extractedBefore[0]?.isClosed, true);
  assert.equal(extractedBefore[0]?.language, "mermaid");
  assert.match(extractedBefore[0]?.body ?? "", /~~~/);
  assert.equal(extractedBefore[1]?.language, "python");
  assert.equal(extractedBefore[2]?.language, "json");
  assert.equal(extractedBefore[3]?.language, "flowchart LR");

  const normMixed = normalizeVisualFences(mixedTildes);
  assert.match(normMixed, /^```mermaid\nflowchart TD\n~~~\n {2}A\[Start\] --> B\[End\]\n```/m);
  assert.match(normMixed, /~~~python\nprint\('hello'\)\n~~~/);
  assert.match(normMixed, /~~~json\n\{"name": "plain-config", "port": 3000\}\n~~~/);
  assert.match(normMixed, /```mermaid\nflowchart LR\n {2}X\[One\] --> Y\[Two\]\n```/);
  assert.equal(normalizeVisualFences(normMixed), normMixed);

  // Unclosed tilde fence detection
  const unclosedTilde = '~~~sara-ui:chart\n{"type":"chart"';
  const unclosedBlocks = extractFencedBlocks(unclosedTilde);
  assert.equal(unclosedBlocks.length, 1);
  assert.equal(unclosedBlocks[0]?.isClosed, false);
});

test("JSON visual classification supports expanded structures and untagged visual JSON without hijacking plain JSON", () => {
  const visualPayloads: Array<{ name: string; request: string; obj: Record<string, unknown> }> = [
    {
      name: "standalone nodes/edges",
      request: "Draw a diagram of auth",
      obj: {
        nodes: [
          { id: "u", label: "User" },
          { id: "s", label: "Server" },
        ],
        edges: [{ source: "u", target: "s", text: "POST /login" }],
      },
    },
    {
      name: "slides array",
      request: "Create a presentation on caching",
      obj: {
        title: "Caching",
        slides: [{ heading: "L1", content: "In-memory cache." }],
      },
    },
    {
      name: "headers + rows",
      request: "Compare SQL and NoSQL in a table",
      obj: {
        title: "SQL vs NoSQL",
        headers: ["Database", "Model"],
        rows: [
          ["Postgres", "Relational"],
          ["MongoDB", "Document"],
        ],
      },
    },
    {
      name: "timeline gantt",
      request: "Draw a gantt chart",
      obj: {
        title: "CPU Schedule",
        timeline: [{ id: "P1", start: 0, end: 3, duration: 3 }],
      },
    },
    {
      name: "top-level kind=risk_scenario",
      request: "Visualize supplier risk",
      obj: {
        kind: "risk_scenario",
        title: "Supplier delay",
        risk: { title: "Late shipment", basis: "Port congestion", likelihood: "medium" },
        baseline: { finish_date: "2026-06-30" },
        scenarios: [
          { id: "delay-14", title: "14-day delay", delay_calendar_days: 14, budget_delta: 2000 },
        ],
      },
    },
    {
      name: "top-level kind=questionnaire",
      request: "Show a visual questionnaire",
      obj: {
        kind: "questionnaire",
        question: "Preferred deployment?",
        choices: ["Vercel", "Self-hosted"],
      },
    },
  ];

  for (const tc of visualPayloads) {
    const rawJson = JSON.stringify(tc.obj);
    assert.equal(
      classifyVisualFence("json", rawJson, true).kind,
      "intelligent-ui",
      `${tc.name} (json)`
    );
    assert.equal(
      classifyVisualFence("", rawJson, true).kind,
      "intelligent-ui",
      `${tc.name} (untagged)`
    );
    assert.equal(
      validateVisualResponse(tc.request, `\`\`\`json\n${rawJson}\n\`\`\``).status,
      "valid",
      `${tc.name} validate json`
    );
    assert.equal(
      validateVisualResponse(tc.request, `\`\`\`\n${rawJson}\n\`\`\``).status,
      "valid",
      `${tc.name} validate untagged`
    );
  }

  // diagram/code fields in json fence
  assert.equal(
    classifyVisualFence("json", JSON.stringify({ diagram: "flowchart LR\n  A --> B" }), true).kind,
    "intelligent-ui"
  );
  assert.equal(
    classifyVisualFence("json", JSON.stringify({ code: "sequenceDiagram\n  A->>B: Ping" }), true)
      .kind,
    "intelligent-ui"
  );
  // options + questions & question + choices in json fence
  assert.equal(
    classifyVisualFence(
      "json",
      JSON.stringify({ options: [{ id: "a" }], questions: [{ id: "q1" }] }),
      true
    ).kind,
    "intelligent-ui"
  );
  assert.equal(
    classifyVisualFence("json", JSON.stringify({ question: "Pick?", choices: ["A", "B"] }), true)
      .kind,
    "intelligent-ui"
  );

  // Non-visual JSON in untagged fence must stay "code"
  assert.equal(classifyVisualFence("", '{"name":"app","version":"1.0.0"}', true).kind, "code");
  assert.equal(classifyVisualFence("", '{"code":"NOT_FOUND","status":404}', true).kind, "code");
  assert.equal(classifyVisualFence("", "[1, 2, 3]", true).kind, "code");
  assert.equal(
    validateVisualResponse("Explain error codes", '```\n{"code":"NOT_FOUND"}\n```').status,
    "not_visual"
  );
});

test("validateMermaidSource handles inline comments, multi-line quoted labels, and end-with-comment subgraphs", () => {
  const validWithCommentsAndMultiline = [
    "flowchart TD",
    "  subgraph Backend %% service tier",
    '    A["Line 1',
    '    Line 2 (100%%)"] --> B["Done"] %% edge note',
    "  end %% close backend",
  ].join("\n");
  assert.equal(validateMermaidSource(validWithCommentsAndMultiline).valid, true);

  const danglingBeforeComment = ["flowchart LR", "  A --> B", "  B --> %% truncated here"].join(
    "\n"
  );
  const danglingRes = validateMermaidSource(danglingBeforeComment);
  assert.equal(danglingRes.valid, false);
  assert.ok(danglingRes.issues.some((i) => /incomplete edge/i.test(i)));

  const unclosedMultilineQuote = [
    "flowchart TD",
    '  A["Line 1',
    "  Line 2 without closing quote] --> B[End]",
  ].join("\n");
  const unclosedRes = validateMermaidSource(unclosedMultilineQuote);
  assert.equal(unclosedRes.valid, false);
  assert.ok(unclosedRes.issues.some((i) => /unclosed quoted label/i.test(i)));

  const commentWithQuote = [
    "flowchart LR",
    '  A["Safe"] --> B["Also Safe"] %% ignore "unmatched quote in comment',
  ].join("\n");
  assert.equal(validateMermaidSource(commentWithQuote).valid, true);
});

test("classifyVisualFence and validateVisualResponse handle svg fences", () => {
  const closedSvg = classifyVisualFence(
    "svg",
    '<svg viewBox="0 0 100 100"><rect width="100" height="100"/></svg>',
    true
  );
  assert.deepEqual(closedSvg, {
    kind: "svg",
    svg: '<svg viewBox="0 0 100 100"><rect width="100" height="100"/></svg>',
    isTruncated: false,
  });

  const truncatedSvg = classifyVisualFence("svg", '<svg viewBox="0 0 100 100">', false);
  assert.deepEqual(truncatedSvg, {
    kind: "svg",
    svg: '<svg viewBox="0 0 100 100">',
    isTruncated: true,
  });

  const validation = validateVisualResponse(
    "give me like a chessboard .not like meramaid diagram",
    '```svg\n<svg viewBox="0 0 100 100"><rect width="10" height="10"/></svg>\n```'
  );
  assert.equal(validation.status, "valid");
  assert.ok(validation.validVisualTypes.includes("svg"));
});

test("normalizeVisualFences splits a visual fence opener glued to the end of prose", () => {
  const json =
    '{ "type": "composite", "title": "Audit", "blocks": [ { "kind": "text", "body": "Uses `TranscriptEvents`" } ] }';
  const input = `The full report is ready.\`\`\`sara-ui:composite\n${json}\n\`\`\`\n\n### Executive Summary\n\nDone.`;
  const blocks = extractFencedBlocks(normalizeVisualFences(input));
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0]?.language, "sara-ui:composite");
  assert.equal(blocks[0]?.body.trim(), json);
  assert.match(normalizeVisualFences(input), /^The full report is ready\.\n/);
  assert.match(normalizeVisualFences(input), /\n### Executive Summary\n/);
});

test("normalizeVisualFences closes visual JSON whose closing fence is glued to the last brace", () => {
  const input =
    'Intro.\n```sara-ui:composite\n{ "type": "composite", "blocks": [] }```Trailing note.\n\n## Next';
  const normalized = normalizeVisualFences(input);
  const blocks = extractFencedBlocks(normalized);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0]?.body.trim(), '{ "type": "composite", "blocks": [] }');
  assert.match(normalized, /\n```\n\nTrailing note\.\n\n## Next$/);
});

test("normalizeVisualFences leaves inline prose mentions of fence languages alone", () => {
  const input = "Wrap diagrams in a ```mermaid``` fence please.";
  assert.equal(normalizeVisualFences(input), input);
});
