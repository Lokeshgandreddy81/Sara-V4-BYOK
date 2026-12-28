import React, { useState } from "react";
import type {
  DebugLabGradeResult,
  DebugLabRevealResponse,
  DebugLabSubmitResponse,
  SanitizedDebugLabChallenge,
} from "@charan-interiors/contracts";
import { DebugLabCard } from "./DebugLabCard";

export interface DebugLabSessionProps {
  challenge: SanitizedDebugLabChallenge;
  grade?: DebugLabGradeResult | null | undefined;
  onSubmit: (
    challengeId: string,
    code: string,
    hypothesis?: string
  ) => Promise<DebugLabSubmitResponse>;
  onReveal: (challengeId: string) => Promise<DebugLabRevealResponse>;
  onGraded: (challenge: SanitizedDebugLabChallenge, code: string) => void;
}

export const DebugLabSession: React.FC<DebugLabSessionProps> = ({
  challenge: initialChallenge,
  grade: initialGrade = null,
  onSubmit,
  onReveal,
  onGraded,
}) => {
  const [challenge, setChallenge] = useState(initialChallenge);
  const [grade, setGrade] = useState<DebugLabGradeResult | null>(initialGrade);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (failure: unknown, fallback: string) =>
    setError(failure instanceof Error ? failure.message : fallback);

  return (
    <div data-testid="debug-lab-session">
      <DebugLabCard
        challenge={challenge}
        grade={grade}
        isSubmitting={submitting}
        onSubmitPatch={(code, hypothesis) => {
          setSubmitting(true);
          setError(null);
          onSubmit(challenge.id, code, hypothesis)
            .then((response) => {
              setGrade(response.grade);
              setChallenge(response.challenge);
              onGraded(response.challenge, code);
            })
            .catch((failure: unknown) => fail(failure, "Could not run your patch."))
            .finally(() => setSubmitting(false));
        }}
        onRequestRevealFix={() => {
          setError(null);
          onReveal(challenge.id)
            .then((response) => setChallenge(response.challenge))
            .catch((failure: unknown) => fail(failure, "Could not reveal the fix."));
        }}
      />
      {error && (
        <p role="alert" className="m-0 mt-1.5 text-[12px] text-[var(--sara-rose-text,#be123c)]">
          {error}
        </p>
      )}
    </div>
  );
};
