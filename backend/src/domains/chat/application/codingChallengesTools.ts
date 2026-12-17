import { randomUUID } from "node:crypto";
import {
  GradeCodingSubmissionInputSchema,
  PoseCodingChallengeInputSchema,
  type CodingChallenge,
  type CodingChallengeConversationSnapshot,
  type CodingChallengeMetadata,
  type CodingGradeResult,
  type CodingTestCase,
  type CodingTestCaseResult,
  type CodingTestResult,
  type SanitizedCodingChallenge,
} from "@charan-interiors/contracts";
import { runCodingTestCases, runCodingTests } from "./codingRunner.js";

export interface CodingAnthropicToolDefinition {
  name: CodingChallengeToolName;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const CODING_CHALLENGE_TOOL_NAMES = [
  "pose_coding_challenge",
  "grade_coding_submission",
] as const;

export type CodingChallengeToolName = (typeof CODING_CHALLENGE_TOOL_NAMES)[number];

export function isCodingChallengeToolName(name: string): name is CodingChallengeToolName {
  return (CODING_CHALLENGE_TOOL_NAMES as readonly string[]).includes(name);
}

/**
 * Execution and authoring doctrine ported verbatim from
 * `learnharness/plugins/coding-questions/src/contract.ts`.
 */
export const CODING_EXECUTION_INSTRUCTIONS =
  "On submission the exact learner code is written to answer.txt in a fresh working directory, and tests.code is sent unchanged to the standard input of tests.program with tests.args. Choose arguments that read a program from stdin, such as python3 with ['-'], node with ['-'], or a shell with ['-s']; use the test code to load answer.txt, create any small driver files, compile if needed, and actually check the answer. Exit 0 only when the supplied tests pass; a nonzero exit means tests failed. Runtimes/compilers must already be installed; never install or download runtimes, compilers, or packages, or change machine configuration. Executables are resolved through the application's PATH or an explicit path. The run has a 30-second limit and captures at most 64 KiB each of stdout and stderr. Temporary files are removed afterward. Any language is permitted; highlighting depends on the bundled catalog. After submission, review the learner's exact code, separate thinking, and recorded test outcome. Tests passed/failed are observations, not proof of correctness.";

/**
 * The LearnHarness process recipe runs learner code as a native process on the
 * server. That is safe for LearnHarness, a local single-user app, but not for a
 * hosted multi-user Sara, so it is off unless an operator opts in on a machine
 * they own. Without it, challenges are JavaScript/TypeScript with testCases run
 * in the isolated VM sandbox.
 */
export function isCodingProcessRunnerEnabled(): boolean {
  return process.env["SARA_CODING_PROCESS_RUNNER"]?.trim() === "enabled";
}

export const CODING_SANDBOX_INSTRUCTIONS =
  "Challenges must be JavaScript or TypeScript. Grading runs the learner's exact code in an isolated sandbox for each test case, then runs that case: assertionCode may call assert(condition, message), assertEqual(actual, expected) or assertDeepEqual(actual, expected), or returns false to fail; a case with expectedOutput compares console.log output instead. The sandbox has no require, imports, timers, network or file system. Mark cases hidden to keep their code from the learner until the challenge is passed or revealed. Test results are observations, not proof of correctness.";

function codingChallengeSystemPrompt(processRunner: boolean): string {
  return [
    "You are Sara's Coding Challenges instructor.",
    processRunner
      ? "When posing a coding challenge, call `pose_coding_challenge` with a clear title, prompt, language, optional starterCode, progressive hints, executable testCases (and/or a LearnHarness `tests: { program, args, code }` process recipe), and a committed `referenceSolution` (Markdown with fenced solution code and optional explanation)."
      : "When posing a coding challenge, call `pose_coding_challenge` with a clear title, prompt, language (javascript or typescript), optional starterCode, progressive hints, executable testCases, and a committed `referenceSolution` (Markdown with fenced solution code and optional explanation).",
    "Author `referenceSolution` when posing the challenge — never after seeing learner submissions, and never execute or reveal `referenceSolution` in prose before the learner passes or explicitly requests a reveal.",
    processRunner ? CODING_EXECUTION_INSTRUCTIONS : CODING_SANDBOX_INSTRUCTIONS,
    "When the learner submits code, call `grade_coding_submission` with the `challengeId` and exact learner `code` (plus optional `thinking` and `revealSolution`).",
    "A coding challenge accepts repeated submissions. Test results are per-submission observations, not proof of correctness. Review the learner's exact code, separate thinking, diagnostics, and test outcomes, and guide revisions without leaking the hidden reference solution prematurely.",
  ].join("\n\n");
}

export function getCodingChallengeSystemPrompt(): string {
  return codingChallengeSystemPrompt(isCodingProcessRunnerEnabled());
}

/** The prompt with the LearnHarness process recipe, kept for parity tests. */
export const CODING_CHALLENGE_SYSTEM_PROMPT = codingChallengeSystemPrompt(true);

interface StoredChallengeRecord {
  challenge: CodingChallenge;
  ownerId?: string | undefined;
  conversationId?: string | undefined;
  attempts: number;
  passed: boolean;
  passedCount: number;
  totalCount: number;
  solutionRevealed: boolean;
  lastGrade?: CodingGradeResult | undefined;
}

function sanitizeTestCase(tc: CodingTestCase, revealHidden: boolean): CodingTestCase {
  if (!tc.hidden || revealHidden) {
    return { ...tc };
  }
  return {
    id: tc.id,
    name: tc.name,
    hidden: true,
  };
}

/**
 * In-memory server-side store for coding challenges.
 * Keeps `referenceSolution` and hidden test assertions server-side until
 * the learner passes all tests or explicitly requests a reveal.
 */
export class CodingChallengeStore {
  private readonly records = new Map<string, StoredChallengeRecord>();
  private readonly latestByConversation = new Map<string, string>();

  saveChallenge(
    challenge: CodingChallenge,
    conversationId?: string,
    ownerId?: string
  ): SanitizedCodingChallenge {
    const record: StoredChallengeRecord = {
      challenge: structuredClone(challenge),
      ...(ownerId ? { ownerId } : {}),
      ...(conversationId ? { conversationId } : {}),
      attempts: 0,
      passed: false,
      passedCount: 0,
      totalCount: challenge.testCases.length,
      solutionRevealed: false,
    };
    this.records.set(challenge.id, record);
    if (conversationId) {
      this.latestByConversation.set(conversationId, challenge.id);
    }
    return this.toSanitized(record);
  }

  getRecord(challengeId: string): StoredChallengeRecord | null {
    return this.records.get(challengeId) ?? null;
  }

  getSanitizedChallenge(challengeId: string): SanitizedCodingChallenge | null {
    const record = this.records.get(challengeId);
    return record ? this.toSanitized(record) : null;
  }

  getLatestChallengeForConversation(conversationId: string): SanitizedCodingChallenge | null {
    const id = this.latestByConversation.get(conversationId);
    if (!id) return null;
    return this.getSanitizedChallenge(id);
  }

  getActiveMetadataForConversation(
    conversationId: string,
    fallbackTopic?: string
  ): CodingChallengeMetadata {
    const id = this.latestByConversation.get(conversationId);
    const record = id ? this.records.get(id) : undefined;
    const topic = fallbackTopic || record?.challenge.topic || undefined;
    if (!record) {
      return {
        mode: "coding",
        ...(topic ? { topic } : {}),
      };
    }
    return {
      mode: "coding",
      activeChallengeId: record.challenge.id,
      language: record.challenge.language,
      passedCount: record.passedCount,
      totalCount: record.totalCount,
      solutionRevealed: record.solutionRevealed,
      challenge: this.toSanitized(record),
      ...(record.lastGrade ? { lastGrade: structuredClone(record.lastGrade) } : {}),
      ...(topic ? { topic } : {}),
    };
  }

  revealSolution(challengeId: string): SanitizedCodingChallenge | null {
    const record = this.records.get(challengeId);
    if (!record) return null;
    record.solutionRevealed = true;
    return this.toSanitized(record);
  }

  recordAttempt(
    challengeId: string,
    passed: boolean,
    revealRequested: boolean,
    passedCount?: number,
    totalCount?: number
  ): {
    attemptNumber: number;
    solutionRevealed: boolean;
    referenceSolution?: string;
    challenge: CodingChallenge;
  } {
    const record = this.records.get(challengeId);
    if (!record) {
      throw new Error(`Coding challenge "${challengeId}" not found.`);
    }
    record.attempts += 1;
    if (typeof passedCount === "number") record.passedCount = passedCount;
    if (typeof totalCount === "number") record.totalCount = totalCount;
    if (passed) {
      record.passed = true;
      record.solutionRevealed = true;
    } else if (revealRequested) {
      record.solutionRevealed = true;
    }
    return {
      attemptNumber: record.attempts,
      solutionRevealed: record.solutionRevealed,
      ...(record.solutionRevealed ? { referenceSolution: record.challenge.referenceSolution } : {}),
      challenge: record.challenge,
    };
  }

  saveLastGrade(challengeId: string, grade: CodingGradeResult): void {
    const record = this.records.get(challengeId);
    if (!record) return;
    record.lastGrade = structuredClone(grade);
  }

  exportConversationSnapshot(
    ownerId: string,
    conversationId: string
  ): CodingChallengeConversationSnapshot | null {
    const records: CodingChallengeConversationSnapshot["records"] = [];
    for (const record of this.records.values()) {
      if (record.conversationId !== conversationId) continue;
      if (record.ownerId && record.ownerId !== ownerId) continue;
      records.push({
        challenge: structuredClone(record.challenge),
        ownerId,
        conversationId,
        attempts: record.attempts,
        passed: record.passed,
        passedCount: record.passedCount,
        totalCount: record.totalCount,
        solutionRevealed: record.solutionRevealed,
        ...(record.lastGrade ? { lastGrade: structuredClone(record.lastGrade) } : {}),
      });
    }
    if (records.length === 0) return null;
    const latestChallengeId = this.latestByConversation.get(conversationId);
    const updatedAt = Math.max(...records.map((r) => r.challenge.createdAt), Date.now());
    return {
      version: 1,
      ownerId,
      conversationId,
      records,
      ...(latestChallengeId ? { latestChallengeId } : {}),
      updatedAt,
    };
  }

  restoreConversationSnapshot(snapshot: CodingChallengeConversationSnapshot): void {
    for (const [id, existing] of this.records.entries()) {
      if (
        existing.conversationId === snapshot.conversationId &&
        (!existing.ownerId || existing.ownerId === snapshot.ownerId)
      ) {
        this.records.delete(id);
      }
    }
    for (const rec of snapshot.records) {
      this.records.set(rec.challenge.id, {
        challenge: structuredClone(rec.challenge),
        ownerId: rec.ownerId ?? snapshot.ownerId,
        conversationId: rec.conversationId ?? snapshot.conversationId,
        attempts: rec.attempts,
        passed: rec.passed,
        passedCount: rec.passedCount,
        totalCount: rec.totalCount,
        solutionRevealed: rec.solutionRevealed,
        ...(rec.lastGrade ? { lastGrade: structuredClone(rec.lastGrade) } : {}),
      });
    }
    if (snapshot.latestChallengeId) {
      this.latestByConversation.set(snapshot.conversationId, snapshot.latestChallengeId);
    } else if (snapshot.records.length > 0) {
      this.latestByConversation.set(
        snapshot.conversationId,
        snapshot.records[snapshot.records.length - 1]!.challenge.id
      );
    }
  }

  private toSanitized(record: StoredChallengeRecord): SanitizedCodingChallenge {
    const { challenge, solutionRevealed } = record;
    const hiddenTestCount = challenge.testCases.filter((tc) => tc.hidden).length;
    return {
      id: challenge.id,
      title: challenge.title,
      prompt: challenge.prompt,
      language: challenge.language,
      ...(challenge.starterCode !== undefined ? { starterCode: challenge.starterCode } : {}),
      testCases: challenge.testCases.map((tc) => sanitizeTestCase(tc, solutionRevealed)),
      hiddenTestCount,
      hints: [...challenge.hints],
      ...(challenge.topic !== undefined ? { topic: challenge.topic } : {}),
      solutionRevealed,
      ...(solutionRevealed ? { referenceSolution: challenge.referenceSolution } : {}),
      createdAt: challenge.createdAt,
    };
  }
}

export const codingChallengeStore = new CodingChallengeStore();

export function getCodingChallengeToolDefinitions(): CodingAnthropicToolDefinition[] {
  const definitions: CodingAnthropicToolDefinition[] = [
    {
      name: "pose_coding_challenge",
      description:
        "Pose a coding challenge with problem statement, language, optional starterCode, progressive hints, executable testCases (and/or LearnHarness tests:{program,args,code}), and a committed Markdown referenceSolution. Stores referenceSolution server-side and returns a sanitized challenge without leaking the solution.",
      input_schema: {
        type: "object",
        properties: {
          id: { type: "string", description: "Optional stable challenge identifier." },
          title: { type: "string", description: "Short challenge title." },
          prompt: { type: "string", description: "Clear problem statement and constraints." },
          language: {
            type: "string",
            description: "Target programming language (e.g. javascript, typescript, python).",
          },
          starterCode: {
            type: "string",
            description: "Optional starter code skeleton for the learner to edit.",
          },
          testCases: {
            type: "array",
            description: "Public and hidden unit test cases.",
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
          tests: {
            type: "object",
            description:
              "Optional LearnHarness process recipe { program, args, code } reading learner code from answer.txt.",
            properties: {
              program: { type: "string" },
              args: { type: "array", items: { type: "string" } },
              code: { type: "string" },
            },
            required: ["program", "args", "code"],
          },
          hints: {
            type: "array",
            description: "Progressive hints ordered from gentle nudge to concrete strategy.",
            items: { type: "string" },
          },
          referenceSolution: {
            type: "string",
            description:
              "Committed Markdown model solution with fenced code block and optional explanation. Stored server-side and hidden until pass or explicit reveal.",
          },
          topic: { type: "string", description: "Optional topic tag." },
        },
        required: ["title", "prompt", "language", "referenceSolution"],
      },
    },
    {
      name: "grade_coding_submission",
      description:
        "Execute a learner's code submission against the stored challenge tests in an isolated sandbox, returning structured pass/fail results, stdout/stderr, and line/column diagnostics. Reveals referenceSolution only when all tests pass or revealSolution is explicitly true.",
      input_schema: {
        type: "object",
        properties: {
          challengeId: { type: "string", description: "ID of the posed coding challenge." },
          code: { type: "string", description: "Exact learner code submission." },
          thinking: {
            type: "string",
            description: "Optional separate explanation of the learner's approach.",
          },
          revealSolution: {
            type: "boolean",
            description:
              "Set true only when the learner explicitly requests to reveal the reference solution.",
          },
          timeoutMs: {
            type: "number",
            description: "Optional timeout override in milliseconds (50..30000).",
          },
        },
        required: ["challengeId", "code"],
      },
    },
  ];
  if (isCodingProcessRunnerEnabled()) return definitions;
  return definitions.map((definition) => {
    if (definition.name !== "pose_coding_challenge") return definition;
    const { tests: _tests, ...properties } = definition.input_schema.properties as Record<
      string,
      unknown
    >;
    return {
      ...definition,
      description:
        "Pose a JavaScript or TypeScript coding challenge with problem statement, optional starterCode, progressive hints, executable testCases, and a committed Markdown referenceSolution. Stores referenceSolution server-side and returns a sanitized challenge without leaking the solution.",
      input_schema: { ...definition.input_schema, properties },
    };
  });
}

export interface CodingChallengeToolExecutionContext {
  conversationId?: string | undefined;
  ownerId?: string | undefined;
  store?: CodingChallengeStore | undefined;
  dataDirectory?: string | undefined;
  now?: number | undefined;
  signal?: AbortSignal | undefined;
}

export interface CodingChallengeToolExecutionResult {
  content: string;
  isError?: boolean | undefined;
  challenge?: SanitizedCodingChallenge | undefined;
  grade?: CodingGradeResult | undefined;
}

export async function executeCodingChallengeTool(
  toolName: CodingChallengeToolName,
  rawInput: Record<string, unknown>,
  context: CodingChallengeToolExecutionContext = {}
): Promise<CodingChallengeToolExecutionResult> {
  const store = context.store ?? codingChallengeStore;
  const now = context.now ?? Date.now();

  if (toolName === "pose_coding_challenge") {
    const parsed = PoseCodingChallengeInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        isError: true,
        content: `Invalid pose_coding_challenge input: ${parsed.error.issues
          .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
          .join("; ")}`,
      };
    }

    const input = parsed.data;
    if (input.tests !== undefined && !isCodingProcessRunnerEnabled()) {
      return {
        isError: true,
        content:
          "Process test recipes (tests: { program, args, code }) are disabled on this server. Pose a JavaScript or TypeScript challenge with testCases instead.",
      };
    }
    const requestedId = input.id?.trim();
    const existing = requestedId ? store.getRecord(requestedId) : null;
    // A model-chosen id must never take over another learner's challenge.
    const idTaken =
      existing !== null &&
      (existing.ownerId !== context.ownerId || existing.conversationId !== context.conversationId);
    const challenge: CodingChallenge = {
      id: requestedId && !idTaken ? requestedId : `challenge-${randomUUID()}`,
      title: input.title,
      prompt: input.prompt,
      language: input.language,
      ...(input.starterCode !== undefined ? { starterCode: input.starterCode } : {}),
      testCases: input.testCases,
      ...(input.tests !== undefined ? { tests: input.tests } : {}),
      hints: input.hints,
      referenceSolution: input.referenceSolution,
      ...(input.topic !== undefined ? { topic: input.topic } : {}),
      createdAt: now,
    };

    const sanitized = store.saveChallenge(challenge, context.conversationId, context.ownerId);
    return {
      challenge: sanitized,
      content: JSON.stringify({
        ok: true,
        challenge: sanitized,
      }),
    };
  }

  // grade_coding_submission
  const parsed = GradeCodingSubmissionInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      isError: true,
      content: `Invalid grade_coding_submission input: ${parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
        .join("; ")}`,
    };
  }

  const input = parsed.data;
  const stored = store.getRecord(input.challengeId);
  if (
    !stored ||
    (context.ownerId !== undefined && stored.ownerId !== context.ownerId) ||
    (context.conversationId !== undefined && stored.conversationId !== context.conversationId)
  ) {
    return {
      isError: true,
      content: `Coding challenge "${input.challengeId}" was not found.`,
    };
  }

  const { challenge } = stored;
  let testResult: CodingTestResult;
  let caseResults: CodingTestCaseResult[];

  if (challenge.tests && !isCodingProcessRunnerEnabled()) {
    return {
      isError: true,
      content:
        "This challenge uses a process test recipe, which is disabled on this server. Pose a new JavaScript or TypeScript challenge with testCases.",
    };
  }
  if (challenge.tests) {
    testResult = await runCodingTests({
      dataDirectory: context.dataDirectory,
      questionId: challenge.id,
      answer: input.code,
      tests: challenge.tests,
      timeoutMs: input.timeoutMs,
      signal: context.signal,
    });
    caseResults = [
      {
        id: "process-suite",
        name: "Test suite",
        passed: testResult.status === "passed",
        ...(testResult.status !== "passed"
          ? { error: testResult.message ?? (testResult.stderr.trim() || "Tests failed") }
          : {}),
        ...(testResult.durationMs !== undefined ? { durationMs: testResult.durationMs } : {}),
      },
    ];
  } else {
    testResult = await runCodingTestCases({
      code: input.code,
      language: challenge.language,
      testCases: challenge.testCases,
      timeoutMs: input.timeoutMs,
    });
    caseResults = testResult.caseResults ?? [];
  }

  const passedCount = caseResults.filter((r) => r.passed).length;
  const totalCount = caseResults.length;
  const passed = testResult.status === "passed" && passedCount === totalCount && totalCount > 0;

  const attempt = store.recordAttempt(
    challenge.id,
    passed,
    Boolean(input.revealSolution),
    passedCount,
    totalCount
  );

  // Mask hidden test case actual/expected details when not revealed
  const safeCaseResults: CodingTestCaseResult[] = caseResults.map((res) => {
    if (!res.hidden || attempt.solutionRevealed) return res;
    return {
      id: res.id,
      name: res.name,
      passed: res.passed,
      hidden: true,
      ...(res.passed ? {} : { error: "Hidden test case failed." }),
      ...(res.durationMs !== undefined ? { durationMs: res.durationMs } : {}),
    };
  });

  const grade: CodingGradeResult = {
    challengeId: challenge.id,
    passed,
    passedCount,
    totalCount,
    testResult,
    caseResults: safeCaseResults,
    diagnostics: testResult.diagnostics ?? [],
    solutionRevealed: attempt.solutionRevealed,
    ...(attempt.referenceSolution !== undefined
      ? { referenceSolution: attempt.referenceSolution }
      : {}),
    attemptNumber: attempt.attemptNumber,
  };

  store.saveLastGrade(challenge.id, grade);

  return {
    grade,
    content: JSON.stringify({
      ok: true,
      grade,
    }),
  };
}
