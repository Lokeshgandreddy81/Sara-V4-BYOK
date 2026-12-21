export type UiFormatCategory =
  | "comparison"
  | "composed_surface"
  | "interactive_calculator"
  | "visuals_and_diagrams"
  | "decision_and_project_intelligence";

export type UiFormatKey =
  | "comparison_table"
  | "composite"
  | "a2ui"
  | "openui"
  | "ripple"
  | "widget"
  | "diagrams"
  | "charts"
  | "gantt"
  | "array"
  | "lifecycle"
  | "pipeline"
  | "decision_guide"
  | "assumption_test"
  | "decision_brief"
  | "plan_consistency"
  | "stakeholder_impact"
  | "constraint_tracker"
  | "risk_scenario"
  | "project_health"
  | "intelligence_activity"
  | "dependency_explorer";

interface UiFormatSpec {
  category: UiFormatCategory;
  fence: string;
  when: string;
  contract: string;
  rules: string;
}

const CATEGORY_META: Record<UiFormatCategory, { title: string; preamble?: string }> = {
  comparison: {
    title: "Comparison Matrix",
  },
  composed_surface: {
    title: "Composed Surfaces & UI DSLs",
    preamble: "Do not emit unregistered UI components, actions, callbacks, HTML, or external URLs.",
  },
  interactive_calculator: {
    title: "Interactive Calculator",
    preamble:
      "Bounded host-catalog SaraCalculator subset; calculations run locally without handlers, events, navigation, or network calls.",
  },
  visuals_and_diagrams: {
    title: "Diagrams, Charts & Runtime Traces",
    preamble:
      "Never emit ASCII/```text diagrams, fabricated data, or unsafe scripts/HTML. Answer in prose if required data is missing.",
  },
  decision_and_project_intelligence: {
    title: "Decision & Project Intelligence Composite Blocks",
    preamble:
      'Emit inside ```sara-ui:composite {"type":"composite","title":"...","blocks":[{"kind":"<key>",...}]} (1–12 blocks). All blocks below are .strict(), forbid inventing scores/sources/statuses/dates/relationships, and require asking concisely in prose when grounded facts are missing.',
  },
};

const UI_FORMAT_SPECS: Record<UiFormatKey, UiFormatSpec> = {
  comparison_table: {
    category: "comparison",
    fence: "```sara-ui:table (JSON)",
    when: "Weighing or comparing 2–6 options across 2–10 criteria.",
    contract:
      '{"type":"comparison_table","title":"...","takeaway?":"...","columns":[{"key":"id","header":"Name","isPrimary?":true}],"rows":[{"criterion":"Option A"}],"criteria":[{"id":"c1","name":"Criterion","weight?":0..10,"direction?":"higher"|"lower","unit?":"..."}],"cells":[{"optionId":"Option A","criterionId":"c1","value":"...","score?":0..10,"evidenceIds?":["e1"]}],"evidence?":[{"id":"e1","claim":"...","source":"...","url?":"https://...","confidence":"high"|"medium"|"low"|"unsourced"}],"recommendation?":{"optionId":"Option A","rationale":"..."}}',
    rules:
      "2–6 option rows (each with scalar `criterion` label; do NOT use separate row id/name fields as option references); 2–10 criteria (max 30) mapping 1-to-1 to columns; 1 top-level cell for every (row, criterion) pair; `cell.optionId` and `recommendation.optionId` must exactly equal a row's `criterion` label; `url` must be http/https and never fabricated.",
  },
  composite: {
    category: "composed_surface",
    fence: "```sara-ui:composite (JSON)",
    when: "Multi-part explanations with distinct steps, concepts, actionable check-off plans, comparisons, diagrams, charts, or one clarifying questionnaire.",
    contract:
      '{"type":"composite","title":"...","subtitle?":"...","blocks":[...]} (1–12 blocks). Standard kinds: `text` {title?,body}; `callout` {tone:"insight"|"example"|"caution",title?,body}; `steps` {title?,steps:2–8 [{title,body}]}; `plan` (.strict) {title?,steps:1–8 [{title,body}]}; `comparison` {title?,items:2–4 [{title,summary,points?:<=6}]}; `diagram` {title?,direction:"LR"|"TB",nodes:2–16 [{id,title,detail?}],edges:1–30 [{from,to,label?}]}; `chart` {chart:<ChartVisualPayload>}; `questionnaire` {question,description?,choices:2–6 unique strings}.',
    rules:
      "`plan` is for user-checkable tasks (app provides checkboxes; no actions/commands). Use `questionnaire` only for a single missing preference that materially changes the answer, never decorative suggestions.",
  },
  a2ui: {
    category: "composed_surface",
    fence: "```a2ui (JSONL, < 48 KB)",
    when: "Streaming a composed surface using Sara's static A2UI v0.9.1 subset.",
    contract:
      'Line 1: {"version":"v0.9.1","createSurface":{"surfaceId":"<Id>","catalogId":"tosara.in:intelligent-ui:v0.9.1"}} | Line 2: {"version":"v0.9.1","updateComponents":{"surfaceId":"<Id>","components":[{"id":"root","component":"Presentation","title":"...","subtitle?":"...","children":["c1",...]}, ...]}}. Child components (1–12): `Text` {id,component,title?,text}, `Callout` {id,component,title?,tone,body}, `Steps` {id,component,title?,steps}, `TaskPlan` {id,component,title?,steps}, `Comparison` {id,component,title?,items}, `Diagram` {id,component,title?,direction,nodes,edges}, `Chart` {id,component,chart}.',
    rules:
      "Exactly 2 JSON lines; matching `surfaceId` (`/^[A-Za-z][A-Za-z0-9_]{0,63}$/`); `root` references every child exactly once; literal values only—forbid data models, bindings, `@path`, `@call`, `@catalogId`, `@checks`, `action`, `functionCall`, `url`, `href`, themes, or extra protocol messages.",
  },
  openui: {
    category: "composed_surface",
    fence: "```openui (DSL, < 48 KB)",
    when: "Compact composed presentation using Sara's OpenUI Lang 1.1 subset.",
    contract:
      'One assignment per line (2–13 lines): `root = Presentation("Title", "Subtitle"|null, [childId, ...])` followed by 1–12 assignments using ONLY `Text("Title"|null, "Body")` or `Callout("insight"|"example"|"caution", "Title"|null, "Body")`.',
    rules:
      "Unique lowercase IDs (`/^[a-z_][a-z0-9_]*$/`); every statement reachable from `root` once; JSON double-quoted strings; forbid expressions, objects, references outside `root`, state, queries, mutations, actions, functions, tool bindings, or extra components.",
  },
  ripple: {
    category: "interactive_calculator",
    fence: "```ripple or ```sara-ui:ripple (JSON)",
    when: 'Interactive numeric calculator clarifying a formula, equation, budget option comparison, or timeline/capacity "what-if".',
    contract:
      '{"version":"1.0","state":{"<id>":100},"ui":{"type":"SaraCalculator","props":{"title":"...","summary?":"...","assumptions?":["..."],"scenarioComparison?":"budget","expression":"state.<id> * 2","resultLabel":"...","inputs":[{"id":"<id>","label":"...","min":0,"max":1000,"step?":1,"control?":"number"|"slider"}]}}}',
    rules:
      '1–4 inputs (`/^[a-z][a-z0-9_]{0,31}$/`); `min < max` and `min <= state[id] <= max`; `state` has only declared input IDs; `expression` (<=200 chars) allows only `state.<id>`, numeric literals, `()`, `+ - * /`. Budget mode: set `scenarioComparison:"budget"`, name each cost input, state currency & period in `resultLabel`, never invent prices/rates. Capacity what-ifs: `person-days / team person-days/work-week = work-weeks`, label units, add `assumptions` (1–8) stating constant capacity, divisible work, and excluded dependencies/holidays/critical path; no calendar forecast.',
  },
  diagrams: {
    category: "visuals_and_diagrams",
    fence: "```mermaid, ```svg, or composite `diagram` block",
    when: "Relationships, flows, sequences, architectures, state machines, or custom spatial/board/grid visuals.",
    contract:
      'Mermaid headers: `flowchart LR|TD`, `graph`, `sequenceDiagram`, `classDiagram(-v2)`, `stateDiagram(-v2)`, `erDiagram`, `journey`, `gantt`, `pie`, `mindmap`, `timeline`, `gitGraph`, `quadrantChart` (>=1 body line). SVG: valid `<svg ...>...</svg>` root. Composite `diagram`: `{kind:"diagram",title?,direction:"LR"|"TB",nodes:2–16 [{id,title,detail?}],edges:1–30 [{from,to,label?}]}`.',
    rules:
      "Mermaid must have balanced quotes and `subgraph`/`end` blocks, no dangling connectors (`-->`, `---`), and no `<script>`, `<foreignObject>`, `javascript:`, or `on*=` attributes. SVG forbids `<script>`, `<foreignObject>`, `<animate>`, `<set>`, `<animatetransform>`, event attributes, and unsafe URIs.",
  },
  charts: {
    category: "visuals_and_diagrams",
    fence: "```sara-ui:chart (JSON) or composite `chart` block",
    when: "Plotting quantitative values grounded in supplied context or transparently calculable data.",
    contract:
      '{"type":"chart","chartType":"bar"|"line"|"area"|"pie"|"doughnut"|"scatter"|"radar","title?":"...","xAxisLabels?":["..."],"series":[{"label":"...","values":[1,2],"xValues?":[1,2],"color?":"..."}]} (1–24 series, 1–500 finite numbers).',
    rules:
      "All series must match in length; `xAxisLabels` required with exact point count for non-scatter charts; `scatter` requires `xValues` per series; `radar` requires >=3 dimensions; `pie`/`doughnut` forbid negative values and require positive sum.",
  },
  gantt: {
    category: "visuals_and_diagrams",
    fence: "```sara-ui:gantt (JSON)",
    when: "Teaching CPU scheduling timelines and waiting/turnaround metrics.",
    contract:
      '{"type":"gantt","title?":"...","algorithm?":"...","timeUnit?":"ms","processes":[{"id":"P1","label":"P1","start":0,"end":4,"duration":4,"arrivalTime?":0,"color?":"..."}],"metrics?":{"averageWaitingTime?":0,"averageTurnaroundTime?":4,"totalExecutionTime?":4,"cpuUtilization?":"100%"},"table?":[{"id":"P1","burstTime":4,"arrivalTime?":0,"completionTime":4,"turnaroundTime":4,"waitingTime":0}]}',
    rules:
      "1–500 processes; `end >= start`; every `table[].id` must be unique and match a declared process `id`.",
  },
  array: {
    category: "visuals_and_diagrams",
    fence: "```sara-ui:array (JSON)",
    when: "Teaching binary/linear search or array traversal traces.",
    contract:
      '{"type":"array_visualization","title?":"...","algorithm?":"...","target?":7,"array":[1,3,7],"steps":[{"step":1,"low?":0,"high?":2,"mid?":1,"examinedIndex?":1,"examinedValue?":3,"action":"search_left"|"search_right"|"found"|"not_found"|"examine","explanation":"..."}],"result?":{"found":true,"index?":2,"totalComparisons":2,"timeComplexity":"O(log n)","spaceComplexity":"O(1)"}}',
    rules:
      "Indices (`low`, `high`, `mid`, `examinedIndex`, `result.index` when != -1) must stay within `array` bounds; `low <= high`; `result.found === true` requires valid non-negative `result.index`.",
  },
  lifecycle: {
    category: "visuals_and_diagrams",
    fence: "```sara-ui:lifecycle (JSON)",
    when: "Teaching process lifecycles or state-machine transitions.",
    contract:
      '{"type":"process_lifecycle","title?":"...","subtitle?":"...","initialStateId?":"...","states":[{"id":"ready","name":"Ready","shortDesc":"...","detailedExplanation":"...","pcbContext?":"...","activeHardware?":"...","transitionsTo":[{"targetStateId":"running","eventLabel":"Dispatch"}]}]}',
    rules:
      "1–100 states with unique `id` (case-insensitive); `initialStateId` and every `targetStateId` must match a declared state.",
  },
  pipeline: {
    category: "visuals_and_diagrams",
    fence: "```sara-ui:pipeline (JSON)",
    when: "Teaching multi-stage compiler, runtime, or request execution pipelines.",
    contract:
      '{"type":"execution_pipeline","title":"...","technology":"...","criticalInsight?":"...","stages":[{"id":"parse","title":"Parse","subtitle?":"...","description":"...","inputFormat?":"...","outputFormat?":"...","internalMechanism":"...","runtimeRealityNote?":"..."}]}',
    rules: "1–100 stages with unique `id` (case-insensitive).",
  },
  decision_guide: {
    category: "decision_and_project_intelligence",
    fence: 'composite block `kind: "decision_guide"`',
    when: "User-requested complex multi-option choice.",
    contract:
      '{"kind":"decision_guide","title":"...","options":2–4 [{"id":"o1","title":"...","summary":"...","benefits?":["..."],"costs?":["..."],"downsides?":["..."]}],"questions":2–5 [{"id":"q1","question":"...","description?":"...","choices":2–4 [{"id":"c1","label":"...","effects":[{"optionId":"o1","impact":"supports"|"tradeoff","text":"..."}]}]}]}',
    rules:
      "Unique IDs; every choice must declare exactly one effect for EVERY option; include benefits/costs/downsides only when stated in chat; no scores/rankings; keep `questionnaire` for one missing preference.",
  },
  assumption_test: {
    category: "decision_and_project_intelligence",
    fence: 'composite block `kind: "assumption_test"`',
    when: "Explicit request to test one chat-grounded assumption.",
    contract:
      '{"kind":"assumption_test","title":"...","assumption":"...","basis":"...","experiment":"...","timebox":"...","observation":"...","steps":2–5 [{"id":"s1","title":"...","body":"..."}],"successCriteria":1–4 ["..."],"contraryEvidence":1–4 ["..."],"guardrails":1–4 ["..."],"nextDecision":"..."}',
    rules:
      "Unique step IDs; reversible steps; mark experiment, timebox, and criteria as proposed; never claim execution or proof; avoid medical/legal/financial, safety-critical, destructive, private-data, external-outreach, unapproved-spend, or third-party-impact tests (offer discussion checklist/qualified review instead).",
  },
  decision_brief: {
    category: "decision_and_project_intelligence",
    fence: 'composite block `kind: "decision_brief"`',
    when: "Explicit request for a decision-ready summary.",
    contract:
      '{"kind":"decision_brief","title":"...","recommendation":"...","options":2–4 [{"id":"o1","title":"...","summary":"...","tradeoffs":1–4 ["..."]}],"evidenceStatus":"provided"|"none_supplied","evidence":0–8 [{"statement":"...","source":"...","support":"strong"|"moderate"|"limited"}],"questionsStatus":"provided"|"none_supplied","openQuestions":0–6 ["..."],"nextStep":"..."}',
    rules:
      'Read-only; unique option IDs; `evidenceStatus` is `"none_supplied"` iff `evidence` is empty; `questionsStatus` is `"none_supplied"` iff `openQuestions` is empty; never invent sources, scores, or certainty.',
  },
  plan_consistency: {
    category: "decision_and_project_intelligence",
    fence: 'composite block `kind: "plan_consistency"`',
    when: "Explicit consistency review using facts stated in chat or attachments.",
    contract:
      '{"kind":"plan_consistency","title":"...","checks":1–12 [{"id":"chk1","dimension":"recommendation"|"budget"|"timeline"|"constraints"|"dependencies","result":"aligned"|"conflict"|"not_assessed","facts":<=5 [{"label":"...","value":"...","basis?":"..."}],"explanation":"..."}]}',
    rules:
      'Unique check IDs; `"aligned"` and `"conflict"` require >=2 explicit facts; `"not_assessed"` explains missing input; never join hidden block data or claim full-plan consistency from partial checks.',
  },
  stakeholder_impact: {
    category: "decision_and_project_intelligence",
    fence: 'composite block `kind: "stakeholder_impact"`',
    when: "Explicit stakeholder impact map request when affected people/teams and stated impacts are supplied.",
    contract:
      '{"kind":"stakeholder_impact","title":"...","stakeholders":1–16 [{"id":"st1","name":"...","team?":"...","role?":"..."}],"impacts":1–32 [{"id":"imp1","stakeholderId":"st1","decision":"...","impact":"...","basis?":"..."}]}',
    rules:
      "Unique stakeholder and impact IDs; every `stakeholderId` must match a declared stakeholder; include `basis` only when supplied; never infer groups, sentiment, reach, or magnitude.",
  },
  constraint_tracker: {
    category: "decision_and_project_intelligence",
    fence: 'composite block `kind: "constraint_tracker"`',
    when: "User-set limits and plan values are explicitly stated.",
    contract:
      '{"kind":"constraint_tracker","title":"...","constraints":1–12 discriminated by `type`: "budget" {id,title,type:"budget",plannedAmount,maximumAmount,currency,basis?} | "deadline" {id,title,type:"deadline",plannedFinish:"YYYY-MM-DD",deadline:"YYYY-MM-DD",basis?} | "qualitative" {id,title,type:"qualitative",status:"met"|"at_risk"|"unmet"|"unknown",basis}}',
    rules:
      "Unique constraint IDs; one declared currency per budget constraint; valid ISO calendar dates for deadlines; compare only supplied compatible values without inferring limits or statuses.",
  },
  risk_scenario: {
    category: "decision_and_project_intelligence",
    fence: 'composite block `kind: "risk_scenario"`',
    when: "Explicit scenario comparisons when a risk and conditional scenario are stated (even if baseline inputs are missing).",
    contract:
      '{"kind":"risk_scenario","title":"...","risk":{"title":"...","basis":"...","likelihood?":"low"|"medium"|"high"},"baseline?":{"budget?":{"amount":0,"currency":"USD"},"finishDate?":"YYYY-MM-DD","outcome?":"..."},"scenarios":1–4 [{"id":"sc1","title":"...","budgetDelta?":0,"delayCalendarDays?":0,"outcome?":"...","assumptions?":<=5 ["..."]}]}',
    rules:
      "Unique scenario IDs; `baseline` if present must include >=1 field; each scenario must declare `budgetDelta`, `delayCalendarDays`, or `outcome`; never infer critical path, float, finish dates, rates, deltas, or probabilities; apply delay to finish date only with explicit ISO baseline.",
  },
  project_health: {
    category: "decision_and_project_intelligence",
    fence: 'composite block `kind: "project_health"`',
    when: "Explicit project health review grounded in chat/attachment facts (generic plans keep standard formats).",
    contract:
      '{"kind":"project_health","title":"...","overallSignal":"no_reported_concern"|"attention"|"blocked"|"insufficient_information","summary":"...","milestones":0–8 [{"id","title","reportedStatus":"planned"|"in_progress"|"complete"|"blocked"|"unknown","targetDateText?","note?"}],"blockers":0–8 [{"id","title","basis"}],"potentialRisks":0–8 [{"id","title","basis","mitigation?","likelihood?":"low"|"medium"|"high","impact?":"low"|"medium"|"high","urgency?":"low"|"medium"|"high"}],"unknowns":0–8 ["..."]}',
    rules:
      "Unique IDs per array; `blocked` requires >=1 blocker; `attention` requires >=1 potentialRisk and 0 blockers/blocked milestones; `no_reported_concern` excludes blockers, blocked milestones, and potentialRisks (never means verified on track); `insufficient_information` requires >=1 unknown. No combined scores or probabilities.",
  },
  intelligence_activity: {
    category: "decision_and_project_intelligence",
    fence: 'composite block `kind: "intelligence_activity"`',
    when: "Explicit request for recent decision/plan history grounded in conversation events.",
    contract:
      '{"kind":"intelligence_activity","title":"...","entries":1–12 [{"id":"e1","category":"analysis"|"assumption_change"|"recommendation"|"plan_change","summary":"...","dateText?":"...","change?":{"label":"...","before":"...","after":"...","reason?":"..."}}]}',
    rules:
      'Unique entry IDs; `change` required iff `category === "plan_change"`; keep conversation order; include dates only when supplied; never treat live tool/agent activity as durable history.',
  },
  dependency_explorer: {
    category: "decision_and_project_intelligence",
    fence: 'composite block `kind: "dependency_explorer"`',
    when: "Explicit dependency-mapping request when relationships are stated in chat or attachments.",
    contract:
      '{"kind":"dependency_explorer","title":"...","nodes":2–30 [{"id":"n1","title":"...","type":"decision"|"task"|"milestone"}],"dependencies":1–60 [{"prerequisiteId":"n1","dependentId":"n2","reason?":"..."}]}',
    rules:
      "Unique node IDs; unique edges referencing declared nodes; acyclic DAG (no self-loops or cycles); never infer links, statuses, dates, or schedule effects.",
  },
  widget: {
    category: "composed_surface",
    fence: "```sara-ui:widget (JSON)",
    when: "Bespoke interactive simulations, physics/math/algorithm playgrounds, or custom SVG/Canvas explainers beyond Tier 1 native primitives.",
    contract:
      '{"type":"widget","title":"...","subtitle?":"...","initialHeight":360,"provenance?":"calc"|"sample"|"tool","css?":"...","html":"...","js?":"..."}',
    rules:
      "Self-contained vanilla HTML/CSS/SVG/Canvas/JS rendered inside Sara's hardened sandboxed iframe (network/WebRTC blocked). Inherit live OKLCH CSS variables (`--surface-base`, `--surface-raised`, `--text-strong`, `--text-base`, `--border-weak`, `--sara-chart-1..8`). Use `window.SaraWidget?.sendFollowUp(...)` and `window.SaraWidget?.openLink(...)` for host bridge interactions.",
  },
};

export const UI_FORMAT_KEYS = Object.keys(UI_FORMAT_SPECS) as UiFormatKey[];

export const UI_FORMAT_CATEGORIES = Object.keys(CATEGORY_META) as UiFormatCategory[];

export const UI_FORMAT_CATALOG: Readonly<Record<UiFormatKey, UiFormatSpec>> = UI_FORMAT_SPECS;

const UI_FORMAT_ALIASES: Record<string, UiFormatKey> = {
  table: "comparison_table",
  "sara-ui:table": "comparison_table",
  "sara-ui:comparison_table": "comparison_table",
  "sara-ui:composite": "composite",
  presentation: "composite",
  "sara-ui:a2ui": "a2ui",
  "sara-ui:openui": "openui",
  "sara-ui:ripple": "ripple",
  ripple_calculator: "ripple",
  diagram: "diagrams",
  mermaid: "diagrams",
  svg: "diagrams",
  "sara-ui:diagram": "diagrams",
  "sara-ui:flowchart": "diagrams",
  chart: "charts",
  "sara-ui:chart": "charts",
  "sara-ui:gantt": "gantt",
  "sara-ui:array": "array",
  array_visualization: "array",
  "sara-ui:lifecycle": "lifecycle",
  process_lifecycle: "lifecycle",
  "sara-ui:pipeline": "pipeline",
  execution_pipeline: "pipeline",
  "sara-ui:widget": "widget",
  sandbox: "widget",
};

export const COMPACT_ADAPTIVE_UI_INDEX = `<adaptive_intelligent_ui>
Dynamically choose the clearest presentation for the user's goal in any language.

When to answer in prose (no visual block):
- Direct facts, greetings, short answers, or single-step explanations.
- When required factual inputs are missing (ask concisely in prose instead of inventing data, prices, evidence, URLs, scores, statuses, or relationships).
- Never force a visual, duplicate the whole answer in prose, emit ASCII/\`\`\`text diagrams, or emit unregistered UI, actions, callbacks, HTML, or external URLs.

Progressive schema loading:
Before emitting any specialized fence (\`sara-ui:*\`, \`a2ui\`, \`openui\`, \`ripple\`, \`mermaid\`, \`svg\`), call \`load_ui_schema\` with the matching format key(s) to get the exact JSON/DSL contract and constraints. Validation and repair remain authoritative.

Available format keys by category:
- Comparison & calculators:
  - \`comparison_table\` (\`sara-ui:table\`): weigh 2–6 options across 2–10 criteria.
  - \`ripple\` (\`ripple\` / \`sara-ui:ripple\`): interactive numeric formula, budget comparison, or capacity what-if.
- Composed surfaces:
  - \`composite\` (\`sara-ui:composite\`): multi-block layout (\`text\`, \`callout\`, \`steps\`, \`plan\`, \`comparison\`, \`diagram\`, \`chart\`, or one genuine \`questionnaire\` clarification).
  - \`a2ui\` (\`a2ui\`): two-line JSONL A2UI v0.9.1 subset.
  - \`openui\` (\`openui\`): strict single-line OpenUI Lang 1.1 subset (\`Text\`, \`Callout\`).
- Diagrams, charts & CS traces:
  - \`diagrams\` (\`mermaid\`, \`svg\`, or composite \`diagram\`): clear relationships or spatial boards.
  - \`charts\` (\`sara-ui:chart\`): quantitative plots grounded strictly in supplied data.
  - \`gantt\`, \`array\`, \`lifecycle\`, \`pipeline\` (\`sara-ui:gantt|array|lifecycle|pipeline\`): CPU scheduling, search/sort traces, state machines, execution stages.
- Decision & project-intelligence blocks (in \`sara-ui:composite\`, only on explicit request & chat-grounded facts):
  - \`decision_guide\`, \`assumption_test\`, \`decision_brief\`, \`plan_consistency\`, \`stakeholder_impact\`, \`constraint_tracker\`, \`risk_scenario\`, \`project_health\`, \`intelligence_activity\`, \`dependency_explorer\`.
</adaptive_intelligent_ui>`;

function resolveFormatKey(raw: string): UiFormatKey | null {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized in UI_FORMAT_SPECS) return normalized as UiFormatKey;
  if (normalized in UI_FORMAT_ALIASES) return UI_FORMAT_ALIASES[normalized] ?? null;
  const underscored = normalized.replace(/[-\s]+/g, "_");
  if (underscored in UI_FORMAT_SPECS) return underscored as UiFormatKey;
  if (underscored in UI_FORMAT_ALIASES) return UI_FORMAT_ALIASES[underscored] ?? null;
  return null;
}

function collectRawFormatInputs(input: Record<string, unknown>): string[] {
  const candidate = input["formats"] ?? input["format"] ?? input["keys"];
  if (Array.isArray(candidate)) {
    return candidate.filter((item): item is string => typeof item === "string");
  }
  if (typeof candidate === "string") {
    return candidate
      .split(/[,\s]+/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

function renderFormatSection(key: UiFormatKey): string {
  const spec = UI_FORMAT_SPECS[key];
  return [
    `### ${key}`,
    `- Fence: ${spec.fence}`,
    `- When: ${spec.when}`,
    `- Contract: ${spec.contract}`,
    `- Rules: ${spec.rules}`,
  ].join("\n");
}

function renderCategoryGroup(category: UiFormatCategory, keys: UiFormatKey[]): string {
  const meta = CATEGORY_META[category];
  const lines = [`## ${meta.title}`];
  if (meta.preamble) {
    lines.push(meta.preamble);
  }
  lines.push(...keys.map(renderFormatSection));
  return lines.join("\n\n");
}

/**
 * Executes `load_ui_schema`, returning the exact schema contracts grouped cleanly
 * by category for the requested visual format keys.
 */
export function executeLoadUiSchema(input: Record<string, unknown>): {
  content: string;
  isError?: boolean;
} {
  const rawTokens = collectRawFormatInputs(input);
  if (rawTokens.length === 0) {
    return {
      content: `Error: Provide 'formats' as a non-empty array of UI format keys. Available keys: ${UI_FORMAT_KEYS.join(", ")}.`,
      isError: true,
    };
  }

  const resolvedKeys: UiFormatKey[] = [];
  const seenKeys = new Set<UiFormatKey>();
  const unknownTokens: string[] = [];

  for (const token of rawTokens) {
    const key = resolveFormatKey(token);
    if (!key) {
      unknownTokens.push(token);
      continue;
    }
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      resolvedKeys.push(key);
    }
  }

  if (resolvedKeys.length === 0) {
    return {
      content: `Error: Unknown UI format key(s): ${unknownTokens.join(", ")}. Available keys: ${UI_FORMAT_KEYS.join(", ")}.`,
      isError: true,
    };
  }

  const byCategory = new Map<UiFormatCategory, UiFormatKey[]>();
  for (const key of resolvedKeys) {
    const category = UI_FORMAT_SPECS[key].category;
    const list = byCategory.get(category) ?? [];
    list.push(key);
    byCategory.set(category, list);
  }

  const sections: string[] = [];
  for (const [category, keys] of byCategory) {
    sections.push(renderCategoryGroup(category, keys));
  }

  if (unknownTokens.length > 0) {
    sections.push(
      `Ignored unknown format key(s): ${unknownTokens.join(", ")}. Available keys: ${UI_FORMAT_KEYS.join(", ")}.`
    );
  }

  return { content: sections.join("\n\n") };
}

export const LOAD_UI_SCHEMA_TOOL_DEFINITION = {
  name: "load_ui_schema",
  description:
    "Load the exact fence syntax, JSON/DSL schema contract, and grounding rules for one or more Sara adaptive UI visual format keys before emitting specialized visual blocks.",
  input_schema: {
    type: "object",
    properties: {
      formats: {
        type: "array",
        items: {
          type: "string",
          enum: [...UI_FORMAT_KEYS],
        },
        minItems: 1,
        maxItems: 6,
        description:
          "Format keys to load, e.g. ['comparison_table'], ['composite'], ['ripple'], ['diagrams', 'charts'], or specialized composite block kinds like ['decision_brief'].",
      },
    },
    required: ["formats"],
  },
  execute(input: Record<string, unknown>): { content: string; isError?: boolean } {
    return executeLoadUiSchema(input);
  },
} as const;
