import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  CodingChallengeRevealResponse,
  CodingChallengeRunResponse,
  CodingChallengeSubmitResponse,
  CodingCustomTestCase,
  CodingGradeResult,
  SanitizedCodingChallenge,
} from "@charan-interiors/contracts";
import type {
  CodingChallengeDraftStore,
  CodingChallengeDraft,
  CodingChallengeDraftPatch,
} from "../../state/codingChallengeDrafts";
import {
  CodingChallengeCard,
  shouldBypassSandboxForLanguage,
  type CodingChallengeCardSectionsRenderer,
  type CodingSubmissionHistoryEntry,
} from "./CodingChallengeCard";
import { getCodingWorkspaceVerdict } from "./codingEditorSettings";

export interface CodingChallengeDraftOwner {
  store: CodingChallengeDraftStore;
  conversationId: string | null;
}

export const CodingChallengeDraftContext = createContext<CodingChallengeDraftOwner | null>(null);

export interface CodingChallengeSessionProps {
  challenge: SanitizedCodingChallenge;
  grade?: CodingGradeResult | null | undefined;
  liveLanguages?: readonly string[] | undefined;
  onRun?:
    | ((
        challengeId: string,
        code: string,
        language?: string,
        customCases?: readonly CodingCustomTestCase[]
      ) => Promise<CodingChallengeRunResponse>)
    | undefined;
  onSubmit: (
    challengeId: string,
    code: string,
    language?: string
  ) => Promise<CodingChallengeSubmitResponse>;
  onReveal: (challengeId: string) => Promise<CodingChallengeRevealResponse>;
  /** After grading: tell Sara about the submission so she can respond. */
  onGraded: (challenge: SanitizedCodingChallenge, code: string) => void;
  onRequestLanguageSolution?:
    ((challenge: SanitizedCodingChallenge, languageLabel: string) => void) | undefined;
  workspacePresentation?: boolean | undefined;
  renderSections?: CodingChallengeCardSectionsRenderer | undefined;
  isCodeMaximized?: boolean | undefined;
  onToggleCodeMaximized?: (() => void) | undefined;
}

/** Runs the learner's code on the server, shows the result, then hands it to Sara. */
export const CodingChallengeSession: React.FC<CodingChallengeSessionProps> = ({
  challenge: initialChallenge,
  grade: initialGrade = null,
  liveLanguages,
  onRun,
  onSubmit,
  onReveal,
  onGraded,
  onRequestLanguageSolution,
  workspacePresentation = false,
  renderSections,
  isCodeMaximized = false,
  onToggleCodeMaximized,
}) => {
  const [challenge, setChallenge] = useState(initialChallenge);
  const [grade, setGrade] = useState<CodingGradeResult | null>(initialGrade);
  const [runResult, setRunResult] = useState<CodingChallengeRunResponse | null>(null);
  const [submissions, setSubmissions] = useState<CodingSubmissionHistoryEntry[]>(() =>
    initialGrade
      ? [
          {
            id: `attempt-${initialGrade.attemptNumber}`,
            attemptNumber: initialGrade.attemptNumber,
            timestamp: initialChallenge.createdAt,
            language: initialChallenge.language,
            verdict: getCodingWorkspaceVerdict(initialGrade, false),
            runtimeMs: initialGrade.testResult.durationMs,
            passedCount: initialGrade.passedCount,
            totalCount: initialGrade.totalCount,
            code: initialChallenge.starterCode ?? "",
          },
        ]
      : []
  );
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draftOwner = useContext(CodingChallengeDraftContext);
  const initialDraft = useMemo<CodingChallengeDraft>(
    () => ({ code: initialChallenge.starterCode ?? "", language: initialChallenge.language }),
    [initialChallenge.language, initialChallenge.starterCode]
  );
  const [localDraft, setLocalDraft] = useState(initialDraft);
  const subscribeToDraft = useCallback(
    (listener: () => void) =>
      draftOwner
        ? draftOwner.store.subscribe(draftOwner.conversationId, initialChallenge.id, listener)
        : () => undefined,
    [draftOwner, initialChallenge.id]
  );
  const getDraftSnapshot = useCallback(
    () =>
      draftOwner
        ? draftOwner.store.getDraft(draftOwner.conversationId, initialChallenge.id, initialDraft)
        : localDraft,
    [draftOwner, initialChallenge.id, initialDraft, localDraft]
  );
  const draft = useSyncExternalStore(subscribeToDraft, getDraftSnapshot, getDraftSnapshot);
  const handleDraftChange = useCallback(
    (patch: CodingChallengeDraftPatch) => {
      if (draftOwner) {
        draftOwner.store.updateDraft(
          draftOwner.conversationId,
          initialChallenge.id,
          initialDraft,
          patch
        );
        return;
      }
      setLocalDraft((previous) => ({ ...previous, ...patch }));
    },
    [draftOwner, initialChallenge.id, initialDraft]
  );

  const fail = (failure: unknown, fallback: string) =>
    setError(failure instanceof Error ? failure.message : fallback);

  return (
    <div
      data-testid="coding-challenge-session"
      className={workspacePresentation ? "flex min-h-0 flex-1 flex-col" : undefined}
    >
      <CodingChallengeCard
        challenge={challenge}
        grade={grade}
        runResult={runResult}
        submissions={submissions}
        liveLanguages={liveLanguages}
        draft={draft}
        onDraftChange={handleDraftChange}
        onRestoreSubmission={(entry) =>
          handleDraftChange({ code: entry.code, language: entry.language })
        }
        workspacePresentation={workspacePresentation}
        renderSections={renderSections}
        isCodeMaximized={isCodeMaximized}
        onToggleCodeMaximized={onToggleCodeMaximized}
        isRunning={running}
        isSubmitting={submitting || revealing}
        onRequestLanguageSolution={
          onRequestLanguageSolution
            ? (languageLabel) => onRequestLanguageSolution(challenge, languageLabel)
            : undefined
        }
        onRunCode={
          onRun
            ? (code, language, customCases) => {
                setRunning(true);
                setError(null);
                onRun(challenge.id, code, language ?? challenge.language, customCases)
                  .then((response) => setRunResult(response))
                  .catch((failure: unknown) => fail(failure, "Could not run your code."))
                  .finally(() => setRunning(false));
              }
            : undefined
        }
        onSubmitCode={(code, language) => {
          const activeLanguage = language ?? challenge.language;
          const canAutoSubmitPython =
            activeLanguage === "python" &&
            Boolean(liveLanguages?.includes("python")) &&
            Boolean(challenge.pythonAutoGradeable);
          if (
            shouldBypassSandboxForLanguage(challenge.language, activeLanguage) &&
            !canAutoSubmitPython
          ) {
            setError(null);
            onGraded({ ...challenge, language: activeLanguage }, code);
            return;
          }
          setSubmitting(true);
          setError(null);
          onSubmit(challenge.id, code, activeLanguage)
            .then((response) => {
              setRunResult(null);
              setGrade(response.grade);
              setChallenge(response.challenge);
              setSubmissions((prev) => [
                {
                  id: `attempt-${response.grade.attemptNumber}-${Date.now()}`,
                  attemptNumber: response.grade.attemptNumber,
                  timestamp: Date.now(),
                  language: activeLanguage,
                  verdict: getCodingWorkspaceVerdict(response.grade, false),
                  runtimeMs: response.grade.testResult.durationMs,
                  passedCount: response.grade.passedCount,
                  totalCount: response.grade.totalCount,
                  code,
                },
                ...prev.slice(0, 24),
              ]);
              onGraded(response.challenge, code);
            })
            .catch((failure: unknown) => fail(failure, "Could not run your code."))
            .finally(() => setSubmitting(false));
        }}
        onRequestRevealSolution={() => {
          if (revealing) return;
          setRevealing(true);
          setError(null);
          onReveal(challenge.id)
            .then((response) => setChallenge(response.challenge))
            .catch((failure: unknown) => fail(failure, "Could not reveal the solution."))
            .finally(() => setRevealing(false));
        }}
      />
      {error && (
        <p role="alert" className="m-0 mt-1.5 text-[12px] text-[var(--sara-coral-text,#b91c1c)]">
          {error}
        </p>
      )}
    </div>
  );
};
