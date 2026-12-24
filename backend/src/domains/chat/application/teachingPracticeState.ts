import {
  DIAGNOSE_MAX_QUESTIONS,
  DIAGNOSE_MIN_QUESTIONS,
  type ActivePracticeProblem,
  type ChatMode,
  type ConcludeMissClass,
  type ConcludeOutcome,
  type ConcludeRung,
  type ConcludedPracticeProblem,
  type ExplainCardPayload,
  type LearnerPracticeProblemCard,
  type LearnerQuestionCard,
  type PracticeDemandMode,
  type QuizCardPayload,
  type ProbeAssessment,
  type PromptAgent,
  type TeachingPhase,
  type TeachingPlanTree,
  type TeachingPracticeMetadata,
  type TeachingPracticeSessionState,
  type DiagnosticCheck,
  type DiagnosticProgressMetadata,
  type DiagnosticRoadmapAnchor,
  type DiagnosticSessionState,
  type ReadinessVerdict,
} from "@charan-interiors/contracts";

export interface StateTransitionResult<T = TeachingPracticeSessionState> {
  ok: boolean;
  state: T;
  error?: string;
}

export interface PoseProblemParams {
  id: string;
  statement: string;
  mode: PracticeDemandMode;
  target?: string[] | undefined;
  modelSolution: string;
}

export interface ConcludeProblemParams {
  outcome: ConcludeOutcome;
  verdict: string;
  rung: ConcludeRung | null;
  missClass: ConcludeMissClass | null;
  retest: boolean;
}

function createInitialSessionState(
  conversationId: string,
  now: number
): TeachingPracticeSessionState {
  return {
    conversationId,
    mode: "default",
    teachingPhase: "prober",
    probeDone: false,
    visitedPlanNodeIds: [],
    activeProblem: null,
    concludePaused: false,
    lastConcludedProblem: null,
    hasOpenQuestion: false,
    updatedAt: now,
  };
}

/**
 * Resolve which prompt pipeline agent is active for a session state.
 * Returns null when the conversation is in default (non-teaching/non-practice) mode.
 */
export function getActivePromptAgent(state: TeachingPracticeSessionState): PromptAgent | null {
  if (state.mode === "practice") return "practice";
  if (state.mode === "diagnose") return "diagnoser";
  if (state.mode === "teaching") {
    return state.teachingPhase === "teacher" ? "teacher" : "prober";
  }
  return null;
}

/**
 * Strip everything the learner must not see before answering: the committed
 * correct answer and (for quiz/probe) the explanation.
 */
export function toLearnerQuestionCard(
  card: QuizCardPayload | ExplainCardPayload
): LearnerQuestionCard {
  if (card.kind === "quiz" || card.kind === "probe") {
    const { correctAnswer: _answer, explanation: _explanation, ...learner } = card;
    return learner;
  }
  const { correctAnswer: _answer, ...learner } = card;
  return learner;
}

/**
 * Strip `modelSolution` (and server timestamp) from an active practice problem
 * before sending it to the client.
 */
export function toLearnerPracticeProblemCard(
  problem: ActivePracticeProblem
): LearnerPracticeProblemCard {
  const { modelSolution: _solution, posedAt: _posedAt, ...learner } = problem;
  return learner;
}

/** Learner-safe projection of the /diagnose record: counts, anchor and verdict only. */
export function toDiagnosticProgressMetadata(
  diagnostic: DiagnosticSessionState
): DiagnosticProgressMetadata {
  return {
    ...(diagnostic.anchor ? { anchor: diagnostic.anchor } : {}),
    asked: diagnostic.posedCount,
    answered: diagnostic.checks.length,
    maxQuestions: DIAGNOSE_MAX_QUESTIONS,
    ...(diagnostic.verdict ? { verdict: diagnostic.verdict } : {}),
  };
}

/** Turns a readiness verdict into the teacher's probe assessment: skip what was verified, start at the gap. */
export function readinessVerdictToProbeAssessment(verdict: ReadinessVerdict): ProbeAssessment {
  return {
    strands: [
      ...verdict.verified.map((concept) => ({
        strand: concept,
        assessment: "Verified by the diagnostic: already mastered, skip it.",
      })),
      {
        strand: verdict.gap,
        assessment: "Exact gap found by the diagnostic: teaching starts here.",
      },
    ],
    summary: verdict.nextStep,
  };
}

/**
 * Project internal session state to the lightweight contract metadata exposed
 * in chat API responses, stream progress events, and persisted message metadata.
 */
export function toTeachingPracticeMetadata(
  state: TeachingPracticeSessionState
): TeachingPracticeMetadata {
  const metadata: TeachingPracticeMetadata = {
    mode: state.mode,
  };
  if (state.mode === "diagnose" && state.hasOpenQuestion && state.openQuestion) {
    metadata.openQuestion = toLearnerQuestionCard(state.openQuestion);
  }
  if (state.diagnostic && (state.mode === "diagnose" || state.mode === "teaching")) {
    metadata.diagnostic = toDiagnosticProgressMetadata(state.diagnostic);
  }
  if (state.mode === "teaching") {
    metadata.phase = state.teachingPhase;
    if (state.currentPlanNodeId) {
      metadata.currentPlanNodeId = state.currentPlanNodeId;
    }
    if (state.hasOpenQuestion && state.openQuestion) {
      metadata.openQuestion = toLearnerQuestionCard(state.openQuestion);
    }
    if (state.planTree) {
      metadata.plan = state.planTree;
      metadata.visitedPlanNodeIds = [...state.visitedPlanNodeIds];
    }
  }
  if (state.mode === "practice") {
    metadata.concludePaused = state.concludePaused;
    if (state.activeProblem) {
      metadata.activeProblemId = state.activeProblem.id;
      metadata.activeProblem = toLearnerPracticeProblemCard(state.activeProblem);
    }
    if (state.lastConcludedProblem) {
      metadata.lastConcludedProblem = state.lastConcludedProblem;
    }
  }
  if (state.topic) {
    metadata.topic = state.topic;
  }
  return metadata;
}

/**
 * Per-conversation state machine for `/teaching` (prober -> teacher) and
 * `/practice` (single-phase problem -> conclude -> learner pause) modes.
 *
 * Mirrors learnharness invariants:
 * - Teaching always starts in `prober` and transitions to `teacher` ONLY on a
 *   successful `probe_done` tool call + matching result (`toolResultOk === true`).
 * - `probe_done` is rejected while a question is open or if already concluded.
 * - Practice enforces one active problem at a time and pauses after `conclude`
 *   until the learner explicitly moves on.
 * - Switching between `/teaching` and `/practice` resets transient mode state
 *   cleanly with zero cross-mode leakage.
 */
export class TeachingPracticeSessionStore {
  private readonly sessions = new Map<string, TeachingPracticeSessionState>();
  private readonly nowFn: () => number;

  constructor(nowFn: () => number = () => Date.now()) {
    this.nowFn = nowFn;
  }

  get(conversationId: string): TeachingPracticeSessionState | undefined {
    return this.sessions.get(conversationId);
  }

  getOrCreate(conversationId: string): TeachingPracticeSessionState {
    const existing = this.sessions.get(conversationId);
    if (existing) return existing;
    const created = createInitialSessionState(conversationId, this.nowFn());
    this.sessions.set(conversationId, created);
    return created;
  }

  /** Replaces the cached state with a stored copy (loaded from the database). */
  restore(state: TeachingPracticeSessionState): TeachingPracticeSessionState {
    this.sessions.set(state.conversationId, state);
    return state;
  }

  delete(conversationId: string): boolean {
    return this.sessions.delete(conversationId);
  }

  clear(): void {
    this.sessions.clear();
  }

  enterTeachingMode(conversationId: string, topic?: string): TeachingPracticeSessionState {
    const now = this.nowFn();
    const trimmedTopic = topic?.trim() || undefined;
    const next: TeachingPracticeSessionState = {
      conversationId,
      mode: "teaching",
      teachingPhase: "prober",
      ...(trimmedTopic ? { topic: trimmedTopic } : {}),
      probeDone: false,
      visitedPlanNodeIds: [],
      activeProblem: null,
      concludePaused: false,
      lastConcludedProblem: null,
      hasOpenQuestion: false,
      updatedAt: now,
    };
    this.sessions.set(conversationId, next);
    return next;
  }

  enterPracticeMode(conversationId: string, topic?: string): TeachingPracticeSessionState {
    const now = this.nowFn();
    const trimmedTopic = topic?.trim() || undefined;
    const next: TeachingPracticeSessionState = {
      conversationId,
      mode: "practice",
      teachingPhase: "prober",
      ...(trimmedTopic ? { topic: trimmedTopic } : {}),
      probeDone: false,
      visitedPlanNodeIds: [],
      activeProblem: null,
      concludePaused: false,
      lastConcludedProblem: null,
      hasOpenQuestion: false,
      updatedAt: now,
    };
    this.sessions.set(conversationId, next);
    return next;
  }

  enterDiagnoseMode(conversationId: string, topic?: string): TeachingPracticeSessionState {
    const now = this.nowFn();
    const trimmedTopic = topic?.trim() || undefined;
    const next: TeachingPracticeSessionState = {
      conversationId,
      mode: "diagnose",
      teachingPhase: "prober",
      ...(trimmedTopic ? { topic: trimmedTopic } : {}),
      probeDone: false,
      visitedPlanNodeIds: [],
      activeProblem: null,
      concludePaused: false,
      lastConcludedProblem: null,
      hasOpenQuestion: false,
      diagnostic: { roadmapLookedUp: false, posedCount: 0, checks: [] },
      updatedAt: now,
    };
    this.sessions.set(conversationId, next);
    return next;
  }

  resetToDefaultMode(conversationId: string): TeachingPracticeSessionState {
    const next = createInitialSessionState(conversationId, this.nowFn());
    this.sessions.set(conversationId, next);
    return next;
  }

  setMode(conversationId: string, mode: ChatMode, topic?: string): TeachingPracticeSessionState {
    if (mode === "teaching") return this.enterTeachingMode(conversationId, topic);
    if (mode === "practice") return this.enterPracticeMode(conversationId, topic);
    if (mode === "diagnose") return this.enterDiagnoseMode(conversationId, topic);
    return this.resetToDefaultMode(conversationId);
  }

  markQuestionOpened(
    conversationId: string,
    question?: QuizCardPayload | ExplainCardPayload
  ): TeachingPracticeSessionState {
    const current = this.getOrCreate(conversationId);
    const { openQuestion: _previous, ...rest } = current;
    const next: TeachingPracticeSessionState = {
      ...rest,
      hasOpenQuestion: true,
      ...(question ? { openQuestion: question } : {}),
      updatedAt: this.nowFn(),
    };
    this.sessions.set(conversationId, next);
    return next;
  }

  markQuestionAnswered(conversationId: string): TeachingPracticeSessionState {
    const current = this.getOrCreate(conversationId);
    if (!current.hasOpenQuestion) return current;
    const { openQuestion: _answered, ...rest } = current;
    const next: TeachingPracticeSessionState = {
      ...rest,
      hasOpenQuestion: false,
      updatedAt: this.nowFn(),
    };
    this.sessions.set(conversationId, next);
    return next;
  }

  /**
   * Attempt the `prober -> teacher` phase transition via `probe_done`.
   * Transition happens ONLY when:
   * 1. Session is in `teaching` mode and `prober` phase (`!probeDone`).
   * 2. No question is currently open (`!hasOpenQuestion`).
   * 3. `toolResultOk` is `true` (matching learnharness call + result gate).
   */
  recordProbeDone(
    conversationId: string,
    assessment: ProbeAssessment,
    toolResultOk: boolean
  ): StateTransitionResult {
    const current = this.getOrCreate(conversationId);
    if (current.mode !== "teaching") {
      return {
        ok: false,
        state: current,
        error: "probe_done is only valid during a /teaching session.",
      };
    }
    if (current.probeDone || current.teachingPhase === "teacher") {
      return {
        ok: false,
        state: current,
        error: "The probe has already concluded.",
      };
    }
    if (current.hasOpenQuestion) {
      return {
        ok: false,
        state: current,
        error:
          "A question is still open. Wait for the learner's response before calling probe_done.",
      };
    }
    if (!toolResultOk) {
      return {
        ok: false,
        state: current,
        error: "probe_done did not succeed; staying in prober phase.",
      };
    }

    const next: TeachingPracticeSessionState = {
      ...current,
      teachingPhase: "teacher",
      probeDone: true,
      probeAssessment: assessment,
      hasOpenQuestion: false,
      updatedAt: this.nowFn(),
    };
    this.sessions.set(conversationId, next);
    return { ok: true, state: next };
  }

  /**
   * Replace the teacher's active plan tree wholesale (matching `plan_init`).
   */
  setPlanTree(conversationId: string, planTree: TeachingPlanTree): StateTransitionResult {
    const current = this.getOrCreate(conversationId);
    if (current.mode !== "teaching" || current.teachingPhase !== "teacher") {
      return {
        ok: false,
        state: current,
        error: "plan_init is only valid in the teacher phase of /teaching.",
      };
    }

    const validIds = new Set(planTree.nodes.map((node) => node.id));
    const retainedVisited = current.visitedPlanNodeIds.filter((id) => validIds.has(id));
    const retainedCurrent =
      current.currentPlanNodeId && validIds.has(current.currentPlanNodeId)
        ? current.currentPlanNodeId
        : undefined;

    const next: TeachingPracticeSessionState = {
      ...current,
      planTree,
      visitedPlanNodeIds: retainedVisited,
      updatedAt: this.nowFn(),
    };
    if (retainedCurrent) {
      next.currentPlanNodeId = retainedCurrent;
    } else {
      delete next.currentPlanNodeId;
    }

    this.sessions.set(conversationId, next);
    return { ok: true, state: next };
  }

  markPlanNodeVisited(conversationId: string, nodeId: string): StateTransitionResult {
    const current = this.getOrCreate(conversationId);
    if (current.mode !== "teaching" || current.teachingPhase !== "teacher") {
      return {
        ok: false,
        state: current,
        error: "Plan nodes can only be visited in the teacher phase.",
      };
    }
    if (!current.planTree) {
      return {
        ok: false,
        state: current,
        error: "No active teaching plan. Call plan_init before quizzing on a nodeId.",
      };
    }
    const validIds = current.planTree.nodes.map((node) => node.id);
    if (!validIds.includes(nodeId)) {
      return {
        ok: false,
        state: current,
        error: `Unknown nodeId "${nodeId}". Valid plan nodeIds: ${validIds.join(", ")}.`,
      };
    }

    const visitedPlanNodeIds = current.visitedPlanNodeIds.includes(nodeId)
      ? current.visitedPlanNodeIds
      : [...current.visitedPlanNodeIds, nodeId];

    const next: TeachingPracticeSessionState = {
      ...current,
      currentPlanNodeId: nodeId,
      visitedPlanNodeIds,
      updatedAt: this.nowFn(),
    };
    this.sessions.set(conversationId, next);
    return { ok: true, state: next };
  }

  /**
   * Pose a practice problem with its `modelSolution` committed up front.
   * Refuses if a problem is already active or if paused after `conclude`.
   */
  posePracticeProblem(
    conversationId: string,
    params: PoseProblemParams
  ): StateTransitionResult<TeachingPracticeSessionState> {
    const current = this.getOrCreate(conversationId);
    if (current.mode !== "practice") {
      return {
        ok: false,
        state: current,
        error: "problem is only valid during a /practice session.",
      };
    }
    if (current.activeProblem !== null) {
      return {
        ok: false,
        state: current,
        error:
          "A problem is already active. Work through the active problem and call conclude before posing another.",
      };
    }
    if (current.concludePaused) {
      return {
        ok: false,
        state: current,
        error:
          "The previous problem just concluded. Wait for the learner to explicitly advance before posing the next problem.",
      };
    }

    const now = this.nowFn();
    const activeProblem: ActivePracticeProblem = {
      id: params.id,
      statement: params.statement,
      mode: params.mode,
      ...(params.target && params.target.length > 0 ? { target: params.target } : {}),
      modelSolution: params.modelSolution,
      posedAt: now,
    };

    const next: TeachingPracticeSessionState = {
      ...current,
      activeProblem,
      concludePaused: false,
      lastConcludedProblem: null,
      updatedAt: now,
    };
    this.sessions.set(conversationId, next);
    return { ok: true, state: next };
  }

  /**
   * Conclude the active practice problem, revealing the committed `modelSolution`
   * verbatim and entering `concludePaused = true` until explicit learner advance.
   */
  concludePracticeProblem(
    conversationId: string,
    params: ConcludeProblemParams
  ): StateTransitionResult<TeachingPracticeSessionState> & {
    concluded?: ConcludedPracticeProblem;
  } {
    const current = this.getOrCreate(conversationId);
    if (current.mode !== "practice") {
      return {
        ok: false,
        state: current,
        error: "conclude is only valid during a /practice session.",
      };
    }
    if (current.activeProblem === null) {
      return {
        ok: false,
        state: current,
        error: "No practice problem is currently active to conclude.",
      };
    }

    const now = this.nowFn();
    const concluded: ConcludedPracticeProblem = {
      problemId: current.activeProblem.id,
      statement: current.activeProblem.statement,
      modelSolution: current.activeProblem.modelSolution,
      outcome: params.outcome,
      verdict: params.verdict,
      rung: params.rung,
      missClass: params.missClass,
      retest: params.retest,
      concludedAt: now,
    };

    const next: TeachingPracticeSessionState = {
      ...current,
      activeProblem: null,
      concludePaused: true,
      lastConcludedProblem: concluded,
      updatedAt: now,
    };
    this.sessions.set(conversationId, next);
    return { ok: true, state: next, concluded };
  }

  /**
   * Release the post-conclude pause once the learner explicitly asks to move on
   * (e.g. clicking "Next Problem" / "Continue" or sending an explicit advance message).
   */
  clearConcludePause(conversationId: string): TeachingPracticeSessionState {
    const current = this.getOrCreate(conversationId);
    if (!current.concludePaused) return current;
    const next: TeachingPracticeSessionState = {
      ...current,
      concludePaused: false,
      updatedAt: this.nowFn(),
    };
    this.sessions.set(conversationId, next);
    return next;
  }

  /**
   * Record that `lookup_roadmap_node` ran in a /diagnose session. The first matched node
   * becomes the anchor; later lookups (prerequisites) never move it.
   */
  /**
   * `confirmed` marks an anchor that is the exact node the learner chose (not a title search's top
   * hit). Only the first anchor sticks, and with it whether it was confirmed.
   */
  recordRoadmapLookup(
    conversationId: string,
    anchor: DiagnosticRoadmapAnchor | undefined,
    options: { confirmed?: boolean } = {}
  ): StateTransitionResult {
    const current = this.getOrCreate(conversationId);
    if (current.mode !== "diagnose" || !current.diagnostic) {
      return { ok: false, state: current, error: "Not in a /diagnose session." };
    }
    const diagnostic: DiagnosticSessionState = {
      ...current.diagnostic,
      roadmapLookedUp: true,
      ...(!current.diagnostic.anchor && anchor
        ? { anchor, ...(options.confirmed ? { anchorConfirmed: true } : {}) }
        : {}),
    };
    const next: TeachingPracticeSessionState = {
      ...current,
      diagnostic,
      updatedAt: this.nowFn(),
    };
    this.sessions.set(conversationId, next);
    return { ok: true, state: next };
  }

  /**
   * Reserve one /diagnose question before it is posed: refused until the roadmap was
   * looked up, after a verdict, and once the question budget is spent.
   */
  reserveDiagnosticQuestion(conversationId: string): StateTransitionResult {
    const current = this.getOrCreate(conversationId);
    const diagnostic = current.diagnostic;
    if (current.mode !== "diagnose" || !diagnostic) {
      return { ok: false, state: current, error: "Not in a /diagnose session." };
    }
    if (diagnostic.verdict) {
      return {
        ok: false,
        state: current,
        error: "The readiness verdict was already given; the diagnostic is over.",
      };
    }
    if (current.hasOpenQuestion) {
      return {
        ok: false,
        state: current,
        error: "A diagnostic question is already open. Wait for the learner's answer.",
      };
    }
    if (!diagnostic.roadmapLookedUp) {
      return {
        ok: false,
        state: current,
        error:
          "Call lookup_roadmap_node for the target topic first, then calibrate the question to that node's prerequisites.",
      };
    }
    if (diagnostic.posedCount >= DIAGNOSE_MAX_QUESTIONS) {
      return {
        ok: false,
        state: current,
        error: `The diagnostic already asked ${DIAGNOSE_MAX_QUESTIONS} questions. Call diagnose_verdict now.`,
      };
    }
    const next: TeachingPracticeSessionState = {
      ...current,
      diagnostic: { ...diagnostic, posedCount: diagnostic.posedCount + 1 },
      updatedAt: this.nowFn(),
    };
    this.sessions.set(conversationId, next);
    return { ok: true, state: next };
  }

  /** Record the learner's answer to a /diagnose question (graded, or typed and left to the model). */
  recordDiagnosticCheck(conversationId: string, check: DiagnosticCheck): StateTransitionResult {
    const current = this.getOrCreate(conversationId);
    const diagnostic = current.diagnostic;
    if (current.mode !== "diagnose" || !diagnostic) {
      return { ok: false, state: current, error: "Not in a /diagnose session." };
    }
    if (diagnostic.checks.some((existing) => existing.questionId === check.questionId)) {
      return { ok: true, state: current };
    }
    if (diagnostic.checks.length >= DIAGNOSE_MAX_QUESTIONS) {
      return { ok: false, state: current, error: "Every diagnostic question is already answered." };
    }
    const next: TeachingPracticeSessionState = {
      ...current,
      diagnostic: { ...diagnostic, checks: [...diagnostic.checks, check] },
      updatedAt: this.nowFn(),
    };
    this.sessions.set(conversationId, next);
    return { ok: true, state: next };
  }

  /**
   * End the /diagnose probe with a readiness verdict and hand off to the /teaching
   * teacher phase, which starts from the gap. Refused with an open question, before
   * the minimum number of answered checks, or after a verdict.
   */
  recordReadinessVerdict(conversationId: string, verdict: ReadinessVerdict): StateTransitionResult {
    const current = this.getOrCreate(conversationId);
    const diagnostic = current.diagnostic;
    if (current.mode !== "diagnose" || !diagnostic) {
      return {
        ok: false,
        state: current,
        error: "diagnose_verdict is only valid during a /diagnose session.",
      };
    }
    if (diagnostic.verdict) {
      return { ok: false, state: current, error: "The readiness verdict was already given." };
    }
    if (current.hasOpenQuestion) {
      return {
        ok: false,
        state: current,
        error: "A question is still open. Wait for the learner's answer before the verdict.",
      };
    }
    if (diagnostic.checks.length < DIAGNOSE_MIN_QUESTIONS) {
      return {
        ok: false,
        state: current,
        error: `Only ${diagnostic.checks.length} of at least ${DIAGNOSE_MIN_QUESTIONS} diagnostic questions are answered. Ask another question first.`,
      };
    }
    const next: TeachingPracticeSessionState = {
      ...current,
      mode: "teaching",
      teachingPhase: "teacher",
      probeDone: true,
      probeAssessment: readinessVerdictToProbeAssessment(verdict),
      hasOpenQuestion: false,
      diagnostic: { ...diagnostic, verdict },
      updatedAt: this.nowFn(),
    };
    delete next.openQuestion;
    this.sessions.set(conversationId, next);
    return { ok: true, state: next };
  }

  getTeachingPhase(conversationId: string): TeachingPhase | undefined {
    const state = this.sessions.get(conversationId);
    if (!state || state.mode !== "teaching") return undefined;
    return state.teachingPhase;
  }
}

export const teachingPracticeSessionStore = new TeachingPracticeSessionStore();
