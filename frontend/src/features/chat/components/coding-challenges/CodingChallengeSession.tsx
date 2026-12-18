import React, { useState } from "react";
import type {
  CodingChallengeRevealResponse,
  CodingChallengeSubmitResponse,
  CodingGradeResult,
  SanitizedCodingChallenge,
} from "@charan-interiors/contracts";
import { CodingChallengeCard } from "./CodingChallengeCard";

export interface CodingChallengeSessionProps {
  challenge: SanitizedCodingChallenge;
  grade?: CodingGradeResult | null | undefined;
  onSubmit: (challengeId: string, code: string) => Promise<CodingChallengeSubmitResponse>;
  onReveal: (challengeId: string) => Promise<CodingChallengeRevealResponse>;
  /** After grading: tell Sara about the submission so she can respond. */
  onGraded: (challenge: SanitizedCodingChallenge, code: string) => void;
}

/** Runs the learner's code on the server, shows the result, then hands it to Sara. */
export const CodingChallengeSession: React.FC<CodingChallengeSessionProps> = ({
  challenge: initialChallenge,
  grade: initialGrade = null,
  onSubmit,
  onReveal,
  onGraded,
}) => {
  const [challenge, setChallenge] = useState(initialChallenge);
  const [grade, setGrade] = useState<CodingGradeResult | null>(initialGrade);
  const [submitting, setSubmitting] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (failure: unknown, fallback: string) =>
    setError(failure instanceof Error ? failure.message : fallback);

  return (
    <div data-testid="coding-challenge-session">
      <CodingChallengeCard
        challenge={challenge}
        grade={grade}
        isSubmitting={submitting || revealing}
        onSubmitCode={(code) => {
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
        <p role="alert" className="m-0 mt-1.5 text-[12px] text-red-700">
          {error}
        </p>
      )}
    </div>
  );
};
