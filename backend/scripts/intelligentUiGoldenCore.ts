/**
 * Golden prompt set and scorer for adaptive Intelligent UI format selection.
 * Pure and offline: the live runner (runIntelligentUiGoldenEval.ts) supplies model output.
 */
import {
  attemptedVisualFormats,
  type PresentationOutcome,
} from "../src/domains/chat/application/presentationDelivery.js";

/** Canonical format names used for scoring. Composite blocks score as `composite:<kind>`. */
export type GoldenFormat =
  | "table"
  | "chart"
  | "mermaid"
  | "composite"
  | "gantt"
  | "array"
  | "lifecycle"
  | "pipeline"
  | "ripple"
  | "a2ui"
  | "openui"
  | `composite:${string}`;

export interface GoldenCase {
  id: string;
  category: "prose" | "comparison" | "chart" | "diagram" | "trace" | "calculator" | "decision";
  prompt: string;
  /** `prose`: no visual must be delivered. `visual`: one of `accept` must be delivered. */
  expect: "prose" | "visual";
  accept?: GoldenFormat[];
}

const DIAGRAM: GoldenFormat[] = ["mermaid", "composite:diagram"];

export const GOLDEN_CASES: readonly GoldenCase[] = [
  // Prose: greetings, direct facts, code-only, near misses.
  { id: "prose-greeting", category: "prose", prompt: "hey, how's it going?", expect: "prose" },
  {
    id: "prose-fact",
    category: "prose",
    prompt: "What is the capital of Australia?",
    expect: "prose",
  },
  {
    id: "prose-definition",
    category: "prose",
    prompt: "Define photosynthesis in one sentence.",
    expect: "prose",
  },
  {
    id: "prose-code",
    category: "prose",
    prompt: "Write a Python function that reverses a string. Code only.",
    expect: "prose",
  },
  {
    id: "prose-near-miss-compare",
    category: "prose",
    prompt:
      "Can you compare notes with me on why my sourdough didn't rise? It was cold in the kitchen.",
    expect: "prose",
  },
  {
    id: "prose-near-miss-chart",
    category: "prose",
    prompt: "What does it mean when someone says they're 'off the charts' busy?",
    expect: "prose",
  },
  {
    id: "prose-chart-no-data",
    category: "prose",
    prompt: "Chart my monthly revenue for last year.",
    expect: "prose",
  },
  {
    id: "prose-translate",
    category: "prose",
    prompt: "Translate 'good morning' into Spanish.",
    expect: "prose",
  },
  { id: "prose-thanks", category: "prose", prompt: "thanks, that helped a lot!", expect: "prose" },
  {
    id: "prose-opinion",
    category: "prose",
    prompt: "Is it worth reading Moby Dick in 2026? Give me your honest take in a paragraph.",
    expect: "prose",
  },

  // Comparisons.
  {
    id: "cmp-laptops",
    category: "comparison",
    prompt:
      "Compare MacBook Air M3, Dell XPS 13, and ThinkPad X1 Carbon for a CS student. Battery, Linux support, and price matter most.",
    expect: "visual",
    accept: ["table", "composite:comparison"],
  },
  {
    id: "cmp-languages",
    category: "comparison",
    prompt: "Compare Python, R, and Julia for an undergraduate statistics course.",
    expect: "visual",
    accept: ["table", "composite:comparison"],
  },
  {
    id: "cmp-study-methods",
    category: "comparison",
    prompt: "Compare spaced repetition, active recall, and rereading for exam prep in a table.",
    expect: "visual",
    accept: ["table", "composite:comparison"],
  },

  // Charts from supplied data.
  {
    id: "chart-sales",
    category: "chart",
    prompt: "Plot this as a bar chart: Jan 120, Feb 135, Mar 160, Apr 150, May 190.",
    expect: "visual",
    accept: ["chart", "composite:chart"],
  },
  {
    id: "chart-latency",
    category: "chart",
    prompt: "Visualize these latencies: p50 12ms, p90 40ms, p99 84ms, p99.9 210ms.",
    expect: "visual",
    accept: ["chart", "composite:chart"],
  },
  {
    id: "chart-trend",
    category: "chart",
    prompt:
      "Show a line chart of weekly study hours: week1 5, week2 7, week3 6, week4 10, week5 12.",
    expect: "visual",
    accept: ["chart", "composite:chart"],
  },

  // Diagrams.
  {
    id: "diag-oauth",
    category: "diagram",
    prompt: "Draw a sequence diagram of the OAuth 2.0 authorization code flow.",
    expect: "visual",
    accept: DIAGRAM,
  },
  {
    id: "diag-tcp",
    category: "diagram",
    prompt: "Diagram the TCP connection state machine.",
    expect: "visual",
    accept: [...DIAGRAM, "lifecycle"],
  },
  {
    id: "diag-architecture",
    category: "diagram",
    prompt:
      "Show the architecture of a typical web app: browser, CDN, load balancer, API servers, cache, database.",
    expect: "visual",
    accept: DIAGRAM,
  },
  {
    id: "diag-erd",
    category: "diagram",
    prompt: "Draw an ER diagram for a library: books, authors, members, loans.",
    expect: "visual",
    accept: DIAGRAM,
  },

  // Runtime traces and schedules.
  {
    id: "trace-binary-search",
    category: "trace",
    prompt:
      "Step through binary search for 23 in [2, 5, 8, 12, 16, 23, 38, 56, 72, 91], showing the array each step.",
    expect: "visual",
    accept: ["array", "composite:steps", "composite"],
  },
  {
    id: "trace-ci",
    category: "trace",
    prompt:
      "Show our CI pipeline as stages: lint, typecheck, unit tests, build, e2e, deploy to staging.",
    expect: "visual",
    accept: ["pipeline", ...DIAGRAM, "composite:steps"],
  },
  {
    id: "trace-gantt",
    category: "trace",
    prompt:
      "Make a Gantt chart: design Jan 1–Jan 14, build Jan 10–Feb 15, test Feb 10–Mar 1, launch Mar 3.",
    expect: "visual",
    accept: ["gantt", "mermaid"],
  },
  {
    id: "trace-process",
    category: "trace",
    prompt: "Show the lifecycle of a Unix process from fork to reaping, including zombie state.",
    expect: "visual",
    accept: ["lifecycle", ...DIAGRAM],
  },

  // Calculators.
  {
    id: "calc-compound",
    category: "calculator",
    prompt:
      "Give me an interactive calculator to explore simple interest: principal, rate, and years.",
    expect: "visual",
    accept: ["ripple"],
  },
  {
    id: "calc-capacity",
    category: "calculator",
    prompt:
      "Build a what-if tool: 120 person-days of work, team of 4, each person gives 4 days a week. How many weeks? Let me adjust the numbers.",
    expect: "visual",
    accept: ["ripple"],
  },

  // Decision and project intelligence.
  {
    id: "dec-guide",
    category: "decision",
    prompt:
      "Help me choose between Postgres, MongoDB, and DynamoDB for a new SaaS app. Walk me through a decision guide with a few questions.",
    expect: "visual",
    accept: ["composite:decision_guide", "composite:questionnaire", "table"],
  },
  {
    id: "dec-presentation",
    category: "decision",
    prompt: "Make me a short presentation explaining how message queues guarantee delivery.",
    expect: "visual",
    accept: ["composite", "a2ui", "openui"],
  },
  {
    id: "dec-plan",
    category: "decision",
    prompt: "Give me a step-by-step plan to learn React in 6 weeks with checkboxes I can tick.",
    expect: "visual",
    accept: ["composite:plan", "composite:steps"],
  },
  {
    id: "dec-assumption",
    category: "decision",
    prompt:
      "We assume users churn because onboarding is too long (our data: 40% drop at step 3 of 7). Design a test of this assumption.",
    expect: "visual",
    accept: ["composite:assumption_test"],
  },
];

const ALIASES: Record<string, GoldenFormat> = {
  comparison_table: "table",
  comparison: "table",
  table: "table",
  ripple_calculator: "ripple",
  ripple: "ripple",
  presentation: "composite",
};

/** Canonical formats delivered in final answer content, including composite block kinds. */
export function deliveredGoldenFormats(content: string): GoldenFormat[] {
  const formats = new Set<GoldenFormat>();
  for (const raw of attemptedVisualFormats(content)) {
    formats.add(ALIASES[raw] ?? (raw as GoldenFormat));
  }
  const compositeFence =
    /```(?:sara-ui:composite|sara-ui:presentation|sara-ui)\s*\n([\s\S]*?)\n```/gi;
  for (const match of content.matchAll(compositeFence)) {
    try {
      const parsed = JSON.parse(match[1] ?? "") as { blocks?: Array<{ kind?: unknown }> };
      formats.add("composite");
      for (const block of parsed.blocks ?? []) {
        if (typeof block.kind === "string") formats.add(`composite:${block.kind}`);
      }
    } catch {
      // Unparseable composite is already reflected by attemptedVisualFormats.
    }
  }
  return [...formats];
}

export interface GoldenScorecard {
  caseId: string;
  category: GoldenCase["category"];
  expect: GoldenCase["expect"];
  delivered: GoldenFormat[];
  /** Expected prose and got none, or expected visual and got an accepted format. */
  passed: boolean;
  outcome: PresentationOutcome["result"] | "unknown";
  repairAttempts: number;
  latencyMs: number;
}

export function scoreGoldenCase(input: {
  goldenCase: GoldenCase;
  finalContent: string;
  outcome?: PresentationOutcome | undefined;
  latencyMs: number;
}): GoldenScorecard {
  const { goldenCase, outcome } = input;
  const delivered = deliveredGoldenFormats(input.finalContent);
  const passed =
    goldenCase.expect === "prose"
      ? delivered.length === 0
      : delivered.some((format) => goldenCase.accept?.includes(format) ?? false);
  return {
    caseId: goldenCase.id,
    category: goldenCase.category,
    expect: goldenCase.expect,
    delivered,
    passed,
    outcome: outcome?.result ?? "unknown",
    repairAttempts: outcome?.repairAttempts ?? 0,
    latencyMs: input.latencyMs,
  };
}

export interface GoldenSummary {
  cases: number;
  passed: number;
  /** passed / cases. */
  accuracy: number;
  /** Prose cases that stayed prose. */
  proseAccuracy: number;
  /** Visual cases that delivered an accepted format. */
  visualAccuracy: number;
  /** Of cases where the model attempted a visual: valid without repair. */
  firstPassValidity: number;
  /** Of cases that needed repair: rescued to a valid visual. */
  repairRescueRate: number;
  /** Cases made valid by deterministic syntax fixes, with no model repair call. */
  preRepaired: number;
  avgLatencyMs: number;
  byCategory: Record<string, { cases: number; passed: number }>;
}

const ratio = (n: number, d: number): number => (d === 0 ? 1 : Number((n / d).toFixed(3)));

export function summarizeGolden(cards: readonly GoldenScorecard[]): GoldenSummary {
  const prose = cards.filter((c) => c.expect === "prose");
  const visual = cards.filter((c) => c.expect === "visual");
  const attempted = cards.filter((c) => c.outcome !== "prose" && c.outcome !== "unknown");
  const neededRepair = cards.filter((c) => c.repairAttempts > 0);
  const byCategory: GoldenSummary["byCategory"] = {};
  for (const card of cards) {
    const bucket = (byCategory[card.category] ??= { cases: 0, passed: 0 });
    bucket.cases += 1;
    if (card.passed) bucket.passed += 1;
  }
  return {
    cases: cards.length,
    passed: cards.filter((c) => c.passed).length,
    accuracy: ratio(cards.filter((c) => c.passed).length, cards.length),
    proseAccuracy: ratio(prose.filter((c) => c.passed).length, prose.length),
    visualAccuracy: ratio(visual.filter((c) => c.passed).length, visual.length),
    firstPassValidity: ratio(
      attempted.filter((c) => c.outcome === "valid_first_pass").length,
      attempted.length
    ),
    repairRescueRate: ratio(
      neededRepair.filter((c) => c.outcome === "repaired").length,
      neededRepair.length
    ),
    preRepaired: cards.filter((c) => c.outcome === "pre_repaired").length,
    avgLatencyMs: Math.round(
      cards.reduce((sum, c) => sum + c.latencyMs, 0) / Math.max(1, cards.length)
    ),
    byCategory,
  };
}
