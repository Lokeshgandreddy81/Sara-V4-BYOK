import { randomUUID } from "node:crypto";
import {
  GradeCodingSubmissionInputSchema,
  PoseCodingChallengeInputSchema,
  canTranspileCasesToPython,
  normalizeSolutionLanguageKey,
  transpileSimpleAssertionToPython,
  type CodingChallenge,
  type CodingChallengeMetadata,
  type CodingChallengeRunResponse,
  type CodingCustomTestCase,
  type CodingGradeResult,
  type CodingTestCase,
  type CodingTestCaseResult,
  type CodingTestResult,
  type SanitizedCodingChallenge,
} from "@charan-interiors/contracts";
import { runCodingTestCases, runCodingTests } from "./codingRunner.js";
import {
  getAvailableCodingLanguages,
  isOsSandboxedLanguage,
  normalizeCodingLanguage,
  runOsSandboxedPreview,
} from "./codingMultiLangRunner.js";
import type { ExerciseRecord, ExerciseStore } from "./exerciseStore.js";

export type CodingChallengeStore = ExerciseStore<CodingChallenge, CodingGradeResult>;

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
  "Respect the learner's requested programming language (`python`, `cpp`, `c`, `java`, `javascript`, or `typescript`) for `language`, `starterCode`, and the primary `referenceSolution` — do not default to JavaScript when the learner asks for another language. For `javascript` or `typescript`, grading runs in the isolated JS/TS sandbox where `assertionCode` may call assert(condition, message), assertEqual(actual, expected) or assertDeepEqual(actual, expected), or return false to fail (or use `expectedOutput` to compare console.log output). For `python`, author `testCases` using Python `assertEqual(actual, expected)`, `assertDeepEqual(actual, expected)`, `assertTrue(condition)`, or `expectedOutput` so they run automatically in the OS sandbox. For `cpp`, `c`, or `java`, author `starterCode` and `referenceSolution` in that language plus concise `testCases` (manual review/display). Always populate `referenceSolutions` for `python`, `cpp`, `c`, `java`, `javascript`, and `typescript`. Never assume require, imports, timers, network, or file system in JS/TS sandbox tests. Mark cases hidden to keep their code from the learner until the challenge is passed or revealed. Test results are observations, not proof of correctness.";

function codingChallengeSystemPrompt(processRunner: boolean): string {
  return [
    "You are Sara's Coding Challenges instructor.",
    processRunner
      ? "When posing a coding challenge, call `pose_coding_challenge` with a clear title, prompt, language, optional starterCode, progressive hints, executable testCases (and/or a LearnHarness `tests: { program, args, code }` process recipe), a committed `referenceSolution` (Markdown explanation + primary language fenced solution code), and `referenceSolutions` (per-language solution code map for `python`, `cpp`, `c`, `java`, `javascript`, and `typescript` so learners can switch solution languages like LeetCode)."
      : "When posing a coding challenge, call `pose_coding_challenge` with a clear title, prompt, language matching the learner's requested language (`python`, `cpp`, `c`, `java`, `javascript`, or `typescript`; never override a requested language with JavaScript), optional starterCode in that language, progressive hints, executable testCases, a committed `referenceSolution` (Markdown explanation + primary language fenced solution code), and `referenceSolutions` (per-language solution code map for `python`, `cpp`, `c`, `java`, `javascript`, and `typescript` so learners can switch solution languages like LeetCode).",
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

/** The challenge as the learner sees it: without hidden tests and solution until it is revealed. */
export function sanitizeCodingChallenge({
  challenge,
  solutionRevealed,
}: ExerciseRecord<CodingChallenge, CodingGradeResult>): SanitizedCodingChallenge {
  const challengeLang = normalizeCodingLanguage(challenge.language);
  const pythonAutoGradeable =
    !challenge.tests &&
    (challengeLang === "python" ||
      canTranspileCasesToPython(challenge.testCases, challenge.starterCode));
  return {
    id: challenge.id,
    title: challenge.title,
    prompt: challenge.prompt,
    language: challenge.language,
    ...(challenge.starterCode !== undefined ? { starterCode: challenge.starterCode } : {}),
    testCases: challenge.testCases.map((tc) => sanitizeTestCase(tc, solutionRevealed)),
    hiddenTestCount: challenge.testCases.filter((tc) => tc.hidden).length,
    hints: [...challenge.hints],
    ...(challenge.topic !== undefined ? { topic: challenge.topic } : {}),
    solutionRevealed,
    pythonAutoGradeable,
    ...(solutionRevealed ? { referenceSolution: challenge.referenceSolution } : {}),
    ...(solutionRevealed && challenge.referenceSolutions !== undefined
      ? { referenceSolutions: challenge.referenceSolutions }
      : {}),
    createdAt: challenge.createdAt,
  };
}

export function toCodingMetadata(
  store: CodingChallengeStore,
  askedTopic?: string
): CodingChallengeMetadata {
  const record = store.latest;
  const topic = askedTopic ?? record?.challenge.topic;
  return {
    mode: "coding",
    ...(topic ? { topic } : {}),
    ...(record
      ? {
          activeChallengeId: record.challenge.id,
          language: record.challenge.language,
          passedCount: record.lastGrade?.passedCount ?? 0,
          totalCount: record.lastGrade?.totalCount ?? record.challenge.testCases.length,
          solutionRevealed: record.solutionRevealed,
          challenge: sanitizeCodingChallenge(record),
          ...(record.lastGrade ? { lastGrade: record.lastGrade } : {}),
        }
      : {}),
  };
}

export function getCodingChallengeToolDefinitions(): CodingAnthropicToolDefinition[] {
  const definitions: CodingAnthropicToolDefinition[] = [
    {
      name: "pose_coding_challenge",
      description:
        "Pose a coding challenge with problem statement, language, optional starterCode, progressive hints, executable testCases (and/or LearnHarness tests:{program,args,code}), and a committed Markdown referenceSolution. Stores referenceSolution server-side and returns a sanitized challenge without leaking the solution.",
      input_schema: {
        type: "object",
        properties: {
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
              "Committed Markdown model solution with explanation and fenced code block for the primary language. Stored server-side and hidden until pass or explicit reveal.",
          },
          referenceSolutions: {
            type: "object",
            description:
              "Optional per-language reference code map keyed by canonical language id (python, cpp, c, java, javascript, typescript). Stored server-side and hidden until pass or explicit reveal.",
            additionalProperties: { type: "string" },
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
        "Pose a coding challenge in the learner's requested language (python, cpp, c, java, javascript, or typescript) with problem statement, optional starterCode in that language, progressive hints, testCases, and a committed Markdown referenceSolution plus per-language referenceSolutions. Stores referenceSolution server-side and returns a sanitized challenge without leaking the solution.",
      input_schema: { ...definition.input_schema, properties },
    };
  });
}

export interface CodingChallengeToolExecutionContext {
  store: CodingChallengeStore;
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
  context: CodingChallengeToolExecutionContext
): Promise<CodingChallengeToolExecutionResult> {
  const { store } = context;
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
    const normalizedReferenceSolutions = input.referenceSolutions
      ? Object.entries(input.referenceSolutions).reduce<Record<string, string>>(
          (acc, [langKey, code]) => {
            const trimmed = code.trim();
            if (!trimmed) return acc;
            const normalized = normalizeSolutionLanguageKey(langKey);
            if (
              !normalized ||
              normalized === "__proto__" ||
              normalized === "constructor" ||
              normalized === "prototype"
            ) {
              return acc;
            }
            acc[normalized] = code;
            return acc;
          },
          {}
        )
      : undefined;
    const challenge: CodingChallenge = {
      id: `challenge-${randomUUID()}`,
      title: input.title,
      prompt: input.prompt,
      language: input.language,
      ...(input.starterCode !== undefined ? { starterCode: input.starterCode } : {}),
      testCases: input.testCases,
      ...(input.tests !== undefined ? { tests: input.tests } : {}),
      hints: input.hints,
      referenceSolution: input.referenceSolution,
      ...(normalizedReferenceSolutions && Object.keys(normalizedReferenceSolutions).length > 0
        ? { referenceSolutions: normalizedReferenceSolutions }
        : {}),
      ...(input.topic !== undefined ? { topic: input.topic } : {}),
      createdAt: now,
    };

    const sanitized = sanitizeCodingChallenge(store.add(challenge));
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
  const record = store.find(input.challengeId);
  if (!record) {
    return {
      isError: true,
      content: `Coding challenge "${input.challengeId}" was not found.`,
    };
  }

  const { challenge } = record;
  const challengeLang = normalizeCodingLanguage(challenge.language);
  const requestedLang = normalizeCodingLanguage(input.language ?? challenge.language);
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
    const hasHidden = challenge.testCases.some((tc) => Boolean(tc.hidden));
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
          ? {
              error: hasHidden
                ? "Hidden test suite failed."
                : (testResult.message ?? (testResult.stderr.trim() || "Tests failed")),
            }
          : {}),
        ...(testResult.durationMs !== undefined ? { durationMs: testResult.durationMs } : {}),
      },
    ];
  } else if (requestedLang === "python") {
    const caps = await getAvailableCodingLanguages();
    if (!caps.liveLanguages.includes("python")) {
      return {
        isError: true,
        content: "Live Python sandbox grading is not available on this host.",
      };
    }
    const pythonCases: CodingTestCase[] =
      challengeLang === "python"
        ? challenge.testCases
        : canTranspileCasesToPython(challenge.testCases, challenge.starterCode)
          ? challenge.testCases.map((tc) => ({
              ...tc,
              ...(tc.assertionCode?.trim()
                ? {
                    assertionCode:
                      transpileSimpleAssertionToPython(tc.assertionCode, challenge.starterCode) ??
                      tc.assertionCode,
                  }
                : {}),
            }))
          : [];
    if (pythonCases.length === 0) {
      return {
        isError: true,
        content:
          "Automated Python grading is unavailable for this challenge because one or more test cases cannot be translated safely.",
      };
    }
    testResult = await runOsSandboxedPreview({
      language: "python",
      code: input.code,
      testCases: pythonCases,
      timeoutMs: input.timeoutMs ?? 5_000,
    });
    caseResults = testResult.caseResults ?? [];
  } else if (isOsSandboxedLanguage(requestedLang)) {
    return {
      isError: true,
      content: `Automated hidden-test grading is only available for JavaScript, TypeScript, and compatible Python challenges (not ${requestedLang}).`,
    };
  } else {
    testResult = await runCodingTestCases({
      code: input.code,
      language: requestedLang,
      testCases: challenge.testCases,
      timeoutMs: input.timeoutMs,
    });
    caseResults = testResult.caseResults ?? [];
  }

  const passedCount = caseResults.filter((r) => r.passed).length;
  const totalCount = caseResults.length;
  const passed = testResult.status === "passed" && passedCount === totalCount && totalCount > 0;

  const solutionRevealed = record.solutionRevealed || passed || input.revealSolution === true;
  const { safeCaseResults, safeDiagnostics, safeTestResult } = scrubHiddenCodingResult({
    authoritativeCases: challenge.testCases,
    rawCaseResults: caseResults,
    testResult,
    solutionRevealed,
    passed,
  });

  const grade: CodingGradeResult = {
    challengeId: challenge.id,
    passed,
    passedCount,
    totalCount,
    testResult: safeTestResult,
    caseResults: safeCaseResults,
    diagnostics: safeDiagnostics,
    solutionRevealed,
    ...(solutionRevealed ? { referenceSolution: challenge.referenceSolution } : {}),
    ...(solutionRevealed && challenge.referenceSolutions !== undefined
      ? { referenceSolutions: challenge.referenceSolutions }
      : {}),
    attemptNumber: record.attempts + 1,
  };

  store.recordGrade(grade.challengeId, grade);

  return {
    grade,
    content: JSON.stringify({
      ok: true,
      grade,
    }),
  };
}

export interface RunCodingChallengePreviewInput {
  challengeId: string;
  code: string;
  language?: string | undefined;
  customCases?: readonly CodingCustomTestCase[] | undefined;
}

/**
 * Shared hidden-test scrubber for Coding Challenges and Debug Lab.
 * Re-stamps `hidden` authoritatively from `authoritativeCases` and removes all stdout, stderr,
 * message, and runtime diagnostics that could leak hidden assertions or inputs before reveal.
 */
export function scrubHiddenCodingResult(params: {
  authoritativeCases: readonly CodingTestCase[];
  rawCaseResults: readonly CodingTestCaseResult[];
  testResult: CodingTestResult;
  solutionRevealed: boolean;
  passed: boolean;
  hiddenLabel?: ((index: number) => string) | undefined;
  hiddenError?: ((passed: boolean) => string | undefined) | undefined;
  hiddenSummaryStderr?: string | undefined;
}) {
  const hiddenById = new Map<string, boolean>();
  for (const tc of params.authoritativeCases) {
    hiddenById.set(tc.id, (hiddenById.get(tc.id) ?? false) || Boolean(tc.hidden));
  }
  const normalizedCases: CodingTestCaseResult[] = params.rawCaseResults.map((res) => ({
    ...res,
    hidden: hiddenById.get(res.id) ?? Boolean(res.hidden),
  }));
  const hasHiddenCases =
    params.authoritativeCases.some((tc) => Boolean(tc.hidden)) ||
    normalizedCases.some((res) => Boolean(res.hidden));
  const shouldScrubHidden = hasHiddenCases && !params.solutionRevealed;
  const safeCaseResults: CodingTestCaseResult[] = normalizedCases.map((res, index) => {
    if (params.solutionRevealed) return res;
    const isExplicitlyVisible =
      hiddenById.get(res.id) === false || (!hiddenById.has(res.id) && res.id === "compile-error");
    if (!shouldScrubHidden || (!res.hidden && isExplicitlyVisible)) return res;
    const errText = params.hiddenError
      ? params.hiddenError(res.passed)
      : res.passed
        ? undefined
        : "Hidden test case failed.";
    return {
      id: res.id,
      name: params.hiddenLabel ? params.hiddenLabel(index) : res.name,
      passed: res.passed,
      hidden: res.hidden || !isExplicitlyVisible,
      ...(errText ? { error: errText } : {}),
      ...(res.durationMs !== undefined ? { durationMs: res.durationMs } : {}),
    };
  });
  const visibleFailed = normalizedCases.some((res) => !res.hidden && !res.passed);
  const safeDiagnostics = shouldScrubHidden ? [] : (params.testResult.diagnostics ?? []);
  const scrubbedMessage =
    shouldScrubHidden && !params.passed && !visibleFailed
      ? (params.hiddenSummaryStderr ?? "One or more hidden test cases failed.")
      : undefined;
  const { message: _rawMessage, ...restResult } = params.testResult;
  const safeTestResult: CodingTestResult = shouldScrubHidden
    ? {
        ...restResult,
        stdout: "",
        stderr:
          !params.passed && !visibleFailed
            ? (params.hiddenSummaryStderr ?? "One or more hidden test cases failed.")
            : "",
        stdoutTruncated: false,
        stderrTruncated: false,
        ...(scrubbedMessage ? { message: scrubbedMessage } : {}),
        ...(safeCaseResults.length > 0 ? { caseResults: safeCaseResults } : {}),
        diagnostics: safeDiagnostics,
      }
    : {
        ...params.testResult,
        ...(safeCaseResults.length > 0 ? { caseResults: safeCaseResults } : {}),
      };
  return { normalizedCases, safeCaseResults, safeDiagnostics, safeTestResult };
}

/**
 * Preview execution against public cases and optional learner-supplied custom cases.
 * JS/TS run in the isolated QuickJS WASM worker; Python/C++/C/Java run inside Sara's
 * zero-network OS sandbox (`sandbox-exec` / `bwrap`) when available on this host.
 * Never records a grade, increments attempts, exposes hidden tests, or reveals referenceSolution.
 */
export async function runCodingChallengePreview(
  input: RunCodingChallengePreviewInput,
  store: CodingChallengeStore
): Promise<{ result?: CodingChallengeRunResponse; error?: string; notFound?: boolean }> {
  const record = store.find(input.challengeId);
  if (!record) {
    return { notFound: true, error: "Coding challenge not found." };
  }
  const { challenge } = record;
  if (challenge.tests) {
    return {
      error: "Preview Run is only available for sandboxed test cases.",
    };
  }
  const challengeLang = normalizeCodingLanguage(challenge.language);
  const requestedLang = normalizeCodingLanguage(input.language ?? challenge.language);
  const sameLanguage = requestedLang === challengeLang;
  const publicCases: CodingTestCase[] = sameLanguage
    ? challenge.testCases.filter((tc) => !tc.hidden).map((tc) => ({ ...tc, hidden: false }))
    : [];
  const customCases: CodingTestCase[] = (input.customCases ?? [])
    .slice(0, 10)
    .filter((tc) => Boolean(tc.assertionCode?.trim() || tc.expectedOutput !== undefined))
    .map((tc, index) => ({
      id: `custom-${tc.id.replace(/[^a-zA-Z0-9_-]/g, "") || index + 1}`,
      name: tc.name.trim() || `Custom ${index + 1}`,
      ...(tc.assertionCode !== undefined ? { assertionCode: tc.assertionCode } : {}),
      ...(tc.expectedOutput !== undefined ? { expectedOutput: tc.expectedOutput } : {}),
      hidden: false,
    }));
  const testCases = [...publicCases, ...customCases];

  let testResult: CodingTestResult;
  if (isOsSandboxedLanguage(requestedLang)) {
    const caps = await getAvailableCodingLanguages();
    if (!caps.liveLanguages.includes(requestedLang)) {
      return {
        error: `Live ${requestedLang} sandbox execution is not available on this host.`,
      };
    }
    testResult = await runOsSandboxedPreview({
      language: requestedLang,
      code: input.code,
      testCases,
      timeoutMs: 5_000,
    });
  } else {
    if (testCases.length === 0) {
      return { error: "No public or custom test cases available to run." };
    }
    testResult = await runCodingTestCases({
      code: input.code,
      language: requestedLang,
      testCases,
      timeoutMs: 5_000,
    });
  }
  const caseResults = (testResult.caseResults ?? []).map((res) => ({
    ...res,
    hidden: false,
  }));
  const passedCount = caseResults.filter((r) => r.passed).length;
  const totalCount = caseResults.length;
  const passed = testResult.status === "passed" && passedCount === totalCount && totalCount > 0;
  return {
    result: {
      challengeId: challenge.id,
      passed,
      passedCount,
      totalCount,
      testResult,
      caseResults,
      diagnostics: testResult.diagnostics ?? [],
    },
  };
}
