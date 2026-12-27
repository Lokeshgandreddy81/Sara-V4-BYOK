import assert from "node:assert/strict";
import test from "node:test";
import { canonicalizeCompositePresentationFences } from "@charan-interiors/contracts";
import { finalizePresentationResponse } from "./presentationDelivery.js";

test("keeps an already-valid presentation without another provider call", async () => {
  const valid = `\`\`\`sara-ui:composite
{"type":"composite","title":"Queue flow","blocks":[{"kind":"text","body":"Persist before acknowledging."}]}
\`\`\``;
  let repairCalls = 0;

  const result = await finalizePresentationResponse(
    "Make a presentation about durable queues.",
    valid,
    async () => {
      repairCalls += 1;
      return "";
    }
  );

  assert.equal(canonicalizeCompositePresentationFences(result).presentationCount, 1);
  assert.equal(repairCalls, 0);
});

test("preserves a valid Mermaid diagram instead of replacing it with a text card", async () => {
  const diagram = `Here is the flow.\n\n\`\`\`mermaid\nflowchart TD\n  A[Start] --> B[Finish]\n\`\`\``;
  let repairCalls = 0;
  const result = await finalizePresentationResponse("Give me a flow chart.", diagram, async () => {
    repairCalls += 1;
    return "";
  });

  assert.equal(result, diagram);
  assert.equal(repairCalls, 0);
});

test("preserves a valid sara-ui:chart without unnecessary repair", async () => {
  const chart = `\`\`\`sara-ui:chart
{"type":"chart","chartType":"bar","title":"Latency","xAxisLabels":["P50","P99"],"series":[{"label":"ms","values":[12,84]}]}
\`\`\``;
  let repairCalls = 0;
  const result = await finalizePresentationResponse(
    "Plot a bar chart of P50=12ms and P99=84ms.",
    chart,
    async () => {
      repairCalls += 1;
      return "";
    }
  );

  assert.equal(repairCalls, 0);
  assert.match(result, /sara-ui:chart/);
});

test("keeps comparison visuals when a stale option ID has a valid row label alias", async () => {
  const comparison = `\`\`\`sara-ui:table
{"type":"comparison_table","title":"PostgreSQL vs MongoDB","columns":[{"key":"integrity","header":"Data integrity"}],"criteria":[{"id":"integrity","name":"Data integrity","weight":8,"direction":"higher"}],"rows":[{"id":"postgres-id","name":"PostgreSQL","integrity":"Strong"},{"id":"mongo-id","name":"MongoDB","integrity":"Flexible"}],"cells":[{"optionId":"stale-postgres-id","option":"PostgreSQL","criterionId":"integrity","value":"Strong","score":9},{"optionId":"stale-mongo-id","option_name":"MongoDB","criterionId":"integrity","value":"Flexible","score":7}],"recommendation":{"optionId":"PostgreSQL","rationale":"The model is relational."}}
\`\`\``;
  let repairCalls = 0;

  const result = await finalizePresentationResponse(
    "Compare PostgreSQL and MongoDB with adjustable weights and recommend one.",
    comparison,
    async () => {
      repairCalls += 1;
      return "";
    }
  );

  assert.equal(repairCalls, 0);
  assert.match(result, /```sara-ui:table/);
  assert.doesNotMatch(result, /Visual could not be rendered/i);
});

test("repairs an unsupported visual envelope into the canonical presentation contract", async () => {
  const draft = '```sara-ui:unknown\n{"sections":[]}\n```';
  const repaired = `\`\`\`sara-ui:composite
{"type":"composite","title":"Safe submissions","blocks":[{"kind":"steps","steps":[{"title":"Write","body":"Persist the submission."},{"title":"Confirm","body":"Acknowledge only after commit."}]}]}
\`\`\``;

  const result = await finalizePresentationResponse(
    "Present a design for safe submissions.",
    draft,
    async () => repaired
  );

  const canonical = canonicalizeCompositePresentationFences(result);
  assert.equal(canonical.presentationCount, 1);
  assert.match(canonical.content, /sara-ui:composite/);
});

test("never silently replaces a failed diagram with a text-only Presentation card", async () => {
  let repairCalls = 0;
  const result = await finalizePresentationResponse(
    "Draw a flowchart diagram of durable queues.",
    "A durable queue stores the submission before the system confirms it.\n\n```mermaid\nflowchart TD\n  A -->\n```",
    async () => {
      repairCalls += 1;
      throw new Error("repair unavailable");
    }
  );

  assert.equal(repairCalls, 2);
  assert.equal(canonicalizeCompositePresentationFences(result).presentationCount, 0);
  assert.match(result, /durable queue stores the submission/);
  assert.match(result, /Visual could not be rendered/i);
});

test("rejects a text-only Presentation card for a diagram request and repairs it into a real diagram", async () => {
  const textOnlyDraft = `\`\`\`sara-ui:composite
{"type":"composite","title":"Presentation","blocks":[{"kind":"text","body":"Steps A then B."}]}
\`\`\``;
  let repairCalls = 0;
  const result = await finalizePresentationResponse(
    "Draw an architecture diagram of the API gateway.",
    textOnlyDraft,
    async () => {
      repairCalls += 1;
      return `\`\`\`mermaid\nflowchart LR\n  Client["Client"] --> Gateway["API Gateway"]\n\`\`\``;
    }
  );

  assert.equal(repairCalls, 1);
  assert.match(result, /```mermaid/);
  assert.match(result, /API Gateway/);
});

test("preserves honest missing-data prose when user requests a chart without data", async () => {
  const honestProse =
    "I cannot plot a chart because no actual sales data was provided. Share the numbers and labels and I will plot them.";
  let repairCalls = 0;
  const result = await finalizePresentationResponse(
    "Make a bar chart of our Q4 sales.",
    honestProse,
    async () => {
      repairCalls += 1;
      return "";
    }
  );

  assert.equal(repairCalls, 0);
  assert.equal(result, honestProse);
});

test("detects truncated visual output via finishReason and repairs it", async () => {
  const truncated =
    "Here is the sequence:\n\n```mermaid\nsequenceDiagram\n  Client->>Server: Request";
  let sawTruncatedFlag = false;
  const result = await finalizePresentationResponse(
    "Draw a sequence diagram for login.",
    truncated,
    async (ctx) => {
      sawTruncatedFlag = Boolean(ctx?.hasTruncatedFence);
      return `\`\`\`mermaid\nsequenceDiagram\n  Client->>Server: POST /login\n  Server-->>Client: 200 OK\n\`\`\``;
    },
    { finishReason: "MAX_TOKENS" }
  );

  assert.equal(sawTruncatedFlag, true);
  assert.match(result, /Server-->>Client: 200 OK/);
});

test("marks interrupted prose as incomplete instead of silently presenting it as complete", async () => {
  const result = await finalizePresentationResponse(
    "Explain how virtual memory works.",
    "Virtual memory lets an operating system",
    async () => "",
    { finishReason: "STREAM_INTERRUPTED" }
  );

  assert.match(result, /Virtual memory lets an operating system/);
  assert.match(result, /stream was interrupted; this answer may be incomplete/i);
});

test("does not make a second model call for ordinary prose requests", async () => {
  let repairCalls = 0;
  const draft = "Explain durable queues in a paragraph.";

  const result = await finalizePresentationResponse("Explain durable queues.", draft, async () => {
    repairCalls += 1;
    return "";
  });

  assert.equal(result, draft);
  assert.equal(repairCalls, 0);
});

test("keeps a Markdown comparison table when an optional structured table stays invalid", async () => {
  const readableTable = [
    "Laptop comparison:",
    "",
    "| Feature | MacBook Air | Dell XPS |",
    "| --- | --- | --- |",
    "| Price | $999 | $1,199 |",
    "| Battery | Up to 18 hours | Up to 16 hours |",
    "",
    "Recommendation: choose the MacBook Air for most students.",
  ].join("\n");
  const invalidStructuredTable = `${readableTable}\n\n\`\`\`sara-ui:table\n{"type":"comparison_table","title":"Laptop comparison","columns":[{"key":"price","header":"Price"}],"rows":[]}\n\`\`\``;

  const result = await finalizePresentationResponse(
    "Compare the MacBook Air and Dell XPS 13 for a student. Show a compact comparison table and recommend one.",
    invalidStructuredTable,
    async () => invalidStructuredTable,
    { maxRepairAttempts: 1 }
  );

  assert.match(result, /\| Feature \| MacBook Air \| Dell XPS \|/);
  assert.match(result, /Recommendation: choose the MacBook Air/);
  assert.doesNotMatch(result, /sara-ui:table|Visual could not be rendered|rows: Too small/i);
});

test("keeps a plain Markdown comparison table with zero repair calls or visual error notice", async () => {
  const markdownAnswer = [
    "Here is the comparison:",
    "",
    "| Tool | Latest Release | Date |",
    "| --- | --- | --- |",
    "| Next.js | 15.3 | Apr 2025 |",
    "| Vite | 6.3 | Apr 2025 |",
  ].join("\n");

  let repairCalls = 0;
  const result = await finalizePresentationResponse(
    "Summarize the comparison in a short table with source links.",
    markdownAnswer,
    async () => {
      repairCalls += 1;
      return markdownAnswer;
    }
  );

  assert.equal(repairCalls, 0);
  assert.equal(result, markdownAnswer);
  assert.doesNotMatch(result, /Visual could not be rendered|No valid supported visual block/i);
});

test("[audit #3] triggers zero repair calls for valid normalized alias payloads", async () => {
  const aliases = [
    {
      req: "Plot a pie chart of market share",
      draft:
        '```sara-ui:chart\n{"chartType":"pie","title":"Market Share","data":[{"name":"A","value":65},{"name":"B","value":35}]}\n```',
    },
    {
      req: "Draw a gantt chart for FCFS",
      draft:
        '```sara-ui:gantt\n{"title":"FCFS","processes":[{"id":"P1","burst":5},{"id":"P2","burst":3}]}\n```',
    },
    {
      req: "Visualize binary search array",
      draft:
        '```sara-ui:array\n{"type":"array","array":[2,5,8,12],"target":8,"steps":[{"step":1,"low":0,"high":3,"mid":1,"action":"eliminate_left","explanation":"go right"}]}\n```',
    },
    {
      req: "Help me explore compound interest",
      draft:
        '```sara-ui:ripple\n{"type":"ripple_calculator","title":"Compound Interest","expression":"principal * (1 + rate)","resultLabel":"Total","inputs":[{"id":"principal","label":"Principal","initialValue":100,"min":10,"max":1000,"step":10},{"id":"rate","label":"Rate","initialValue":0.05,"min":0.01,"max":0.5,"step":0.01}]}\n```',
    },
  ];
  for (const item of aliases) {
    let repairCalls = 0;
    const out = await finalizePresentationResponse(item.req, item.draft, async () => {
      repairCalls += 1;
      return "";
    });
    assert.equal(repairCalls, 0, `Expected 0 repair calls for ${item.req}`);
    assert.ok(out.length > 0);
  }
});

test("[audit #4] slow repair times out on its own budget, emits status, and preserves original prose", async () => {
  const statuses: string[] = [];
  const draft =
    "Here is the explanation of TCP handshakes.\n\n```mermaid\nflowchart TD\n  A -->\n```";
  const result = await finalizePresentationResponse(
    "Draw a flowchart of TCP handshakes.",
    draft,
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return "```mermaid\nflowchart TD\n  A[SYN] --> B[SYN-ACK]\n```";
    },
    {
      maxRepairAttempts: 1,
      repairTimeoutMs: 25,
      onStatus: (status) => statuses.push(status),
    }
  );

  assert.ok(statuses.length >= 1, "Expected repair status event to be emitted");
  assert.match(result, /Here is the explanation of TCP handshakes\./);
  assert.match(result, /Visual could not be rendered/i);
});

test("aborting the request signal cancels an in-flight visual repair", async () => {
  const requestController = new AbortController();
  let repairSignalAborted = false;
  let repairStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    repairStarted = resolve;
  });
  const draft = "Intro.\n\n```mermaid\nflowchart TD\n  A -->\n```";
  const resultPromise = finalizePresentationResponse(
    "Draw a flowchart.",
    draft,
    async (context) => {
      repairStarted();
      await new Promise<void>((resolve) => {
        context?.signal.addEventListener(
          "abort",
          () => {
            repairSignalAborted = true;
            resolve();
          },
          { once: true }
        );
      });
      return "";
    },
    { maxRepairAttempts: 1, repairTimeoutMs: 1_000, signal: requestController.signal }
  );

  await started;
  requestController.abort();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const completedPromptly = await Promise.race([
    resultPromise.then(() => true),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), 100);
    }),
  ]);
  if (timer) clearTimeout(timer);
  assert.equal(completedPromptly, true);
  const result = await resultPromise;

  assert.equal(repairSignalAborted, true);
  assert.match(result, /Visual could not be rendered/i);
});

test("[audit #9] stripBrokenVisualFences preserves valid sibling visual blocks and trailing prose on fallback", async () => {
  // 1. Valid Mermaid + broken JSON chart -> valid Mermaid MUST survive when repair fails
  const mixedDraft = [
    "Overview of the architecture:",
    "",
    "```mermaid",
    "flowchart LR",
    '  Client["Client"] --> API["API Gateway"]',
    "```",
    "",
    "```sara-ui:chart",
    '{"type":"chart","chartType":"bar","xAxisLabels":["A"],"series":[{"label":"ms","values":[broken',
    "```",
  ].join("\n");

  const mixedResult = await finalizePresentationResponse(
    "Draw an architecture diagram and chart.",
    mixedDraft,
    async () => {
      throw new Error("repair failed");
    },
    { maxRepairAttempts: 1 }
  );

  assert.match(
    mixedResult,
    /```mermaid[\s\S]*API Gateway[\s\S]*```/,
    "Valid sibling Mermaid block must survive"
  );
  assert.doesNotMatch(mixedResult, /"values":\[broken/, "Broken JSON fence must be stripped");
  assert.match(mixedResult, /Visual could not be rendered/i);

  // 2. Unclosed broken fence followed by a prose paragraph after a blank line -> trailing prose MUST survive
  const unclosedWithProse = [
    "Intro paragraph.",
    "",
    "```sara-ui:chart",
    '{"type":"chart","chartType":"bar","title":"Cut off',
    "",
    "Key takeaway: Latency drops by 40% after caching is enabled.",
  ].join("\n");

  const unclosedResult = await finalizePresentationResponse(
    "Plot a bar chart of latency.",
    unclosedWithProse,
    async () => {
      throw new Error("repair failed");
    },
    { maxRepairAttempts: 1 }
  );

  assert.match(unclosedResult, /Intro paragraph\./);
  assert.match(unclosedResult, /Key takeaway: Latency drops by 40% after caching is enabled\./);
  assert.doesNotMatch(unclosedResult, /"title":"Cut off/);
});

test("repairs broken untagged json ripple calculator and strips cleanly on fallback", async () => {
  const brokenJsonRipple = [
    "Explore kinetic energy interactively:",
    "",
    "```json",
    '{"expression":"0.5 * mass * velocity * velocity","resultLabel":"Kinetic Energy","inputs":[{"id":"mass","label":"Mass","initialValue":10,"min":1,"max":100}]}',
    "```",
  ].join("\n");

  let repairCalls = 0;
  const repaired = await finalizePresentationResponse(
    "Help me explore kinetic energy",
    brokenJsonRipple,
    async () => {
      repairCalls += 1;
      return [
        "Explore kinetic energy interactively:",
        "",
        "```sara-ui:ripple",
        '{"type":"ripple_calculator","title":"Kinetic Energy","expression":"0.5 * mass * velocity * velocity","resultLabel":"Energy (J)","inputs":[{"id":"mass","label":"Mass (kg)","initialValue":10,"min":1,"max":100},{"id":"velocity","label":"Velocity (m/s)","initialValue":5,"min":1,"max":50}]}',
        "```",
      ].join("\n");
    },
    { maxRepairAttempts: 1 }
  );

  assert.equal(repairCalls, 1);
  assert.match(repaired, /```sara-ui:ripple/);

  const fallback = await finalizePresentationResponse(
    "Help me explore kinetic energy",
    brokenJsonRipple,
    async () => {
      throw new Error("repair failed");
    },
    { maxRepairAttempts: 1 }
  );

  assert.match(fallback, /Explore kinetic energy interactively:/);
  assert.doesNotMatch(fallback, /"resultLabel":"Kinetic Energy"/);
  assert.match(fallback, /Visual could not be rendered/i);
});

test("validates valid openui with zero repair calls and strips broken openui on fallback", async () => {
  const validOpenUi = [
    "Here is an overview:",
    "",
    "```openui",
    'root = Presentation("Event loop", null, [queue])',
    'queue = Text("Queue", "Tasks wait in the callback queue until the call stack is clear.")',
    "```",
  ].join("\n");

  let repairCalls = 0;
  const accepted = await finalizePresentationResponse(
    "Explain the JS event loop",
    validOpenUi,
    async () => {
      repairCalls += 1;
      return validOpenUi;
    }
  );

  assert.equal(repairCalls, 0);
  assert.match(accepted, /```openui/);

  const brokenOpenUi = [
    "Here is an overview:",
    "",
    "```openui",
    'root = Presentation("Broken", null, [queue])',
    'queue = Text("Queue", @Run(mutation))',
    "```",
  ].join("\n");

  const fallback = await finalizePresentationResponse(
    "Explain the JS event loop",
    brokenOpenUi,
    async () => {
      throw new Error("repair failed");
    },
    { maxRepairAttempts: 1 }
  );

  assert.match(fallback, /Here is an overview:/);
  assert.doesNotMatch(fallback, /@Run\(mutation\)/);
  assert.match(fallback, /Visual could not be rendered/i);
});

test("accepts flowchart fence alias without repair and strips broken flowchart alias fence on fallback", async () => {
  const validAlias = "Overview:\n\n```flowchart LR\n  A[Start] --> B[Done]\n```";
  let repairCalls = 0;
  const accepted = await finalizePresentationResponse(
    "Draw a flowchart from start to done.",
    validAlias,
    async () => {
      repairCalls += 1;
      return "";
    }
  );
  assert.equal(repairCalls, 0);
  assert.match(accepted, /```mermaid\nflowchart LR/);

  const brokenAlias = "Overview:\n\n~~~flowchart\nflowchart TD\n  A -->\n~~~";
  const fallback = await finalizePresentationResponse(
    "Draw a flowchart from start to done.",
    brokenAlias,
    async () => {
      throw new Error("repair failed");
    },
    { maxRepairAttempts: 1 }
  );
  assert.match(fallback, /Overview:/);
  assert.doesNotMatch(fallback, /A -->/);
  assert.match(fallback, /Visual could not be rendered/i);
});

test("keeps substantial prose comparison without error notice when an unrequested comparison table fails", async () => {
  const substantialProse = [
    "Selecting between event-driven notification queues and polling queues requires balancing latency, complexity, and failure isolation.",
    "",
    "### Architecture Comparison",
    "1. **Consumer Crashes & Message Loss:** Event-driven transport layers require explicit dead-letter queues to avoid silent message drops.",
    "2. **Resource Contention under Concurrency:** High-throughput consumers must bound parallelism so downstream workers stay stable.",
    "3. **Scale Penalty:** Frequent polling introduces idle read amplification across the message broker.",
  ].join("\n");
  const invalidOptionalTable = `${substantialProse}\n\n\`\`\`sara-ui:table\n{"type":"comparison_table","title":"Architecture Comparison","columns":[],"rows":[{"criterion":"Latency"}]}\n\`\`\``;

  const result = await finalizePresentationResponse(
    "Analyze the pros/cons of event-driven vs. polling notification queues and return 3 bullets.",
    invalidOptionalTable,
    async () => invalidOptionalTable,
    { maxRepairAttempts: 1 }
  );

  assert.match(result, /Architecture Comparison/);
  assert.match(result, /Consumer Crashes & Message Loss/);
  assert.doesNotMatch(result, /Visual could not be rendered|columns: Too small/i);
});

test("reports outcome telemetry for prose, first-pass, repaired, and fallback answers", async () => {
  const outcomes: Array<import("./presentationDelivery.js").PresentationOutcome> = [];
  const onOutcome = (o: (typeof outcomes)[number]) => outcomes.push(o);
  const validComposite = `\`\`\`sara-ui:composite
{"type":"composite","title":"Queue flow","blocks":[{"kind":"text","body":"Persist before acknowledging."}]}
\`\`\``;
  const brokenComposite = '```sara-ui:composite\n{"type":"composite","title":"","blocks":[]}\n```';

  await finalizePresentationResponse("hi", "Hello there.", async () => "", { onOutcome });
  await finalizePresentationResponse(
    "Make a presentation about queues.",
    validComposite,
    async () => "",
    {
      onOutcome,
    }
  );
  await finalizePresentationResponse(
    "Make a presentation about queues.",
    brokenComposite,
    async () => validComposite,
    { onOutcome }
  );
  await finalizePresentationResponse(
    "Make a presentation about queues.",
    brokenComposite,
    async () => brokenComposite,
    { onOutcome, maxRepairAttempts: 2 }
  );

  assert.deepEqual(
    outcomes.map((o) => [o.result, o.repairAttempts]),
    [
      ["prose", 0],
      ["valid_first_pass", 0],
      ["repaired", 1],
      ["honest_fallback", 2],
    ]
  );
  assert.deepEqual(outcomes[0]?.attemptedFormats, []);
  assert.deepEqual(outcomes[1]?.deliveredFormats, ["composite"]);
  assert.deepEqual(outcomes[2]?.attemptedFormats, ["composite"]);
  assert.deepEqual(outcomes[3]?.deliveredFormats, []);
  assert.ok(outcomes.every((o) => o.durationMs >= 0));
});

test("a throwing outcome listener does not change the delivered answer", async () => {
  const result = await finalizePresentationResponse("hi", "Hello there.", async () => "", {
    onOutcome: () => {
      throw new Error("telemetry down");
    },
  });
  assert.equal(result, "Hello there.");
});

test("fixes JSON syntax deterministically before any model repair call", async () => {
  const outcomes: Array<import("./presentationDelivery.js").PresentationOutcome> = [];
  let repairCalls = 0;
  const broken = `\`\`\`sara-ui:chart
{"type":"chart","chartType":"bar","title":"Latency", // percentiles
"xAxisLabels":["P50","P99",],"series":[{"label":"ms","values":[12,84]}],}
\`\`\``;
  const result = await finalizePresentationResponse(
    "Make a bar chart of latency: P50 12ms, P99 84ms.",
    broken,
    async () => {
      repairCalls += 1;
      return "";
    },
    { onOutcome: (o) => outcomes.push(o) }
  );
  assert.equal(repairCalls, 0);
  assert.equal(outcomes[0]?.result, "pre_repaired");
  assert.deepEqual(outcomes[0]?.preRepairFixes, ["json_syntax"]);
  assert.deepEqual(outcomes[0]?.deliveredFormats, ["chart"]);
  assert.match(result, /"values":\s*\[12,\s*84\]/);
  assert.doesNotMatch(result, /percentiles/);
});

test("still calls model repair when syntax fixes leave a schema problem", async () => {
  const outcomes: Array<import("./presentationDelivery.js").PresentationOutcome> = [];
  let repairCalls = 0;
  const valid = `\`\`\`sara-ui:chart
{"type":"chart","chartType":"bar","title":"Latency","xAxisLabels":["P50","P99"],"series":[{"label":"ms","values":[12,84]}]}
\`\`\``;
  await finalizePresentationResponse(
    "Make a bar chart of latency: P50 12ms, P99 84ms.",
    '```sara-ui:chart\n{"type":"chart","title":"Latency",}\n```',
    async () => {
      repairCalls += 1;
      return valid;
    },
    { onOutcome: (o) => outcomes.push(o) }
  );
  assert.equal(repairCalls, 1);
  assert.equal(outcomes[0]?.result, "repaired");
  assert.deepEqual(outcomes[0]?.preRepairFixes, []);
});
