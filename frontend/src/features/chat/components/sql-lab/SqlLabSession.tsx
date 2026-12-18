import React, { useState } from "react";
import type {
  SanitizedSqlChallenge,
  SqlGradeResult,
  SqlLabRevealResponse,
  SqlLabSubmitResponse,
} from "@charan-interiors/contracts";
import { SqlLabCard } from "./SqlLabCard";

export interface SqlLabSessionProps {
  challenge: SanitizedSqlChallenge;
  grade?: SqlGradeResult | null | undefined;
  onSubmit: (challengeId: string, sql: string) => Promise<SqlLabSubmitResponse>;
  onReveal: (challengeId: string) => Promise<SqlLabRevealResponse>;
  onGraded: (challenge: SanitizedSqlChallenge, sql: string) => void;
}

export const SqlLabSession: React.FC<SqlLabSessionProps> = ({
  challenge: initialChallenge,
  grade: initialGrade = null,
  onSubmit,
  onReveal,
  onGraded,
}) => {
  const [challenge, setChallenge] = useState(initialChallenge);
  const [grade, setGrade] = useState<SqlGradeResult | null>(initialGrade);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (failure: unknown, fallback: string) =>
    setError(failure instanceof Error ? failure.message : fallback);

  return (
    <div data-testid="sql-lab-session">
      <SqlLabCard
        challenge={challenge}
        grade={grade}
        isSubmitting={submitting}
        onSubmitQuery={(sql) => {
          setSubmitting(true);
          setError(null);
          onSubmit(challenge.id, sql)
            .then((response) => {
              setGrade(response.grade);
              setChallenge(response.challenge);
              onGraded(response.challenge, sql);
            })
            .catch((failure: unknown) => fail(failure, "Could not run your SQL query."))
            .finally(() => setSubmitting(false));
        }}
        onRequestRevealSql={() => {
          setError(null);
          onReveal(challenge.id)
            .then((response) => setChallenge(response.challenge))
            .catch((failure: unknown) => fail(failure, "Could not reveal the reference SQL."));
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
