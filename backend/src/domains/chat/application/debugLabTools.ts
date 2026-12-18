import crypto from "node:crypto";
import {
  DebugLabGradeResultSchema,
  GradeDebugLabPatchInputSchema,
  PoseDebugLabChallengeInputSchema,
  RevealDebugLabFixInputSchema,
  SanitizedDebugLabChallengeSchema,
  type CodingTestCase,
  type CodingTestCaseResult,
  type CodingTestResult,
  type DebugLabChallenge,
  type DebugLabGradeResult,
  type DebugLabMetadata,
  type SanitizedDebugLabChallenge,
} from "@charan-interiors/contracts";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";
import {
  LOOKUP_ROADMAP_NODE_TOOL_DEFINITION,
  LOOKUP_ROADMAP_NODE_TOOL_NAME,
} from "./knowledgeGroundingTools.js";
import { isCodingProcessRunnerEnabled } from "./codingChallengesTools.js";
import { runCodingTestCases, runCodingTests } from "./codingRunner.js";

export interface DebugLabAnthropicToolDefinition {
  name: string;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: readonly string[];
    additionalProperties?: boolean;
  };
}

export const DEBUG_LAB_TOOL_NAMES = [
  "pose_debug_challenge",
  "grade_debug_patch",
  "reveal_debug_fix",
] as const;

export type DebugLabToolName = (typeof DEBUG_LAB_TOOL_NAMES)[number];

export function isDebugLabToolName(name: string): name is DebugLabToolName {
  return (DEBUG_LAB_TOOL_NAMES as readonly string[]).includes(name);
}

export function getDebugLabSystemPrompt(topic?: string): string {
  const runnerNote = isCodingProcessRunnerEnabled()
    ? "For JS/TS use `testCases` with `assertionCode` (executed in an isolated worker VM). For other languages, provide a `tests` process recipe."
    : "Use JavaScript or TypeScript with structured `testCases` (`assertionCode` using `assert`/`assertEqual`/`assertDeepEqual`), executed in an isolated worker VM.";

  const base = [
    "You are Sara in `/debug` (Bug-Hunt & Debugging Lab) mode.",
    "Your job is to pose a realistic, self-contained buggy code snippet with a clear symptom and hidden regression tests, then coach the learner as they diagnose and patch it.",
    `1. Optionally call \`${LOOKUP_ROADMAP_NODE_TOOL_NAME}\` first to ground the bug in a real roadmap concept.`,
    "2. Call `pose_debug_challenge` with a realistic `buggyCode`, clear `symptom`, visible repro test cases, at least 1 hidden regression test (`hidden: true`), progressive `hints`, a server-held `referenceFix`, and a server-held `rootCause`.",
    `3. ${runnerNote}`,
    "4. NEVER reveal `referenceFix`, `rootCause`, or hidden regression test assertions/inputs in your chat text before the learner passes all tests or explicitly clicks Reveal.",
    "5. When the learner submits a patch, call `grade_debug_patch` (or review their submitted grade) and give Socratic debugging feedback focused on root cause rather than handing over the fix.",
    "6. If the learner explicitly asks to reveal the solution, call `reveal_debug_fix`.",
  ].join("\n");

  return topic ? `${base}\n\nRequested topic / bug focus: ${topic}` : base;
}

export interface DebugLabRecord {
  challenge: DebugLabChallenge;
  ownerId?: string | undefined;
  conversationId?: string | undefined;
  attempts: number;
  passed: boolean;
  passedCount: number;
  totalCount: number;
  solutionRevealed: boolean;
  lastGrade?: DebugLabGradeResult | undefined;
}

interface DebugLabSnapshot {
  version: 1;
  kind: "debug_lab";
  ownerId: string;
  conversationId: string;
  records: DebugLabRecord[];
  latestChallengeId?: string | undefined;
  updatedAt: number;
}

/**
 * Projects a server-side debug-lab record into a strictly learner-safe view.
 * Strips all hidden regression tests and withholds `referenceFix`/`rootCause`
 * until `solutionRevealed` is true.
 */
export function sanitizeDebugLabChallenge(record: DebugLabRecord): SanitizedDebugLabChallenge {
  const visibleCases: CodingTestCase[] = [];
  let hiddenTestCount = 0;

  for (const tc of record.challenge.testCases) {
    if (tc.hidden) {
      hiddenTestCount += 1;
    } else {
      visibleCases.push({
        id: tc.id,
        name: tc.name,
        ...(tc.input !== undefined ? { input: tc.input } : {}),
        ...(tc.expectedOutput !== undefined ? { expectedOutput: tc.expectedOutput } : {}),
        ...(tc.assertionCode !== undefined ? { assertionCode: tc.assertionCode } : {}),
      });
    }
  }

  return SanitizedDebugLabChallengeSchema.parse({
    id: record.challenge.id,
    title: record.challenge.title,
    symptom: record.challenge.symptom,
    language: record.challenge.language,
    buggyCode: record.challenge.buggyCode,
    testCases: visibleCases,
    hiddenTestCount,
    hints: [...record.challenge.hints],
    ...(record.challenge.topic ? { topic: record.challenge.topic } : {}),
    ...(record.challenge.roadmapNodeId ? { roadmapNodeId: record.challenge.roadmapNodeId } : {}),
    solutionRevealed: record.solutionRevealed,
    ...(record.solutionRevealed
      ? {
          referenceFix: record.challenge.referenceFix,
          ...(record.challenge.rootCause ? { rootCause: record.challenge.rootCause } : {}),
        }
      : {}),
    createdAt: record.challenge.createdAt,
  });
}

/**
 * Strips expected/actual/error details from hidden regression test cases so
 * hidden assertions never leak to the learner before pass or reveal.
 */
export function sanitizeDebugCaseResults(
  caseResults: readonly CodingTestCaseResult[],
  solutionRevealed: boolean
): CodingTestCaseResult[] {
  return caseResults.map((result, index) => {
    if (!result.hidden) {
      return result;
    }
    if (solutionRevealed) {
      return result;
    }
    return {
      id: result.id,
      name: `Hidden regression test #${index + 1}`,
      passed: result.passed,
      hidden: true,
      ...(result.durationMs !== undefined ? { durationMs: result.durationMs } : {}),
    };
  });
}

export class DebugLabStore {
  private readonly records = new Map<string, DebugLabRecord>();
  private readonly latestByConversation = new Map<string, string>();

  saveChallenge(
    challenge: DebugLabChallenge,
    options?: { conversationId?: string | undefined; ownerId?: string | undefined }
  ): DebugLabRecord {
    const record: DebugLabRecord = {
      challenge,
      ...(options?.ownerId ? { ownerId: options.ownerId } : {}),
      ...(options?.conversationId ? { conversationId: options.conversationId } : {}),
      attempts: 0,
      passed: false,
      passedCount: 0,
      totalCount: challenge.testCases.length,
      solutionRevealed: false,
    };
    this.records.set(challenge.id, record);
    if (options?.conversationId) {
      this.latestByConversation.set(options.conversationId, challenge.id);
    }
    return record;
  }

  getRecord(challengeId: string): DebugLabRecord | undefined {
    return this.records.get(challengeId);
  }

  getSanitizedChallenge(challengeId: string): SanitizedDebugLabChallenge | undefined {
    const record = this.records.get(challengeId);
    return record ? sanitizeDebugLabChallenge(record) : undefined;
  }

  recordGrade(challengeId: string, grade: DebugLabGradeResult): DebugLabRecord | undefined {
    const record = this.records.get(challengeId);
    if (!record) return undefined;
    record.attempts = grade.attemptNumber;
    record.passed = record.passed || grade.passed;
    record.passedCount = grade.passedCount;
    record.totalCount = grade.totalCount;
    if (grade.solutionRevealed || grade.passed) {
      record.solutionRevealed = true;
    }
    record.lastGrade = grade;
    return record;
  }

  revealSolution(challengeId: string): SanitizedDebugLabChallenge | undefined {
    const record = this.records.get(challengeId);
    if (!record) return undefined;
    record.solutionRevealed = true;
    return sanitizeDebugLabChallenge(record);
  }

  getActiveMetadataForConversation(conversationId: string, topic?: string): DebugLabMetadata {
    const latestId = this.latestByConversation.get(conversationId);
    const record = latestId ? this.records.get(latestId) : undefined;
    if (!record) {
      return {
        mode: "debug",
        ...(topic ? { topic } : {}),
      };
    }
    return {
      mode: "debug",
      activeChallengeId: record.challenge.id,
      ...((topic ?? record.challenge.topic) ? { topic: topic ?? record.challenge.topic } : {}),
      language: record.challenge.language,
      passedCount: record.passedCount,
      totalCount: record.totalCount,
      solutionRevealed: record.solutionRevealed,
      challenge: sanitizeDebugLabChallenge(record),
      ...(record.lastGrade ? { lastGrade: record.lastGrade } : {}),
    };
  }

  exportConversationSnapshot(ownerId: string, conversationId: string): DebugLabSnapshot | null {
    const records: DebugLabRecord[] = [];
    for (const record of this.records.values()) {
      if (
        record.conversationId === conversationId &&
        (!record.ownerId || record.ownerId === ownerId)
      ) {
        records.push(record);
      }
    }
    if (records.length === 0) return null;
    return {
      version: 1,
      kind: "debug_lab",
      ownerId,
      conversationId,
      records,
      latestChallengeId: this.latestByConversation.get(conversationId),
      updatedAt: Date.now(),
    };
  }

  restoreConversationSnapshot(snapshot: DebugLabSnapshot): void {
    for (const record of snapshot.records) {
      this.records.set(record.challenge.id, record);
    }
    if (snapshot.latestChallengeId) {
      this.latestByConversation.set(snapshot.conversationId, snapshot.latestChallengeId);
    }
  }

  clear(): void {
    this.records.clear();
    this.latestByConversation.clear();
  }
}

export const debugLabStore = new DebugLabStore();

const DEBUG_SESSION_PREFIX = "debug:";

interface DebugStateRow {
  state_json: string;
}

function isDebugLabSnapshot(value: unknown): value is DebugLabSnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    rec["version"] === 1 &&
    rec["kind"] === "debug_lab" &&
    typeof rec["ownerId"] === "string" &&
    typeof rec["conversationId"] === "string" &&
    Array.isArray(rec["records"])
  );
}

/**
 * Reuses `coding_challenge_sessions` with a `debug:` conversation key prefix
 * so /debug challenges persist across restarts without a new DB migration.
 */
export async function loadDebugLabState(
  userId: string | undefined,
  conversationId: string | undefined,
  db?: DatabaseClient
): Promise<void> {
  if (!userId || !conversationId) return;
  try {
    const client = db ?? asDatabaseClient();
    const row = await client.get<DebugStateRow>(
      `SELECT state_json FROM coding_challenge_sessions WHERE user_id = ? AND conversation_id = ?`,
      [userId, `${DEBUG_SESSION_PREFIX}${conversationId}`]
    );
    if (!row) return;
    const parsed: unknown = JSON.parse(row.state_json);
    if (
      isDebugLabSnapshot(parsed) &&
      parsed.ownerId === userId &&
      parsed.conversationId === conversationId
    ) {
      debugLabStore.restoreConversationSnapshot(parsed);
    }
  } catch (error) {
    console.warn("[debug-lab] could not load session state", error);
  }
}

export async function saveDebugLabState(
  userId: string | undefined,
  conversationId: string | undefined,
  db?: DatabaseClient
): Promise<void> {
  if (!userId || !conversationId) return;
  const snapshot = debugLabStore.exportConversationSnapshot(userId, conversationId);
  if (!snapshot) return;
  try {
    const client = db ?? asDatabaseClient();
    await client.run(
      `INSERT INTO coding_challenge_sessions(user_id, conversation_id, state_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, conversation_id) DO UPDATE SET
         state_json = excluded.state_json,
         updated_at = excluded.updated_at`,
      [
        userId,
        `${DEBUG_SESSION_PREFIX}${conversationId}`,
        JSON.stringify(snapshot),
        snapshot.updatedAt,
      ]
    );
  } catch (error) {
    console.warn("[debug-lab] could not save session state", error);
  }
}

export function getDebugLabToolDefinitions(): DebugLabAnthropicToolDefinition[] {
  return [
    {
      name: "pose_debug_challenge",
      description:
        "Pose a realistic broken code snippet with a failing symptom, visible repro tests, hidden regression tests (kept server-side), hints, and a server-held referenceFix + rootCause.",
      input_schema: {
        type: "object",
        properties: {
          title: { type: "string", description: "Concise bug-hunt title." },
          symptom: {
            type: "string",
            description: "Clear bug report / failing symptom observed in production or tests.",
          },
          language: {
            type: "string",
            description: "Language of the buggy snippet (e.g., JavaScript, TypeScript, Python).",
          },
          buggyCode: {
            type: "string",
            description: "Realistic broken code snippet that fails at least one test case.",
          },
          testCases: {
            type: "array",
            description:
              "Visible repro tests and hidden regression tests (`hidden: true`). Hidden tests stay server-side.",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                name: { type: "string" },
                input: { type: "string" },
                expectedOutput: { type: "string" },
                assertionCode: { type: "string" },
                hidden: { type: "boolean" },
              },
              required: ["id", "name"],
            },
          },
          hints: {
            type: "array",
            items: { type: "string" },
            description: "Progressive debugging hints (do not give away the full fix).",
          },
          referenceFix: {
            type: "string",
            description: "Working fixed code (kept server-side until pass or explicit Reveal).",
          },
          rootCause: {
            type: "string",
            description:
              "Concise root-cause explanation (kept server-side until pass or explicit Reveal).",
          },
          topic: { type: "string" },
          roadmapNodeId: { type: "string" },
        },
        required: ["title", "symptom", "language", "buggyCode", "testCases", "referenceFix"],
      },
    },
    {
      name: "grade_debug_patch",
      description:
        "Run the learner's patched code against both visible and hidden regression tests. Withholds referenceFix and rootCause unless all tests pass or revealSolution is true.",
      input_schema: {
        type: "object",
        properties: {
          challengeId: { type: "string" },
          code: { type: "string", description: "Learner's patched source code." },
          hypothesis: {
            type: "string",
            description: "Optional learner hypothesis about the bug's root cause.",
          },
          revealSolution: { type: "boolean" },
          timeoutMs: { type: "integer" },
        },
        required: ["challengeId", "code"],
      },
    },
    {
      name: "reveal_debug_fix",
      description:
        "Explicitly reveal the server-held referenceFix and rootCause for an active debug challenge when the learner asks to give up or see the fix.",
      input_schema: {
        type: "object",
        properties: {
          challengeId: { type: "string" },
        },
        required: ["challengeId"],
      },
    },
    {
      name: LOOKUP_ROADMAP_NODE_TOOL_DEFINITION.name,
      description: LOOKUP_ROADMAP_NODE_TOOL_DEFINITION.description,
      input_schema: LOOKUP_ROADMAP_NODE_TOOL_DEFINITION.input_schema,
    },
  ];
}

export interface DebugLabToolExecutionContext {
  conversationId?: string | undefined;
  ownerId?: string | undefined;
  store?: DebugLabStore | undefined;
}

export interface DebugLabToolExecutionResult {
  content: string;
  isError?: boolean | undefined;
  challenge?: SanitizedDebugLabChallenge | undefined;
  grade?: DebugLabGradeResult | undefined;
}

function summarizeVisibleVsHidden(caseResults: readonly CodingTestCaseResult[]) {
  let visiblePassedCount = 0;
  let visibleTotalCount = 0;
  let hiddenPassedCount = 0;
  let hiddenTotalCount = 0;

  for (const c of caseResults) {
    if (c.hidden) {
      hiddenTotalCount += 1;
      if (c.passed) hiddenPassedCount += 1;
    } else {
      visibleTotalCount += 1;
      if (c.passed) visiblePassedCount += 1;
    }
  }

  return {
    visiblePassedCount,
    visibleTotalCount,
    hiddenPassedCount,
    hiddenTotalCount,
    passedCount: visiblePassedCount + hiddenPassedCount,
    totalCount: visibleTotalCount + hiddenTotalCount,
  };
}

export async function executeDebugLabTool(
  toolName: string,
  rawInput: unknown,
  context: DebugLabToolExecutionContext = {}
): Promise<DebugLabToolExecutionResult> {
  const store = context.store ?? debugLabStore;

  if (toolName === "pose_debug_challenge") {
    const parsed = PoseDebugLabChallengeInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        isError: true,
        content: `Invalid pose_debug_challenge input: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
      };
    }

    const input = parsed.data;
    const challenge: DebugLabChallenge = {
      id: input.id ?? `dbg-${crypto.randomUUID().slice(0, 8)}`,
      title: input.title,
      symptom: input.symptom,
      language: input.language,
      buggyCode: input.buggyCode,
      testCases: input.testCases,
      ...(input.tests ? { tests: input.tests } : {}),
      hints: input.hints,
      referenceFix: input.referenceFix,
      ...(input.rootCause ? { rootCause: input.rootCause } : {}),
      ...(input.topic ? { topic: input.topic } : {}),
      ...(input.roadmapNodeId ? { roadmapNodeId: input.roadmapNodeId } : {}),
      createdAt: Date.now(),
    };

    const record = store.saveChallenge(challenge, {
      conversationId: context.conversationId,
      ownerId: context.ownerId,
    });
    const sanitized = sanitizeDebugLabChallenge(record);

    return {
      challenge: sanitized,
      content: JSON.stringify(
        {
          ok: true,
          challenge: sanitized,
          note: "Challenge posed. Hidden regression tests, referenceFix, and rootCause are held server-side until pass or explicit Reveal.",
        },
        null,
        2
      ),
    };
  }

  if (toolName === "grade_debug_patch") {
    const parsed = GradeDebugLabPatchInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        isError: true,
        content: `Invalid grade_debug_patch input: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
      };
    }

    const input = parsed.data;
    const record = store.getRecord(input.challengeId);
    if (!record) {
      return {
        isError: true,
        content: `Debug challenge "${input.challengeId}" was not found.`,
      };
    }

    let testResult: CodingTestResult;
    if (record.challenge.tests && isCodingProcessRunnerEnabled()) {
      testResult = await runCodingTests({
        questionId: record.challenge.id,
        answer: input.code,
        tests: record.challenge.tests,
        ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
      });
    } else {
      testResult = await runCodingTestCases({
        code: input.code,
        language: record.challenge.language,
        testCases: record.challenge.testCases,
        ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
      });
    }

    const rawCases = testResult.caseResults ?? [];
    const counts = summarizeVisibleVsHidden(rawCases);
    const passed =
      rawCases.length > 0
        ? counts.passedCount === counts.totalCount && testResult.status === "passed"
        : testResult.status === "passed";

    const solutionRevealed = Boolean(
      record.solutionRevealed || passed || input.revealSolution === true
    );
    const sanitizedCases = sanitizeDebugCaseResults(rawCases, solutionRevealed);
    const sanitizedTestResult: CodingTestResult = {
      ...testResult,
      ...(rawCases.length > 0 ? { caseResults: sanitizedCases } : {}),
      // Never leak hidden test assertion errors via raw stderr before reveal.
      ...(counts.hiddenTotalCount > 0 &&
      !solutionRevealed &&
      counts.visiblePassedCount === counts.visibleTotalCount &&
      !passed
        ? { stderr: "One or more hidden regression tests failed." }
        : {}),
    };

    const grade = DebugLabGradeResultSchema.parse({
      challengeId: record.challenge.id,
      passed,
      passedCount: counts.passedCount,
      totalCount: counts.totalCount,
      visiblePassedCount: counts.visiblePassedCount,
      visibleTotalCount: counts.visibleTotalCount,
      hiddenPassedCount: counts.hiddenPassedCount,
      hiddenTotalCount: counts.hiddenTotalCount,
      testResult: sanitizedTestResult,
      caseResults: sanitizedCases,
      diagnostics: testResult.diagnostics ?? [],
      solutionRevealed,
      ...(solutionRevealed
        ? {
            referenceFix: record.challenge.referenceFix,
            ...(record.challenge.rootCause ? { rootCause: record.challenge.rootCause } : {}),
          }
        : {}),
      attemptNumber: record.attempts + 1,
    });

    store.recordGrade(record.challenge.id, grade);
    const sanitizedChallenge = sanitizeDebugLabChallenge(record);

    return {
      grade,
      challenge: sanitizedChallenge,
      content: JSON.stringify(
        {
          ok: true,
          grade,
        },
        null,
        2
      ),
    };
  }

  if (toolName === "reveal_debug_fix") {
    const parsed = RevealDebugLabFixInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        isError: true,
        content: `Invalid reveal_debug_fix input: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
      };
    }

    const revealed = store.revealSolution(parsed.data.challengeId);
    if (!revealed) {
      return {
        isError: true,
        content: `Debug challenge "${parsed.data.challengeId}" was not found.`,
      };
    }

    return {
      challenge: revealed,
      content: JSON.stringify(
        {
          ok: true,
          challenge: revealed,
        },
        null,
        2
      ),
    };
  }

  return {
    isError: true,
    content: `Unknown debug-lab tool "${toolName}".`,
  };
}
