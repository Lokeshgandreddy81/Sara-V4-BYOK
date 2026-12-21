export type ByokModelTier = "frontier" | "mid" | "small";

export type PresentationTier = 0 | 1 | 2;

export type RoutedVisualSurface =
  | "prose"
  | "chart"
  | "comparison"
  | "calculator"
  | "diagram"
  | "composite"
  | "widget";

export interface IntelligentUiRouteDecision {
  tier: PresentationTier;
  surface: RoutedVisualSurface;
  confidence: number;
  modelTier: ByokModelTier;
  downgradedFromTier2?: boolean;
  reason: string;
}

const SMALL_MODEL_RE =
  /(?:\b(?:[1-9]|1[0-4])b\b|qwen[-_.\s]*(?:2\.5|3)?[-_.\s]*(?:7b|8b|14b)|llama[-_.\s]*3(?:\.[12])?[-_.\s]*(?:1b|3b|8b)|gemma[-_.\s]*(?:2|3)?[-_.\s]*(?:2b|4b|9b|12b)|phi[-_.\s]*[34]|mistral[-_.\s]*7b|flash[-_.\s]*lite|nano\b|tiny\b)/i;

const FRONTIER_MODEL_RE =
  /(?:claude[-_.\s]*(?:3\.7|4|opus|sonnet)|gpt[-_.\s]*(?:5|4\.1|4o(?!-mini))|\bo[134](?!-mini)\b|gemini[-_.\s]*(?:2\.5[-_.\s]*pro|3)|deepseek[-_.\s]*r1)/i;

export function classifyByokModelTier(
  modelId: string,
  customModel?: string | undefined
): ByokModelTier {
  const candidate = (customModel?.trim() || modelId || "").trim();
  if (!candidate) return "mid";
  if (SMALL_MODEL_RE.test(candidate)) return "small";
  if (FRONTIER_MODEL_RE.test(candidate)) return "frontier";
  return "mid";
}

const GREETING_OR_ACK_RE =
  /^(?:hi|hello|hey|yo|sup|thanks|thank you|ok|okay|got it|cool|nice|sure|yes|no|yep|nope|done|great|perfect)[!.,?\s]*$/i;

const EXPLICIT_TEXT_ONLY_RE =
  /\b(?:plain text only|text only|no chart|no diagram|no visual|without (?:a )?(?:chart|diagram|visual|ui)|markdown only|one word|just (?:answer|say) (?:yes|no))\b/i;

const EXPLICIT_VISUAL_OVERRIDE_RE =
  /\b(?:chart|graph|plot|diagram|flowchart|visualize|visualise|visualizer|visualiser|simulator|simulation|interactive\s+(?:widget|demo|explainer|sandbox|playground|calculator|visual)|sara-ui|intelligent\s+ui)\b/i;

const PURE_CODE_OR_DIFF_RE =
  /\b(?:git\s+diff|stack\s*trace|typeerror|syntaxerror|referenceerror|fix this (?:bug|error|code|function)|refactor this|write a (?:unit test|regex|sql query|bash script|python script)|commit message|pull request description)\b/i;

const TIER2_WIDGET_RE =
  /\b(?:interactive\s+(?:simulation|simulator|sandbox|widget|explainer|playground|demo|visualizer|visualiser|animation|canvas|model|tool)|(?:build|create|make)\s+(?:an?\s+)?interactive\s+(?:[\w-]+\s+){0,3}(?:sim|simulation|simulator|demo|visualizer|explainer|playground|widget|app)|simulate\s+how\b|physics\s+sim(?:ulation|ulator)?|orbit\s+sim(?:ulator)?|pendulum|wave\s+interference|sorting\s+visualiz(?:er|ation)|pathfinding\s+visualiz(?:er|ation)|fractal|cellular\s+automata|game\s+of\s+life|live\s+sandbox|mini\s+app|custom\s+widget)\b/i;

const CHART_INTENT_RE =
  /\b(?:bar\s+(?:chart|graph)|line\s+(?:chart|graph)|area\s+chart|pie\s+chart|doughnut\s+chart|donut\s+chart|scatter\s+(?:plot|chart)|radar\s+chart|histogram|(?:make|create|draw|show(?:\s+me)?|generate)\s+(?:a|an)\s+(?:[\w-]+\s+)?(?:chart|graph|plot)|plot\s+(?:this|the|a|my)|chart\s+(?:this|the|of|my)|graph\s+(?:this|the|of|my)|visualize\s+(?:this|these|the|my)\s+(?:numbers?|metrics?|data|revenue|growth|sales|trend|expenses?))\b/i;

const CALCULATOR_INTENT_RE =
  /\b(?:interactive\s+calculator|what-if\s+(?:calculator|model|tool|slider)|compound\s+interest\s+calculator|mortgage\s+calculator|roi\s+calculator|runway\s+calculator|pricing\s+calculator|budget\s+calculator|capacity\s+estimator|slider\s+to\s+adjust)\b/i;

const COMPARISON_INTENT_RE =
  /\b(?:comparison\s+table|compare\s+.+\s+(?:vs\.?|versus|against)\s+.+|side[- ]by[- ]side\s+comparison|decision\s+matrix|weigh\s+(?:these|the)\s+options)\b/i;

const DIAGRAM_INTENT_RE =
  /\b(?:architecture\s+diagram|system\s+diagram|sequence\s+diagram|state\s+(?:machine|diagram)|er\s+diagram|entity\s+relationship|flowchart|flow\s+chart|mermaid\s+diagram|workflow\s+diagram|pipeline\s+diagram|draw\s+(?:a|the)\s+diagram)\b/i;

const COMPOSITE_INTENT_RE =
  /\b(?:visual\s+(?:breakdown|guide|summary|overview|walkthrough)|interactive\s+(?:overview|guide|breakdown)|intelligent\s+ui)\b/i;

/**
 * Fast (<1 ms) deterministic pre-turn presentation router implementing RFC-042's
 * Hybrid 2-Tier Generative UI architecture:
 * - Tier 0 ("prose"): routine Q&A, greetings, pure code/debug/diffs -> 0 UI prompt tokens.
 * - Tier 1 (native React/Tailwind OKLCH): charts, comparisons, calculators, diagrams, composite.
 * - Tier 2 (hardened iframe sandbox): bespoke interactive simulations/widgets, auto-downgraded
 *   to Tier 1 on small BYOK models.
 */
export function routeIntelligentUiPresentation(params: {
  userMessage: string;
  modelId: string;
  customModel?: string | undefined;
  hasToolStructuredData?: boolean | undefined;
}): IntelligentUiRouteDecision {
  const modelTier = classifyByokModelTier(params.modelId, params.customModel);
  const text = params.userMessage.trim();

  if (!text || GREETING_OR_ACK_RE.test(text)) {
    return {
      tier: 0,
      surface: "prose",
      confidence: 0.98,
      modelTier,
      reason: "Greeting or short acknowledgement bypasses UI prompt overhead.",
    };
  }

  if (EXPLICIT_TEXT_ONLY_RE.test(text)) {
    return {
      tier: 0,
      surface: "prose",
      confidence: 0.97,
      modelTier,
      reason: "User explicitly requested text-only output.",
    };
  }

  if (PURE_CODE_OR_DIFF_RE.test(text) && !EXPLICIT_VISUAL_OVERRIDE_RE.test(text)) {
    return {
      tier: 0,
      surface: "prose",
      confidence: 0.93,
      modelTier,
      reason: "Pure code/debugging turn stays in native Markdown/code blocks.",
    };
  }

  if (TIER2_WIDGET_RE.test(text)) {
    if (modelTier === "small") {
      return {
        tier: 1,
        surface: "composite",
        confidence: 0.82,
        modelTier,
        downgradedFromTier2: true,
        reason: "Downgraded Tier 2 bespoke widget to Tier 1 native composite for small BYOK model.",
      };
    }
    return {
      tier: 2,
      surface: "widget",
      confidence: 0.9,
      modelTier,
      reason: "Bespoke interactive simulation or custom widget routed to Tier 2 sandbox.",
    };
  }

  if (CHART_INTENT_RE.test(text)) {
    return {
      tier: 1,
      surface: "chart",
      confidence: 0.92,
      modelTier,
      reason: "Quantitative chart/graph request routed to Tier 1 native ChartVisualRenderer.",
    };
  }

  if (CALCULATOR_INTENT_RE.test(text)) {
    return {
      tier: 1,
      surface: "calculator",
      confidence: 0.9,
      modelTier,
      reason: "Parameterized formula/what-if request routed to Tier 1 RippleCalculatorSurface.",
    };
  }

  if (COMPARISON_INTENT_RE.test(text)) {
    return {
      tier: 1,
      surface: "comparison",
      confidence: 0.88,
      modelTier,
      reason: "Multi-option comparison routed to Tier 1 ComparisonTableSurface.",
    };
  }

  if (DIAGRAM_INTENT_RE.test(text)) {
    return {
      tier: 1,
      surface: "diagram",
      confidence: 0.88,
      modelTier,
      reason: "Relational/architecture diagram request routed to Tier 1 Mermaid/composite diagram.",
    };
  }

  if (COMPOSITE_INTENT_RE.test(text) || params.hasToolStructuredData) {
    return {
      tier: 1,
      surface: "composite",
      confidence: 0.8,
      modelTier,
      reason: "Structured multi-part visual request routed to Tier 1 native composite.",
    };
  }

  return {
    tier: 0,
    surface: "prose",
    confidence: 0.85,
    modelTier,
    reason: "Routine conversational turn defaults to Tier 0 prose with zero UI overhead.",
  };
}

/**
 * Builds a compact, single-surface micro-schema prompt (~250–550 tokens) for the
 * routed visual tier, eliminating the extra `load_ui_schema` round-trip while
 * keeping Tier 0 prose turns at zero UI token cost.
 */
export function buildRoutedIntelligentUiGuidance(
  decision: IntelligentUiRouteDecision
): string | null {
  if (decision.tier === 0 || decision.surface === "prose") {
    return null;
  }

  switch (decision.surface) {
    case "chart":
      return `<routed_intelligent_ui tier="1" surface="chart">
Emit a native Tier 1 chart directly (no \`load_ui_schema\` call needed) inside \`\`\`sara-ui:chart JSON:
{"type":"chart","chartType":"bar"|"line"|"area"|"pie"|"doughnut"|"scatter"|"radar","title":"...","xAxisLabels":["..."],"series":[{"label":"...","values":[10,20]}]}
Rules:
- Use only grounded values from the prompt/context or transparently stated illustrative examples (never fabricate real-world statistics).
- All series must have finite numbers matching \`xAxisLabels.length\`; omit custom hex colors so Sara's polarity-tuned OKLCH palette (\`--sara-chart-1..8\`) renders crisply in both dark and light themes.
- Keep prose brief (1–3 sentences of insight) and never duplicate the full dataset in text.
</routed_intelligent_ui>`;

    case "comparison":
      return `<routed_intelligent_ui tier="1" surface="comparison">
Emit a native Tier 1 comparison matrix directly (no \`load_ui_schema\` call needed) inside \`\`\`sara-ui:table JSON:
{"type":"comparison_table","title":"...","takeaway":"...","columns":[{"key":"c1","header":"Criterion 1","isPrimary":true}],"rows":[{"criterion":"Option A"},{"criterion":"Option B"}],"criteria":[{"id":"c1","name":"Criterion 1","weight":8,"direction":"higher"}],"cells":[{"optionId":"Option A","criterionId":"c1","value":"...","score":8}],"recommendation":{"optionId":"Option A","rationale":"..."}}
Rules: 2–6 option rows (each with scalar \`criterion\`), 2–10 criteria matching columns 1-to-1, 1 cell per (row, criterion) pair, and \`optionId\` must exactly match a row's \`criterion\`.
</routed_intelligent_ui>`;

    case "calculator":
      return `<routed_intelligent_ui tier="1" surface="calculator">
Emit a native Tier 1 interactive calculator directly (no \`load_ui_schema\` call needed) inside \`\`\`sara-ui:ripple JSON:
{"version":"1.0","state":{"principal":10000,"rate":7},"ui":{"type":"SaraCalculator","props":{"title":"...","summary":"...","assumptions":["..."],"expression":"state.principal * (1 + state.rate / 100)","resultLabel":"Projected Value (USD)","inputs":[{"id":"principal","label":"Principal","min":0,"max":100000,"step":500,"control":"slider"},{"id":"rate","label":"Rate (%)","min":0,"max":30,"step":0.5,"control":"slider"}]}}}
Rules: 1–4 inputs (\`/^[a-z][a-z0-9_]{0,31}$/\`), \`min < max\`, \`min <= state[id] <= max\`, and \`expression\` uses only \`state.<id>\`, numbers, \`()\`, and \`+ - * /\`.
</routed_intelligent_ui>`;

    case "diagram":
      return `<routed_intelligent_ui tier="1" surface="diagram">
Emit a native Tier 1 diagram directly (no \`load_ui_schema\` call needed) using \`\`\`mermaid (preferred for flowcharts/sequences/states/ERDs) or \`\`\`sara-ui:composite with a \`diagram\` block:
{"type":"composite","title":"...","blocks":[{"kind":"diagram","direction":"LR","nodes":[{"id":"n1","title":"Step 1","detail":"..."}],"edges":[{"from":"n1","to":"n2","label":"..."}]}]}
Rules: Keep labels concise, quotes balanced, no dangling arrows, no ASCII diagrams, and let Sara's theme tokens style the diagram cleanly in dark and light mode.
</routed_intelligent_ui>`;

    case "composite":
      return `<routed_intelligent_ui tier="1" surface="composite">
Emit a native Tier 1 composite presentation directly (no \`load_ui_schema\` call needed) inside \`\`\`sara-ui:composite JSON:
{"type":"composite","title":"...","subtitle":"...","blocks":[...]}
Allowed block kinds (1–12): \`text\` {title?,body}, \`callout\` {tone:"insight"|"example"|"caution",title?,body}, \`steps\` {title?,steps:[{title,body}]}, \`plan\` {title?,steps:[{title,body}]}, \`comparison\` {title?,items:[{title,summary,points?}]}, \`diagram\` {title?,direction:"LR"|"TB",nodes,edges}, \`chart\` {chart:{type:"chart",...}}.
Rules: Prefer structured blocks over walls of text; never invent data or emit raw HTML.
</routed_intelligent_ui>`;

    case "widget":
      return `<routed_intelligent_ui tier="2" surface="widget">
Emit a bespoke, self-contained Tier 2 interactive widget directly (no \`load_ui_schema\` call needed) inside \`\`\`sara-ui:widget JSON:
{"type":"widget","title":"...","subtitle":"...","initialHeight":360,"provenance":"calc"|"sample"|"tool","css":"...","html":"...","js":"..."}
Rules:
- Self-contained vanilla HTML, CSS, SVG/Canvas 2D, and JS only. Network fetches, external CDNs, WebSockets, and WebRTC are blocked by sandbox CSP.
- Style with Sara's live OKLCH CSS variables so the widget seamlessly matches both dark and light themes: \`var(--surface-base)\`, \`var(--surface-raised)\`, \`var(--text-strong)\`, \`var(--text-base)\`, \`var(--text-muted)\`, \`var(--border-weak)\`, \`var(--sara-chart-1)\`..\`var(--sara-chart-6)\`, \`var(--sara-blue-bg)\`, \`var(--sara-blue-stroke)\`, \`var(--sara-blue-text)\`, \`var(--sara-teal-bg)\`, \`var(--sara-amber-bg)\`.
- Use \`window.SaraWidget?.sendFollowUp("...")\` for user-triggered follow-up buttons and \`window.SaraWidget?.openLink("https://...")\` for external HTTPS links.
- Set \`provenance\` honestly ("calc" for formulas/simulations, "sample" for illustrative data, "tool" for tool-grounded data) and keep \`initialHeight\` between 200 and 720.
</routed_intelligent_ui>`;
  }
}
