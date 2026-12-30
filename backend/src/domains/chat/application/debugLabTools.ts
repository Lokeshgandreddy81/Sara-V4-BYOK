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
  LOOKUP_ROADMAP_NODE_TOOL_DEFINITION,
  LOOKUP_ROADMAP_NODE_TOOL_NAME,
} from "./knowledgeGroundingTools.js";
import { isCodingProcessRunnerEnabled, scrubHiddenCodingResult } from "./codingChallengesTools.js";
import {
  getAvailableCodingLanguages,
  isOsSandboxedLanguage,
  normalizeCodingLanguage,
  runOsSandboxedPreview,
} from "./codingMultiLangRunner.js";
import { runCodingTestCases, runCodingTests } from "./codingRunner.js";
import type { ExerciseRecord, ExerciseStore } from "./exerciseStore.js";

export type DebugLabStore = ExerciseStore<DebugLabChallenge, DebugLabGradeResult>;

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

/**
 * Projects a server-side debug-lab record into a strictly learner-safe view.
 * Strips all hidden regression tests and withholds `referenceFix`/`rootCause`
 * until `solutionRevealed` is true.
 */
export function sanitizeDebugLabChallenge(
  record: ExerciseRecord<DebugLabChallenge, DebugLabGradeResult>
): SanitizedDebugLabChallenge {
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

export function toDebugLabMetadata(store: DebugLabStore, askedTopic?: string): DebugLabMetadata {
  const record = store.latest;
  const topic = askedTopic ?? record?.challenge.topic;
  return {
    mode: "debug",
    ...(topic ? { topic } : {}),
    ...(record
      ? {
          activeChallengeId: record.challenge.id,
          language: record.challenge.language,
          passedCount: record.lastGrade?.passedCount ?? 0,
          totalCount: record.lastGrade?.totalCount ?? record.challenge.testCases.length,
          solutionRevealed: record.solutionRevealed,
          challenge: sanitizeDebugLabChallenge(record),
          ...(record.lastGrade ? { lastGrade: record.lastGrade } : {}),
        }
      : {}),
  };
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
  store: DebugLabStore
): Promise<DebugLabToolExecutionResult> {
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
      id: `dbg-${crypto.randomUUID()}`,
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

    const sanitized = sanitizeDebugLabChallenge(store.add(challenge));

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
    const record = store.find(input.challengeId);
    if (!record) {
      return {
        isError: true,
        content: `Debug challenge "${input.challengeId}" was not found.`,
      };
    }

    if (record.challenge.tests && !isCodingProcessRunnerEnabled()) {
      return {
        isError: true,
        content:
          "This debug challenge uses a process test recipe, which is disabled on this server.",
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
    } else if (isOsSandboxedLanguage(record.challenge.language)) {
      const capKey = normalizeCodingLanguage(record.challenge.language);
      const caps = await getAvailableCodingLanguages();
      if (!caps.liveLanguages.includes(capKey)) {
        return {
          isError: true,
          content: `Live ${record.challenge.language} sandbox grading is not available on this host.`,
        };
      }
      if (record.challenge.testCases.length === 0) {
        return {
          isError: true,
          content: `Automated ${record.challenge.language} grading requires at least one test case.`,
        };
      }
      if (
        capKey !== "python" &&
        record.challenge.testCases.some((tc) => tc.expectedOutput === undefined)
      ) {
        return {
          isError: true,
          content: `Automated ${record.challenge.language} grading requires expectedOutput for every test case.`,
        };
      }
      if (
        capKey === "python" &&
        record.challenge.testCases.some(
          (tc) => !tc.assertionCode?.trim() && tc.expectedOutput === undefined
        )
      ) {
        return {
          isError: true,
          content: `Automated ${record.challenge.language} grading requires assertionCode or expectedOutput for every test case.`,
        };
      }
      testResult = await runOsSandboxedPreview({
        language: capKey,
        code: input.code,
        testCases: record.challenge.testCases,
        timeoutMs: input.timeoutMs ?? 5_000,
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
    const authoritativeCases = record.challenge.testCases;
    const hiddenById = new Map<string, boolean>();
    for (const tc of authoritativeCases) {
      hiddenById.set(tc.id, (hiddenById.get(tc.id) ?? false) || Boolean(tc.hidden));
    }
    const taggedRawCases = rawCases.map((res) => ({
      ...res,
      hidden: hiddenById.get(res.id) ?? Boolean(res.hidden),
    }));
    const counts = summarizeVisibleVsHidden(taggedRawCases);
    const passed =
      taggedRawCases.length > 0
        ? counts.passedCount === counts.totalCount && testResult.status === "passed"
        : testResult.status === "passed";

    const solutionRevealed = Boolean(
      record.solutionRevealed || passed || input.revealSolution === true
    );
    const {
      safeCaseResults: sanitizedCases,
      safeDiagnostics,
      safeTestResult: sanitizedTestResult,
    } = scrubHiddenCodingResult({
      authoritativeCases,
      rawCaseResults: taggedRawCases,
      testResult,
      solutionRevealed,
      passed,
      hiddenLabel: (index) => `Hidden regression test #${index + 1}`,
      hiddenError: () => undefined,
      hiddenSummaryStderr: "One or more hidden regression tests failed.",
    });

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
      diagnostics: safeDiagnostics,
      solutionRevealed,
      ...(solutionRevealed
        ? {
            referenceFix: record.challenge.referenceFix,
            ...(record.challenge.rootCause ? { rootCause: record.challenge.rootCause } : {}),
          }
        : {}),
      attemptNumber: record.attempts + 1,
    });

    store.recordGrade(grade.challengeId, grade);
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

    const record = store.reveal(parsed.data.challengeId);
    if (!record) {
      return {
        isError: true,
        content: `Debug challenge "${parsed.data.challengeId}" was not found.`,
      };
    }

    const challenge = sanitizeDebugLabChallenge(record);
    return {
      challenge,
      content: JSON.stringify(
        {
          ok: true,
          challenge,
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
