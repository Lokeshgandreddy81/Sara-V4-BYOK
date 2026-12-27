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
  CodingChallengeSubmitResponse,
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
} from "./CodingChallengeCard";

export interface CodingChallengeDraftOwner {
  store: CodingChallengeDraftStore;
  conversationId: string | null;
}

export const CodingChallengeDraftContext = createContext<CodingChallengeDraftOwner | null>(null);

export interface CodingChallengeSessionProps {
  challenge: SanitizedCodingChallenge;
  grade?: CodingGradeResult | null | undefined;
  onSubmit: (challengeId: string, code: string) => Promise<CodingChallengeSubmitResponse>;
  onReveal: (challengeId: string) => Promise<CodingChallengeRevealResponse>;
  /** After grading: tell Sara about the submission so she can respond. */
  onGraded: (challenge: SanitizedCodingChallenge, code: string) => void;
  workspacePresentation?: boolean | undefined;
  renderSections?: CodingChallengeCardSectionsRenderer | undefined;
}

/** Runs the learner's code on the server, shows the result, then hands it to Sara. */
export const CodingChallengeSession: React.FC<CodingChallengeSessionProps> = ({
  challenge: initialChallenge,
  grade: initialGrade = null,
  onSubmit,
  onReveal,
  onGraded,
  workspacePresentation = false,
  renderSections,
}) => {
  const [challenge, setChallenge] = useState(initialChallenge);
  const [grade, setGrade] = useState<CodingGradeResult | null>(initialGrade);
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
        draft={draft}
        onDraftChange={handleDraftChange}
        workspacePresentation={workspacePresentation}
        renderSections={renderSections}
        isSubmitting={submitting || revealing}
        onSubmitCode={(code, language) => {
          const activeLanguage = language ?? challenge.language;
          if (shouldBypassSandboxForLanguage(challenge.language, activeLanguage)) {
            setError(null);
            onGraded({ ...challenge, language: activeLanguage }, code);
            return;
          }
          setSubmitting(true);
          setError(null);
          onSubmit(challenge.id, code)
            .then((response) => {
              setGrade(response.grade);
              setChallenge(response.challenge);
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
