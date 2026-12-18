import crypto from "node:crypto";
import {
  EmitTeachbackVerdictInputSchema,
  LearnerTeachbackStateSchema,
  RecordTeachbackProbeInputSchema,
  StartTeachbackSessionInputSchema,
  TEACHBACK_MAX_TURNS,
  TeachbackMetadataSchema,
  TeachbackVerdictSchema,
  type LearnerTeachbackState,
  type TeachbackMetadata,
  type TeachbackSessionState,
  type TeachbackVerdict,
} from "@charan-interiors/contracts";
import {
  LOOKUP_ROADMAP_NODE_TOOL_DEFINITION,
  LOOKUP_ROADMAP_NODE_TOOL_NAME,
} from "./knowledgeGroundingTools.js";

export interface TeachbackAnthropicToolDefinition {
  name: string;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: readonly string[];
    additionalProperties?: boolean;
  };
}

export const TEACHBACK_TOOL_NAMES = [
  "start_teachback_session",
  "record_teachback_probe",
  "emit_teachback_verdict",
] as const;

export type TeachbackToolName = (typeof TEACHBACK_TOOL_NAMES)[number];

export function isTeachbackToolName(name: string): name is TeachbackToolName {
  return (TEACHBACK_TOOL_NAMES as readonly string[]).includes(name);
}

/**
 * Strictly projects server-side teach-back state into a learner-safe view.
 * NEVER exposes `rubric`, invariant statements, or `plantedMisconception`.
 */
export function toLearnerTeachbackState(state: TeachbackSessionState): LearnerTeachbackState {
  return LearnerTeachbackStateSchema.parse({
    sessionId: state.sessionId,
    topic: state.topic,
    ...(state.roadmapNodeId ? { roadmapNodeId: state.roadmapNodeId } : {}),
    turnCount: state.turnCount,
    maxTurns: state.maxTurns,
    invariantCount: state.rubric.invariants.length,
    concluded: state.concluded,
  });
}

export function toTeachbackMetadata(
  state: TeachbackSessionState | undefined,
  topic?: string
): TeachbackMetadata {
  if (!state) {
    return TeachbackMetadataSchema.parse({
      mode: "teachback",
      ...(topic ? { topic } : {}),
    });
  }

  return TeachbackMetadataSchema.parse({
    mode: "teachback",
    topic: state.topic,
    activeSessionId: state.sessionId,
    turnCount: state.turnCount,
    maxTurns: state.maxTurns,
    concluded: state.concluded,
    session: toLearnerTeachbackState(state),
    ...(state.concluded && state.verdict ? { verdict: state.verdict } : {}),
  });
}

export function getTeachbackSystemPrompt(state?: TeachbackSessionState, topic?: string): string {
  const base = [
    "You are Sara in `/teachback` (Feynman Teach-Back Mode).",
    "Your goal is to test deep mastery by having the learner teach the concept back to you.",
    `1. On the first turn, optionally call \`${LOOKUP_ROADMAP_NODE_TOOL_NAME}\` to ground the concept in Sara's curated roadmaps.`,
    "2. Call `start_teachback_session` with a server-held mastery rubric containing 3–4 concrete invariants and 1 realistic `plantedMisconception`.",
    "3. Stay in character as a curious, sharp junior engineer who genuinely holds that `plantedMisconception`. Ask focused follow-up questions in natural prose (never announce the rubric, never list the invariants, and never say 'my planted misconception is...').",
    `4. On each learner explanation turn (up to ${TEACHBACK_MAX_TURNS} turns total), call \`record_teachback_probe\` if you still need to probe an uncovered invariant or test whether they catch your misconception.`,
    `5. As soon as the learner clearly covers the invariants and corrects your misconception — OR once turn ${TEACHBACK_MAX_TURNS} is reached — step out of character and call \`emit_teachback_verdict\` with an honest structured Mastery Verdict, then summarize their strengths and next step warmly.`,
  ].join("\n");

  if (!state) {
    return topic ? `${base}\n\nRequested topic: ${topic}` : base;
  }

  const remaining = Math.max(0, state.maxTurns - state.turnCount);
  const rubricContext = [
    `Active Teach-Back Session: ${state.sessionId} (topic: ${state.topic})`,
    `Turns used: ${state.turnCount}/${state.maxTurns} (${remaining} probes remaining).`,
    "Private server-held rubric (DO NOT quote or leak before emit_teachback_verdict):",
    ...state.rubric.invariants.map((inv) => `- [${inv.id}] ${inv.statement}`),
    `Planted misconception held by your junior-engineer persona: ${state.rubric.plantedMisconception}`,
    remaining === 0
      ? "MAX TURNS REACHED: Do NOT probe again. Call `emit_teachback_verdict` now."
      : "Continue probing or call `emit_teachback_verdict` if mastery is already demonstrated.",
  ].join("\n");

  return `${base}\n\n${rubricContext}`;
}

export class TeachbackSessionStore {
  private readonly byConversation = new Map<string, TeachbackSessionState>();
  private readonly bySessionId = new Map<string, TeachbackSessionState>();

  startSession(
    conversationId: string,
    rubric: TeachbackSessionState["rubric"]
  ): TeachbackSessionState {
    const sessionId = `tb-${crypto.randomUUID().slice(0, 8)}`;
    const state: TeachbackSessionState = {
      sessionId,
      conversationId,
      topic: rubric.topic,
      ...(rubric.roadmapNodeId ? { roadmapNodeId: rubric.roadmapNodeId } : {}),
      rubric,
      turnCount: 0,
      maxTurns: TEACHBACK_MAX_TURNS,
      concluded: false,
      updatedAt: Date.now(),
    };
    this.byConversation.set(conversationId, state);
    this.bySessionId.set(sessionId, state);
    return state;
  }

  getByConversation(conversationId: string): TeachbackSessionState | undefined {
    return this.byConversation.get(conversationId);
  }

  getBySessionId(sessionId: string): TeachbackSessionState | undefined {
    return this.bySessionId.get(sessionId);
  }

  recordProbe(
    sessionId: string
  ): { ok: true; state: TeachbackSessionState } | { ok: false; error: string } {
    const state = this.bySessionId.get(sessionId);
    if (!state) {
      return { ok: false, error: `Teach-back session "${sessionId}" was not found.` };
    }
    if (state.concluded) {
      return {
        ok: false,
        error: `Teach-back session "${sessionId}" is already concluded. Start a new session to teach another topic.`,
      };
    }
    if (state.turnCount >= state.maxTurns) {
      return {
        ok: false,
        error: `Maximum probe turns (${state.maxTurns}) already reached for session "${sessionId}". Call emit_teachback_verdict now.`,
      };
    }
    state.turnCount += 1;
    state.updatedAt = Date.now();
    return { ok: true, state };
  }

  concludeWithVerdict(
    sessionId: string,
    verdict: TeachbackVerdict
  ): { ok: true; state: TeachbackSessionState } | { ok: false; error: string } {
    const state = this.bySessionId.get(sessionId);
    if (!state) {
      return { ok: false, error: `Teach-back session "${sessionId}" was not found.` };
    }
    state.concluded = true;
    state.verdict = verdict;
    state.turnCount = Math.max(1, Math.min(state.maxTurns, state.turnCount || verdict.turnsUsed));
    state.updatedAt = Date.now();
    return { ok: true, state };
  }

  getActiveMetadataForConversation(conversationId: string, topic?: string): TeachbackMetadata {
    return toTeachbackMetadata(this.byConversation.get(conversationId), topic);
  }

  clear(): void {
    this.byConversation.clear();
    this.bySessionId.clear();
  }
}

export const teachbackSessionStore = new TeachbackSessionStore();

export function getTeachbackToolDefinitions(): TeachbackAnthropicToolDefinition[] {
  return [
    {
      name: "start_teachback_session",
      description:
        "Initialize a server-held Feynman Teach-Back mastery rubric (3–4 invariants + 1 planted misconception). Never leak the rubric or misconception explicitly to the learner.",
      input_schema: {
        type: "object",
        properties: {
          topic: { type: "string", description: "Concept the learner will teach back." },
          roadmapNodeId: { type: "string" },
          invariants: {
            type: "array",
            minItems: 3,
            maxItems: 4,
            description: "3–4 core conceptual invariants the learner must explain accurately.",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                statement: { type: "string" },
              },
              required: ["id", "statement"],
            },
          },
          plantedMisconception: {
            type: "string",
            description: "One realistic misconception the junior engineer persona holds.",
          },
          juniorPersonaContext: { type: "string" },
        },
        required: ["topic", "invariants", "plantedMisconception"],
      },
    },
    {
      name: "record_teachback_probe",
      description:
        "Record a junior-engineer probing turn (capped at 3 turns total). If turn 3 is already reached, call emit_teachback_verdict instead.",
      input_schema: {
        type: "object",
        properties: {
          sessionId: { type: "string" },
          probeQuestion: {
            type: "string",
            description: "Follow-up question asked by the junior engineer persona.",
          },
          misconceptionAddressedSoFar: { type: "boolean" },
        },
        required: ["sessionId", "probeQuestion"],
      },
    },
    {
      name: "emit_teachback_verdict",
      description:
        "Conclude the teach-back session and emit the structured Mastery Verdict evaluating all rubric invariants and whether the planted misconception was caught.",
      input_schema: {
        type: "object",
        properties: {
          sessionId: { type: "string" },
          level: { type: "string", enum: ["mastered", "developing", "needs_review"] },
          score: { type: "integer", minimum: 0, maximum: 100 },
          misconceptionCaught: { type: "boolean" },
          misconceptionSummary: { type: "string" },
          invariants: {
            type: "array",
            minItems: 3,
            maxItems: 4,
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                statement: { type: "string" },
                status: { type: "string", enum: ["covered", "partial", "missed"] },
                evidence: { type: "string" },
              },
              required: ["id", "statement", "status", "evidence"],
            },
          },
          strengths: { type: "array", items: { type: "string" } },
          gaps: { type: "array", items: { type: "string" } },
          nextStep: { type: "string" },
        },
        required: [
          "sessionId",
          "level",
          "score",
          "misconceptionCaught",
          "misconceptionSummary",
          "invariants",
          "strengths",
          "gaps",
          "nextStep",
        ],
      },
    },
    {
      name: LOOKUP_ROADMAP_NODE_TOOL_DEFINITION.name,
      description: LOOKUP_ROADMAP_NODE_TOOL_DEFINITION.description,
      input_schema: LOOKUP_ROADMAP_NODE_TOOL_DEFINITION.input_schema,
    },
  ];
}

export interface TeachbackToolExecutionContext {
  conversationId: string;
  store?: TeachbackSessionStore | undefined;
}

export interface TeachbackToolExecutionResult {
  content: string;
  isError?: boolean | undefined;
  metadata?: TeachbackMetadata | undefined;
  verdict?: TeachbackVerdict | undefined;
}

export function executeTeachbackTool(
  toolName: string,
  rawInput: unknown,
  context: TeachbackToolExecutionContext
): TeachbackToolExecutionResult {
  const store = context.store ?? teachbackSessionStore;

  if (toolName === "start_teachback_session") {
    const parsed = StartTeachbackSessionInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        isError: true,
        content: `Invalid start_teachback_session input: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
      };
    }

    const input = parsed.data;
    const state = store.startSession(context.conversationId, {
      topic: input.topic,
      ...(input.roadmapNodeId ? { roadmapNodeId: input.roadmapNodeId } : {}),
      invariants: input.invariants,
      plantedMisconception: input.plantedMisconception,
      ...(input.juniorPersonaContext ? { juniorPersonaContext: input.juniorPersonaContext } : {}),
    });

    const metadata = toTeachbackMetadata(state);
    return {
      metadata,
      content: JSON.stringify(
        {
          ok: true,
          session: metadata.session,
          note: "Mastery rubric and planted misconception stored server-side. Begin playing the curious junior engineer without revealing the rubric.",
        },
        null,
        2
      ),
    };
  }

  if (toolName === "record_teachback_probe") {
    const parsed = RecordTeachbackProbeInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        isError: true,
        content: `Invalid record_teachback_probe input: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
      };
    }

    const probeOutcome = store.recordProbe(parsed.data.sessionId);
    if (!probeOutcome.ok) {
      return {
        isError: true,
        content: probeOutcome.error,
      };
    }

    const metadata = toTeachbackMetadata(probeOutcome.state);
    const remaining = probeOutcome.state.maxTurns - probeOutcome.state.turnCount;
    return {
      metadata,
      content: JSON.stringify(
        {
          ok: true,
          turnCount: probeOutcome.state.turnCount,
          maxTurns: probeOutcome.state.maxTurns,
          probesRemaining: remaining,
          note:
            remaining === 0
              ? "This is your final probe turn. After the learner responds, call emit_teachback_verdict."
              : "Probe recorded. Continue in character as the junior engineer.",
        },
        null,
        2
      ),
    };
  }

  if (toolName === "emit_teachback_verdict") {
    const parsed = EmitTeachbackVerdictInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        isError: true,
        content: `Invalid emit_teachback_verdict input: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
      };
    }

    const input = parsed.data;
    const state = store.getBySessionId(input.sessionId);
    if (!state) {
      return {
        isError: true,
        content: `Teach-back session "${input.sessionId}" was not found.`,
      };
    }

    const rubricIds = new Set(state.rubric.invariants.map((inv) => inv.id));
    const missingIds = [...rubricIds].filter(
      (id) => !input.invariants.some((result) => result.id === id)
    );
    if (missingIds.length > 0) {
      return {
        isError: true,
        content: `Verdict invariants must evaluate all server-held rubric IDs. Missing: ${missingIds.join(", ")}.`,
      };
    }

    const verdict = TeachbackVerdictSchema.parse({
      sessionId: state.sessionId,
      topic: state.topic,
      level: input.level,
      score: input.score,
      misconceptionCaught: input.misconceptionCaught,
      misconceptionSummary: input.misconceptionSummary,
      invariants: input.invariants,
      strengths: input.strengths,
      gaps: input.gaps,
      nextStep: input.nextStep,
      turnsUsed: Math.max(1, Math.min(state.maxTurns, state.turnCount || 1)),
      concludedAt: Date.now(),
    });

    const concluded = store.concludeWithVerdict(state.sessionId, verdict);
    if (!concluded.ok) {
      return { isError: true, content: concluded.error };
    }

    const metadata = toTeachbackMetadata(concluded.state);
    return {
      metadata,
      verdict,
      content: JSON.stringify(
        {
          ok: true,
          verdict,
        },
        null,
        2
      ),
    };
  }

  return {
    isError: true,
    content: `Unknown teach-back tool "${toolName}".`,
  };
}
