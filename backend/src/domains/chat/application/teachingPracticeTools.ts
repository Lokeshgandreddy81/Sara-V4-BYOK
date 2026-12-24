import crypto from "node:crypto";
import {
  ConcludeInputSchema,
  DiagnoseVerdictInputSchema,
  ExplainInputSchema,
  PlanInitInputSchema,
  ProbeDoneInputSchema,
  ProbeInputSchema,
  ProblemInputSchema,
  QuizInputSchema,
  RecallInputSchema,
  normalizeQuestionRole,
  parseOptionsIfString,
  questionNeedsReveal,
  type ChatAgentToolEvent,
  type ConcludeCardPayload,
  type ExplainCardPayload,
  type ProblemCardPayload,
  type PromptAgent,
  type QuizCardPayload,
  type TeachingPlanEdge,
  type TeachingPlanNode,
  type TeachingPlanTree,
  type TeachingPracticeToolName,
  type TeachingPracticeToolResult,
} from "@charan-interiors/contracts";
import {
  TeachingPracticeSessionStore,
  getActivePromptAgent,
  teachingPracticeSessionStore,
} from "./teachingPracticeState.js";

export interface TeachingPracticeAnthropicToolDefinition {
  name: TeachingPracticeToolName;
  description: string;
  input_schema: Record<string, unknown>;
}

export const TEACHING_PRACTICE_TOOL_NAMES_BY_AGENT: Readonly<
  Record<PromptAgent, readonly TeachingPracticeToolName[]>
> = Object.freeze({
  prober: ["probe", "recall", "probe_done"] as const,
  teacher: ["plan_init", "quiz", "explain"] as const,
  practice: ["problem", "conclude"] as const,
  diagnoser: ["probe", "recall", "diagnose_verdict"] as const,
});

const ALL_TOOL_NAME_SET = new Set<string>([
  "probe",
  "recall",
  "probe_done",
  "plan_init",
  "quiz",
  "explain",
  "problem",
  "conclude",
  "diagnose_verdict",
]);

export function isTeachingPracticeToolName(name: string): name is TeachingPracticeToolName {
  return ALL_TOOL_NAME_SET.has(name);
}

/**
 * A teaching/practice tool's input and result carry the server-held answer key (`correctAnswer`,
 * `explanation`, a problem's `modelSolution`), so its live activity row keeps only the name and
 * summary. The learner sees the question through its card, which already strips the key.
 */
export function withoutAnswerKeyPayload(event: ChatAgentToolEvent): ChatAgentToolEvent {
  if (!isTeachingPracticeToolName(event.toolName)) return event;
  const { input: _input, output: _output, ...rest } = event;
  return rest;
}

// ─── Mermaid Plan Parser (learnharness/src/agent/tools/mermaid-plan.ts parity) ─

const NODE_SLUG_RE = /^[a-z0-9]+([_-][a-z0-9]+)*$/;
const MERMAID_HEADER_RE = /^(?:graph|flowchart)\s+(?:TD|TB|LR|RL|BT)\b/i;

export type MermaidParseResult =
  { ok: true; tree: TeachingPlanTree } | { ok: false; error: string };

interface ParsedNodeToken {
  id: string;
  title?: string;
}

function stripMermaidFence(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = /^```(?:mermaid)?\s*\r?\n([\s\S]*?)\r?\n```$/i.exec(trimmed);
  return fenceMatch?.[1]?.trim() ?? trimmed;
}

function parseNodeToken(
  rawToken: string
): { ok: true; token: ParsedNodeToken } | { ok: false; error: string } {
  const trimmed = rawToken.trim().replace(/;+$/, "").trim();
  if (!trimmed) {
    return { ok: false, error: "Empty node reference in mermaid graph." };
  }

  // Matches: id["Title"], id[Title], id(Title), id{Title}, or bare id
  const labeledMatch =
    /^([A-Za-z0-9_-]+)\s*(?:\["([^"]+)"\]|\[([^\]]+)\]|\("([^"]+)"\)|\(([^)]+)\)|\{"([^"]+)"\}|\{([^}]+)\})$/.exec(
      trimmed
    );
  if (labeledMatch) {
    const id = labeledMatch[1] ?? "";
    const title = (
      labeledMatch[2] ??
      labeledMatch[3] ??
      labeledMatch[4] ??
      labeledMatch[5] ??
      labeledMatch[6] ??
      labeledMatch[7] ??
      ""
    ).trim();
    if (!NODE_SLUG_RE.test(id)) {
      return {
        ok: false,
        error: `Invalid node slug "${id}". Use lowercase alphanumeric slugs with hyphens or underscores (e.g. "chain-rule").`,
      };
    }
    if (!title) {
      return { ok: false, error: `Node "${id}" has an empty label.` };
    }
    return { ok: true, token: { id, title } };
  }

  if (!NODE_SLUG_RE.test(trimmed)) {
    return {
      ok: false,
      error: `Invalid node slug "${trimmed}". Use lowercase alphanumeric slugs with hyphens or underscores (e.g. "chain-rule").`,
    };
  }
  return { ok: true, token: { id: trimmed } };
}

function detectCycle(
  nodes: readonly TeachingPlanNode[],
  edges: readonly TeachingPlanEdge[]
): string[] | null {
  const adjacency = new Map<string, string[]>();
  for (const node of nodes) adjacency.set(node.id, []);
  for (const edge of edges) {
    adjacency.get(edge.from)?.push(edge.to);
  }

  // 0 = unvisited, 1 = visiting, 2 = visited
  const state = new Map<string, number>();
  const stack: string[] = [];

  const dfs = (id: string): string[] | null => {
    state.set(id, 1);
    stack.push(id);
    for (const neighbor of adjacency.get(id) ?? []) {
      const neighborState = state.get(neighbor) ?? 0;
      if (neighborState === 1) {
        const cycleStart = stack.indexOf(neighbor);
        return [...stack.slice(cycleStart), neighbor];
      }
      if (neighborState === 0) {
        const cycle = dfs(neighbor);
        if (cycle) return cycle;
      }
    }
    stack.pop();
    state.set(id, 2);
    return null;
  };

  for (const node of nodes) {
    if ((state.get(node.id) ?? 0) === 0) {
      const cycle = dfs(node.id);
      if (cycle) return cycle;
    }
  }
  return null;
}

/**
 * Parse and validate a Mermaid DAG (`graph|flowchart TD|TB|LR|RL|BT`) for `plan_init`.
 * Enforces lowercase slug node IDs, rejects self-loops, and rejects cycles.
 */
export function parseMermaidPlan(rawMermaid: string): MermaidParseResult {
  const cleaned = stripMermaidFence(rawMermaid);
  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => line.replace(/%%.*$/, "").trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return { ok: false, error: "Mermaid plan is empty." };
  }

  const header = lines[0] ?? "";
  if (!MERMAID_HEADER_RE.test(header)) {
    return {
      ok: false,
      error: `Mermaid plan must begin with a graph/flowchart direction header (e.g. "graph TD" or "flowchart LR"), got "${header}".`,
    };
  }

  const nodeMap = new Map<string, TeachingPlanNode>();
  const edgeKeys = new Set<string>();
  const edges: TeachingPlanEdge[] = [];

  const upsertNode = (token: ParsedNodeToken) => {
    const existing = nodeMap.get(token.id);
    if (!existing) {
      nodeMap.set(token.id, { id: token.id, title: token.title ?? token.id });
    } else if (token.title && existing.title === existing.id) {
      nodeMap.set(token.id, { id: token.id, title: token.title });
    }
  };

  const edgeSplitRe = /\s*(?:-->|-.->|==>)(?:\|[^|]*\|)?\s*/;

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (/^(?:subgraph\b|end\b|classDef\b|class\b|style\b|linkStyle\b)/i.test(line)) {
      continue;
    }

    if (edgeSplitRe.test(line)) {
      const segments = line.split(edgeSplitRe).map((segment) => segment.trim());
      if (segments.length < 2 || segments.some((segment) => segment.length === 0)) {
        return { ok: false, error: `Malformed edge on line ${i + 1}: "${line}".` };
      }
      const parsedTokens: ParsedNodeToken[] = [];
      for (const segment of segments) {
        const parsed = parseNodeToken(segment);
        if (!parsed.ok) {
          return { ok: false, error: `Line ${i + 1}: ${parsed.error}` };
        }
        upsertNode(parsed.token);
        parsedTokens.push(parsed.token);
      }

      for (let j = 0; j < parsedTokens.length - 1; j += 1) {
        const from = parsedTokens[j]?.id;
        const to = parsedTokens[j + 1]?.id;
        if (!from || !to) continue;
        if (from === to) {
          return {
            ok: false,
            error: `Self-loop detected on node "${from}". Teaching plans must be acyclic DAGs.`,
          };
        }
        const key = `${from}->${to}`;
        if (!edgeKeys.has(key)) {
          edgeKeys.add(key);
          edges.push({ from, to });
        }
      }
    } else {
      const parsed = parseNodeToken(line);
      if (!parsed.ok) {
        return { ok: false, error: `Line ${i + 1}: ${parsed.error}` };
      }
      upsertNode(parsed.token);
    }
  }

  const nodes = Array.from(nodeMap.values());
  if (nodes.length === 0) {
    return { ok: false, error: "Mermaid plan contains no nodes." };
  }

  const cycle = detectCycle(nodes, edges);
  if (cycle) {
    return {
      ok: false,
      error: `Cycle detected in plan (${cycle.join(" -> ")}). Teaching plans must be acyclic DAGs.`,
    };
  }

  return { ok: true, tree: { nodes, edges } };
}

// ─── Anthropic Tool Definitions (Phase-Scoped) ──────────────────────────────

const QUIZ_OPTION_SCHEMA_JSON = {
  type: "object",
  additionalProperties: false,
  properties: {
    label: {
      type: "string",
      description: "Exact learner-facing option text. Do NOT include a description field.",
    },
    value: {
      type: "string",
      description: "Optional canonical value; defaults to label when omitted.",
    },
  },
  required: ["label"],
};

const TOOL_DEFINITIONS: Record<TeachingPracticeToolName, TeachingPracticeAnthropicToolDefinition> =
  {
    probe: {
      name: "probe",
      description:
        "Pose a diagnostic multiple-choice probe question during the prober phase. Do NOT pass role or nodeId. Options must NOT have a description field.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          question: { type: "string", description: "The diagnostic question to pose." },
          options: {
            type: "array",
            minItems: 2,
            items: QUIZ_OPTION_SCHEMA_JSON,
            description:
              "Distinct answer options (label and optional value only — no description).",
          },
          multiSelect: {
            type: "boolean",
            description: "Set true when multiple options are correct.",
          },
          explanation: {
            type: "string",
            description: "Clear explanation shown after the learner submits.",
          },
          correctAnswer: {
            oneOf: [{ type: "string" }, { type: "array", items: { type: "string" }, minItems: 1 }],
            description: "Exact value (or label) of the correct option(s).",
          },
          details: { type: "string", description: "Optional supporting context." },
        },
        required: ["question", "options", "explanation", "correctAnswer"],
      },
    },
    recall: {
      name: "recall",
      description:
        "Pose a diagnostic free-recall question during the prober phase. Commit to the full correctAnswer before posing. Do NOT pass role or nodeId.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          question: { type: "string", description: "The free-recall question." },
          correctAnswer: {
            type: "string",
            description: "Full committed answer revealed after the learner responds.",
          },
          details: { type: "string", description: "Optional supporting context." },
        },
        required: ["question", "correctAnswer"],
      },
    },
    probe_done: {
      name: "probe_done",
      description:
        "Conclude the prober phase with a structured dependency-strand assessment and hand off to the teacher phase. Only call when no question is currently open.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          assessment: {
            type: "object",
            properties: {
              strands: {
                type: "array",
                minItems: 1,
                items: {
                  type: "object",
                  properties: {
                    strand: { type: "string" },
                    assessment: { type: "string" },
                  },
                  required: ["strand", "assessment"],
                },
              },
              summary: { type: "string" },
            },
            required: ["strands"],
          },
        },
        required: ["assessment"],
      },
    },
    plan_init: {
      name: "plan_init",
      description:
        "Initialize or replace the teacher's concept DAG using a Mermaid graph (graph|flowchart TD|TB|LR|RL|BT) with lowercase slug node IDs.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          mermaid: {
            type: "string",
            description: "A valid acyclic Mermaid graph block with lowercase slug node IDs.",
          },
        },
        required: ["mermaid"],
      },
    },
    quiz: {
      name: "quiz",
      description:
        "Pose a teacher-phase multiple-choice question tied to an active plan_init nodeId. Use role='predict' BEFORE teaching a concept (arrives open) and role='check' AFTER teaching (collapses behind 'Check your understanding'). Options must NOT have a description field.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          role: {
            type: "string",
            enum: ["predict", "check"],
            description:
              "'predict' before teaching (arrives open) or 'check' after teaching (collapsed).",
          },
          nodeId: {
            type: "string",
            description: "Slug of an active node from plan_init.",
          },
          question: { type: "string" },
          options: {
            type: "array",
            minItems: 2,
            items: QUIZ_OPTION_SCHEMA_JSON,
          },
          multiSelect: { type: "boolean" },
          explanation: { type: "string" },
          correctAnswer: {
            oneOf: [{ type: "string" }, { type: "array", items: { type: "string" }, minItems: 1 }],
          },
          details: { type: "string" },
        },
        required: ["role", "nodeId", "question", "options", "explanation", "correctAnswer"],
      },
    },
    explain: {
      name: "explain",
      description:
        "Pose a teacher-phase free-recall question tied to an active plan_init nodeId. Commit to the full correctAnswer before posing.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          role: { type: "string", enum: ["predict", "check"] },
          nodeId: { type: "string", description: "Slug of an active node from plan_init." },
          question: { type: "string" },
          correctAnswer: {
            type: "string",
            description: "Full committed answer revealed after the learner submits.",
          },
          details: { type: "string" },
        },
        required: ["role", "nodeId", "question", "correctAnswer"],
      },
    },
    problem: {
      name: "problem",
      description:
        "Pose a standalone practice problem in /practice mode. You MUST commit the full modelSolution before posing (it stays hidden from the learner until conclude). Only one problem may be active at a time.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          statement: { type: "string", description: "Self-contained problem statement." },
          mode: {
            type: "string",
            enum: ["recall", "discrimination", "composition"],
            description: "Demand mode of the problem.",
          },
          target: {
            type: "array",
            items: { type: "string" },
            description: "Optional target skills or concepts.",
          },
          modelSolution: {
            type: "string",
            description:
              "Full worked model solution committed before posing (hidden until conclude).",
          },
        },
        required: ["statement", "mode", "modelSolution"],
      },
    },
    conclude: {
      name: "conclude",
      description:
        "Conclude the active practice problem, revealing the committed modelSolution verbatim and pausing until the learner explicitly moves on.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          outcome: {
            type: "string",
            enum: ["solved", "solvedWithHints", "movedOn", "surrendered", "dismissed"],
          },
          verdict: {
            type: "string",
            description: "Concise diagnostic verdict on the learner's work.",
          },
          rung: {
            type: ["string", "null"],
            enum: ["R0", "R1", "R2", "R3", "R4", "R5", null],
          },
          missClass: {
            type: ["string", "null"],
            enum: ["cue", "discrimination", "execution", "careless", "structural", null],
          },
          retest: { type: "boolean" },
        },
        required: ["outcome", "verdict", "rung", "missClass", "retest"],
      },
    },
    diagnose_verdict: {
      name: "diagnose_verdict",
      description:
        "End the /diagnose probe with a readiness verdict and hand off to teaching from the gap. Only valid once at least 2 diagnostic questions are answered and none is open. Calling it ends your turn; teaching starts immediately after.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          verified: {
            type: "array",
            items: { type: "string" },
            maxItems: 12,
            description:
              "Prerequisites/concepts the learner demonstrated (skip these). Empty when nothing was verified.",
          },
          gap: {
            type: "string",
            description: "The single most important missing prerequisite or sub-concept.",
          },
          nextStep: {
            type: "string",
            description:
              "Where teaching starts: the gap, anchored in the roadmap node's stage and what it unlocks next.",
          },
        },
        required: ["verified", "gap", "nextStep"],
      },
    },
  };

/**
 * Return the exact phase-scoped tool definitions for the active prompt agent.
 * - `prober` -> probe, recall, probe_done
 * - `teacher` -> plan_init, quiz, explain
 * - `practice` -> problem, conclude
 * - `diagnoser` -> probe, recall, diagnose_verdict (plus `lookup_roadmap_node`, added by the turn)
 */
export function getTeachingPracticeToolDefinitions(
  agent: PromptAgent
): TeachingPracticeAnthropicToolDefinition[] {
  return TEACHING_PRACTICE_TOOL_NAMES_BY_AGENT[agent].map((name) => TOOL_DEFINITIONS[name]);
}

// ─── Tool Execution & Validation ────────────────────────────────────────────

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function formatZodIssues(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): string {
  return issues
    .map((issue) => {
      const path = issue.path.map(String).join(".");
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join("; ");
}

function healCorrectAnswerAgainstOptions(rawCorrect: unknown, rawOptions: unknown): unknown {
  if (!Array.isArray(rawOptions) || rawOptions.length === 0) return rawCorrect;
  const opts = rawOptions
    .filter(
      (o): o is { label: string; value?: string } =>
        isPlainRecord(o) && typeof o["label"] === "string"
    )
    .map((o) => ({
      label: o.label,
      value: typeof o.value === "string" && o.value.trim().length > 0 ? o.value : o.label,
    }));
  if (opts.length === 0) return rawCorrect;

  const resolveSingle = (candidate: unknown): unknown => {
    if (typeof candidate !== "string") return candidate;
    const trimmed = candidate.trim();
    if (!trimmed) return candidate;
    const lower = trimmed.toLowerCase();

    const exactVal = opts.find((o) => o.value === trimmed);
    if (exactVal) return exactVal.value;

    const exactLabel = opts.find((o) => o.label === trimmed);
    if (exactLabel) return exactLabel.value;

    const ciMatch = opts.find(
      (o) => o.value.trim().toLowerCase() === lower || o.label.trim().toLowerCase() === lower
    );
    if (ciMatch) return ciMatch.value;

    if (/^[a-z]$/i.test(trimmed)) {
      const idx = trimmed.toUpperCase().charCodeAt(0) - 65;
      if (idx >= 0 && idx < opts.length) return opts[idx]!.value;
    }
    if (/^[1-9]$/.test(trimmed)) {
      const idx = Number(trimmed) - 1;
      if (idx >= 0 && idx < opts.length) return opts[idx]!.value;
    }
    return candidate;
  };

  if (Array.isArray(rawCorrect)) {
    return rawCorrect.map(resolveSingle);
  }
  return resolveSingle(rawCorrect);
}

function preprocessQuizLikeInput(raw: unknown, includeRoleNormalization: boolean): unknown {
  if (!isPlainRecord(raw)) return raw;
  const copy: Record<string, unknown> = { ...raw };
  if ("options" in copy) {
    const rawOptions = copy["options"];
    if (typeof rawOptions === "string" || Array.isArray(rawOptions) || rawOptions === undefined) {
      copy["options"] = parseOptionsIfString(rawOptions);
    }
  }
  if ("correctAnswer" in copy && "options" in copy) {
    copy["correctAnswer"] = healCorrectAnswerAgainstOptions(copy["correctAnswer"], copy["options"]);
  }
  if (includeRoleNormalization && "role" in copy) {
    const normalized = normalizeQuestionRole(copy["role"]);
    if (normalized) {
      copy["role"] = normalized;
    }
  }
  return copy;
}

function preprocessExplainInput(raw: unknown): unknown {
  if (!isPlainRecord(raw)) return raw;
  const copy: Record<string, unknown> = { ...raw };
  if ("role" in copy) {
    const normalized = normalizeQuestionRole(copy["role"]);
    if (normalized) {
      copy["role"] = normalized;
    }
  }
  return copy;
}

function makeCardId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

export interface ExecuteTeachingPracticeToolParams {
  conversationId: string;
  toolName: TeachingPracticeToolName;
  input: unknown;
  store?: TeachingPracticeSessionStore;
}

export function executeTeachingPracticeTool(
  params: ExecuteTeachingPracticeToolParams
): TeachingPracticeToolResult {
  const store = params.store ?? teachingPracticeSessionStore;
  const state = store.getOrCreate(params.conversationId);
  const activeAgent = getActivePromptAgent(state);

  if (!activeAgent) {
    return {
      ok: false,
      tool: params.toolName,
      text: `Tool "${params.toolName}" cannot run in default chat mode. Start /teaching or /practice first.`,
      error: "No active teaching or practice mode.",
    };
  }

  const allowedTools = TEACHING_PRACTICE_TOOL_NAMES_BY_AGENT[activeAgent];
  if (!allowedTools.includes(params.toolName)) {
    return {
      ok: false,
      tool: params.toolName,
      text: `Tool "${params.toolName}" is not available in the "${activeAgent}" phase. Allowed tools: ${allowedTools.join(", ")}.`,
      error: `Tool "${params.toolName}" is disallowed in phase "${activeAgent}".`,
    };
  }

  /** /diagnose spends one of its question budget per probe/recall; refused once spent or before grounding. */
  const reserveDiagnosticQuestionIfDiagnosing = (
    tool: "probe" | "recall"
  ): TeachingPracticeToolResult | null => {
    if (activeAgent !== "diagnoser") return null;
    const reserved = store.reserveDiagnosticQuestion(params.conversationId);
    if (reserved.ok) return null;
    const error = reserved.error ?? "Could not pose a diagnostic question.";
    return { ok: false, tool, text: error, error };
  };

  switch (params.toolName) {
    case "probe": {
      const parsed = ProbeInputSchema.safeParse(preprocessQuizLikeInput(params.input, false));
      if (!parsed.success) {
        const err = formatZodIssues(parsed.error.issues);
        return {
          ok: false,
          tool: "probe",
          text: `Invalid probe input: ${err}`,
          error: err,
        };
      }
      const refusal = reserveDiagnosticQuestionIfDiagnosing("probe");
      if (refusal) return refusal;
      const id = makeCardId("probe");
      const card: QuizCardPayload = {
        kind: "probe",
        id,
        question: parsed.data.question,
        options: parsed.data.options.map((opt) => ({
          label: opt.label,
          value: opt.value ?? opt.label,
        })),
        ...(parsed.data.multiSelect !== undefined ? { multiSelect: parsed.data.multiSelect } : {}),
        explanation: parsed.data.explanation,
        correctAnswer: parsed.data.correctAnswer,
        ...(parsed.data.details !== undefined ? { details: parsed.data.details } : {}),
      };
      store.markQuestionOpened(params.conversationId, card);
      return {
        ok: true,
        tool: "probe",
        terminateTurn: true,
        text: "Probe question posed to learner. Wait for the learner's response.",
        details: {
          card,
          needsReveal: questionNeedsReveal("probe", parsed.data, "prober"),
        },
      };
    }

    case "recall": {
      const parsed = RecallInputSchema.safeParse(params.input);
      if (!parsed.success) {
        const err = formatZodIssues(parsed.error.issues);
        return {
          ok: false,
          tool: "recall",
          text: `Invalid recall input: ${err}`,
          error: err,
        };
      }
      const refusal = reserveDiagnosticQuestionIfDiagnosing("recall");
      if (refusal) return refusal;
      const id = makeCardId("recall");
      const card: ExplainCardPayload = {
        kind: "recall",
        id,
        question: parsed.data.question,
        correctAnswer: parsed.data.correctAnswer,
        ...(parsed.data.details !== undefined ? { details: parsed.data.details } : {}),
      };
      store.markQuestionOpened(params.conversationId, card);
      return {
        ok: true,
        tool: "recall",
        terminateTurn: true,
        text: "Recall question posed to learner. Wait for the learner's response.",
        details: {
          card,
          needsReveal: questionNeedsReveal("recall", parsed.data, "prober"),
        },
      };
    }

    case "probe_done": {
      const parsed = ProbeDoneInputSchema.safeParse(params.input);
      if (!parsed.success) {
        const err = formatZodIssues(parsed.error.issues);
        return {
          ok: false,
          tool: "probe_done",
          text: `Invalid probe_done input: ${err}`,
          error: err,
        };
      }
      const transition = store.recordProbeDone(params.conversationId, parsed.data.assessment, true);
      if (!transition.ok) {
        return {
          ok: false,
          tool: "probe_done",
          text: transition.error ?? "Could not conclude probe phase.",
          error: transition.error ?? "Could not conclude probe phase.",
        };
      }
      return {
        ok: true,
        tool: "probe_done",
        terminateTurn: true,
        text: "Probe concluded. Transitioned to teacher phase.",
        details: {
          phase: "teacher",
          assessment: parsed.data.assessment,
        },
      };
    }

    case "plan_init": {
      const parsed = PlanInitInputSchema.safeParse(params.input);
      if (!parsed.success) {
        const err = formatZodIssues(parsed.error.issues);
        return {
          ok: false,
          tool: "plan_init",
          text: `Invalid plan_init input: ${err}`,
          error: err,
        };
      }
      const mermaidResult = parseMermaidPlan(parsed.data.mermaid);
      if (!mermaidResult.ok) {
        return {
          ok: false,
          tool: "plan_init",
          text: `Invalid mermaid plan: ${mermaidResult.error}`,
          error: mermaidResult.error,
        };
      }
      const updated = store.setPlanTree(params.conversationId, mermaidResult.tree);
      if (!updated.ok) {
        return {
          ok: false,
          tool: "plan_init",
          text: updated.error ?? "Failed to update teaching plan.",
          error: updated.error ?? "Failed to update teaching plan.",
        };
      }
      const nodeSlugs = mermaidResult.tree.nodes.map((node) => node.id).join(", ");
      return {
        ok: true,
        tool: "plan_init",
        terminateTurn: false,
        text: `Plan initialized with ${mermaidResult.tree.nodes.length} nodes (${nodeSlugs}) and ${mermaidResult.tree.edges.length} edges.`,
        details: {
          planTree: mermaidResult.tree,
        },
      };
    }

    case "quiz": {
      const parsed = QuizInputSchema.safeParse(preprocessQuizLikeInput(params.input, true));
      if (!parsed.success) {
        const err = formatZodIssues(parsed.error.issues);
        return {
          ok: false,
          tool: "quiz",
          text: `Invalid quiz input: ${err}`,
          error: err,
        };
      }
      const nodeVisit = store.markPlanNodeVisited(params.conversationId, parsed.data.nodeId);
      if (!nodeVisit.ok) {
        return {
          ok: false,
          tool: "quiz",
          text: nodeVisit.error ?? "Invalid nodeId for quiz.",
          error: nodeVisit.error ?? "Invalid nodeId for quiz.",
        };
      }
      const id = makeCardId("quiz");
      const needsReveal = questionNeedsReveal("quiz", parsed.data, "teacher");
      const card: QuizCardPayload = {
        kind: "quiz",
        id,
        role: parsed.data.role,
        nodeId: parsed.data.nodeId,
        question: parsed.data.question,
        options: parsed.data.options.map((opt) => ({
          label: opt.label,
          value: opt.value ?? opt.label,
        })),
        ...(parsed.data.multiSelect !== undefined ? { multiSelect: parsed.data.multiSelect } : {}),
        explanation: parsed.data.explanation,
        correctAnswer: parsed.data.correctAnswer,
        ...(parsed.data.details !== undefined ? { details: parsed.data.details } : {}),
      };
      store.markQuestionOpened(params.conversationId, card);
      return {
        ok: true,
        tool: "quiz",
        terminateTurn: true,
        text: `Quiz (${parsed.data.role}) posed for node "${parsed.data.nodeId}". Wait for the learner's response.`,
        details: {
          card,
          needsReveal,
        },
      };
    }

    case "explain": {
      const parsed = ExplainInputSchema.safeParse(preprocessExplainInput(params.input));
      if (!parsed.success) {
        const err = formatZodIssues(parsed.error.issues);
        return {
          ok: false,
          tool: "explain",
          text: `Invalid explain input: ${err}`,
          error: err,
        };
      }
      const nodeVisit = store.markPlanNodeVisited(params.conversationId, parsed.data.nodeId);
      if (!nodeVisit.ok) {
        return {
          ok: false,
          tool: "explain",
          text: nodeVisit.error ?? "Invalid nodeId for explain.",
          error: nodeVisit.error ?? "Invalid nodeId for explain.",
        };
      }
      const id = makeCardId("explain");
      const needsReveal = questionNeedsReveal("explain", parsed.data, "teacher");
      const card: ExplainCardPayload = {
        kind: "explain",
        id,
        role: parsed.data.role,
        nodeId: parsed.data.nodeId,
        question: parsed.data.question,
        correctAnswer: parsed.data.correctAnswer,
        ...(parsed.data.details !== undefined ? { details: parsed.data.details } : {}),
      };
      store.markQuestionOpened(params.conversationId, card);
      return {
        ok: true,
        tool: "explain",
        terminateTurn: true,
        text: `Explain (${parsed.data.role}) question posed for node "${parsed.data.nodeId}". Wait for the learner's response.`,
        details: {
          card,
          needsReveal,
        },
      };
    }

    case "problem": {
      const parsed = ProblemInputSchema.safeParse(params.input);
      if (!parsed.success) {
        const err = formatZodIssues(parsed.error.issues);
        return {
          ok: false,
          tool: "problem",
          text: `Invalid problem input: ${err}`,
          error: err,
        };
      }
      const id = makeCardId("prob");
      const posed = store.posePracticeProblem(params.conversationId, {
        id,
        statement: parsed.data.statement,
        mode: parsed.data.mode,
        ...(parsed.data.target ? { target: parsed.data.target } : {}),
        modelSolution: parsed.data.modelSolution,
      });
      if (!posed.ok) {
        return {
          ok: false,
          tool: "problem",
          text: posed.error ?? "Could not pose practice problem.",
          error: posed.error ?? "Could not pose practice problem.",
        };
      }
      // Learner-facing card strictly omits modelSolution until conclude!
      const card: ProblemCardPayload = {
        kind: "problem",
        id,
        statement: parsed.data.statement,
        mode: parsed.data.mode,
        ...(parsed.data.target ? { target: parsed.data.target } : {}),
      };
      return {
        ok: true,
        tool: "problem",
        terminateTurn: true,
        text: "Practice problem posed with committed modelSolution (hidden from learner until conclude). Wait for the learner's attempt.",
        details: {
          card,
          problemId: id,
        },
      };
    }

    case "conclude": {
      const parsed = ConcludeInputSchema.safeParse(params.input);
      if (!parsed.success) {
        const err = formatZodIssues(parsed.error.issues);
        return {
          ok: false,
          tool: "conclude",
          text: `Invalid conclude input: ${err}`,
          error: err,
        };
      }
      const concludedResult = store.concludePracticeProblem(params.conversationId, parsed.data);
      if (!concludedResult.ok || !concludedResult.concluded) {
        return {
          ok: false,
          tool: "conclude",
          text: concludedResult.error ?? "Could not conclude practice problem.",
          error: concludedResult.error ?? "Could not conclude practice problem.",
        };
      }
      const concluded = concludedResult.concluded;
      const card: ConcludeCardPayload = {
        kind: "conclude",
        id: concluded.problemId,
        outcome: concluded.outcome,
        verdict: concluded.verdict,
        rung: concluded.rung,
        missClass: concluded.missClass,
        retest: concluded.retest,
        modelSolution: concluded.modelSolution,
        statement: concluded.statement,
        paused: true,
      };
      return {
        ok: true,
        tool: "conclude",
        terminateTurn: false,
        text: "Practice problem concluded. Committed modelSolution revealed verbatim; paused until learner explicitly moves on.",
        details: {
          card,
          concludePaused: true,
        },
      };
    }

    case "diagnose_verdict": {
      const parsed = DiagnoseVerdictInputSchema.safeParse(params.input);
      if (!parsed.success) {
        const err = formatZodIssues(parsed.error.issues);
        return {
          ok: false,
          tool: "diagnose_verdict",
          text: `Invalid diagnose_verdict input: ${err}`,
          error: err,
        };
      }
      const transition = store.recordReadinessVerdict(params.conversationId, parsed.data);
      if (!transition.ok) {
        const error = transition.error ?? "Could not record the readiness verdict.";
        return { ok: false, tool: "diagnose_verdict", text: error, error };
      }
      return {
        ok: true,
        tool: "diagnose_verdict",
        terminateTurn: true,
        text: "Readiness verdict recorded. Handing off to teaching from the gap.",
        details: { phase: "teacher", verdict: parsed.data },
      };
    }
  }
}
