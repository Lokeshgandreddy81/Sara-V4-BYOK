export type UiFormatCategory =
  | "comparison"
  | "visuals_and_diagrams"
  | "interactive_widget";

export type UiFormatKey =
  | "comparison_table"
  | "diagrams"
  | "charts"
  | "pipeline"
  | "widget";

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
  visuals_and_diagrams: {
    title: "Diagrams, Charts & Execution Pipelines",
    preamble:
      "Never emit ASCII/```text diagrams, fabricated data, or unsafe scripts/HTML. Answer in prose if required data is missing.",
  },
  interactive_widget: {
    title: "Sandboxed Interactive Widget",
    preamble:
      "Self-contained HTML/CSS/SVG/Canvas/JS rendered inside Sara's sandboxed iframe; never rely on external network calls.",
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
  diagrams: {
    category: "visuals_and_diagrams",
    fence: "```mermaid or ```svg",
    when: "Relationships, flows, sequences, architectures, state machines, or custom spatial/board/grid visuals.",
    contract:
      "Mermaid headers: `flowchart LR|TD`, `graph`, `sequenceDiagram`, `classDiagram(-v2)`, `stateDiagram(-v2)`, `erDiagram`, `journey`, `gantt`, `pie`, `mindmap`, `timeline`, `gitGraph`, `quadrantChart` (>=1 body line). SVG: valid `<svg ...>...</svg>` root.",
    rules:
      "Mermaid must have balanced quotes and `subgraph`/`end` blocks, no dangling connectors (`-->`, `---`), and no `<script>`, `<foreignObject>`, `javascript:`, or `on*=` attributes. SVG forbids `<script>`, `<foreignObject>`, `<animate>`, `<set>`, `<animatetransform>`, event attributes, and unsafe URIs.",
  },
  charts: {
    category: "visuals_and_diagrams",
    fence: "```sara-ui:chart (JSON)",
    when: "Plotting quantitative values grounded in supplied context or transparently calculable data.",
    contract:
      '{"type":"chart","chartType":"bar"|"line"|"area"|"pie"|"doughnut"|"scatter"|"radar","title?":"...","xAxisLabels?":["..."],"series":[{"label":"...","values":[1,2],"xValues?":[1,2],"color?":"..."}]} (1–24 series, 1–500 finite numbers).',
    rules:
      "All series must match in length; `xAxisLabels` required with exact point count for non-scatter charts; `scatter` requires `xValues` per series; `radar` requires >=3 dimensions; `pie`/`doughnut` forbid negative values and require positive sum.",
  },
  pipeline: {
    category: "visuals_and_diagrams",
    fence: "```sara-ui:pipeline (JSON)",
    when: "Teaching multi-stage compiler, runtime, or request execution pipelines.",
    contract:
      '{"type":"execution_pipeline","title":"...","technology":"...","criticalInsight?":"...","stages":[{"id":"parse","title":"Parse","subtitle?":"...","description":"...","inputFormat?":"...","outputFormat?":"...","internalMechanism":"...","runtimeRealityNote?":"..."}]}',
    rules: "1–100 stages with unique `id` (case-insensitive).",
  },
  widget: {
    category: "interactive_widget",
    fence: "```sara-ui:widget (JSON)",
    when: "Bespoke interactive simulations, calculators, physics/math/algorithm playgrounds, or custom SVG/Canvas explainers.",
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
  diagram: "diagrams",
  mermaid: "diagrams",
  svg: "diagrams",
  "sara-ui:diagram": "diagrams",
  "sara-ui:flowchart": "diagrams",
  chart: "charts",
  "sara-ui:chart": "charts",
  "sara-ui:pipeline": "pipeline",
  execution_pipeline: "pipeline",
  "sara-ui:widget": "widget",
  sandbox: "widget",
};

export const COMPACT_ADAPTIVE_UI_INDEX = `<adaptive_intelligent_ui>
Answer in clean Markdown prose for direct facts, short answers, code edits, or when inputs are missing (never invent data, prices, URLs, or scores; no ASCII diagrams).
Before emitting a visual fence, call \`load_ui_schema\` with the matching live key(s):
- \`comparison_table\` (\`sara-ui:table\`): 2–6 options across 2–10 criteria.
- \`charts\` (\`sara-ui:chart\`): plots grounded in supplied data.
- \`diagrams\` (\`mermaid\`/\`svg\`): flows, sequences, architectures, states, ERDs.
- \`pipeline\` (\`sara-ui:pipeline\`): multi-stage execution pipelines.
- \`widget\` (\`sara-ui:widget\`): sandboxed HTML/CSS/JS/SVG interactive tools.
Never emit retired formats (\`sara-ui:composite\`, \`sara-ui:ripple\`, \`sara-ui:gantt\`, \`sara-ui:array\`, \`sara-ui:lifecycle\`, \`a2ui\`, \`openui\`).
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
    "Load the exact fence syntax, JSON schema contract, and grounding rules for one or more live Sara adaptive UI visual format keys before emitting specialized visual blocks.",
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
        maxItems: 5,
        description:
          "Live format keys to load, e.g. ['comparison_table'], ['charts'], ['diagrams'], ['pipeline'], or ['widget'].",
      },
    },
    required: ["formats"],
  },
  execute(input: Record<string, unknown>): { content: string; isError?: boolean } {
    return executeLoadUiSchema(input);
  },
} as const;
