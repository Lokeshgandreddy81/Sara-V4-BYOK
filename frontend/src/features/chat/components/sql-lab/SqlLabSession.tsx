import React, { useState } from "react";
import type {
  SanitizedSqlChallenge,
  SqlGradeResult,
  SqlLabRevealResponse,
  SqlLabSubmitResponse,
} from "@charan-interiors/contracts";
import { SqlLabCard, type SqlWorkspaceSections } from "./SqlLabCard";

export interface SqlLabSessionProps {
  challenge: SanitizedSqlChallenge;
  grade?: SqlGradeResult | null | undefined;
  onSubmit: (challengeId: string, sql: string) => Promise<SqlLabSubmitResponse>;
  onReveal: (challengeId: string) => Promise<SqlLabRevealResponse>;
  onGraded: (challenge: SanitizedSqlChallenge, sql: string) => void;
  workspacePresentation?: boolean | undefined;
  isCodeMaximized?: boolean | undefined;
  onToggleCodeMaximized?: (() => void) | undefined;
  renderSections?: ((sections: SqlWorkspaceSections) => React.ReactNode) | undefined;
}

export const SqlLabSession: React.FC<SqlLabSessionProps> = ({
  challenge: initialChallenge,
  grade: initialGrade = null,
  onSubmit,
  onReveal,
  onGraded,
  workspacePresentation = false,
  isCodeMaximized = false,
  onToggleCodeMaximized,
  renderSections,
}) => {
  const [challenge, setChallenge] = useState(initialChallenge);
  const [grade, setGrade] = useState<SqlGradeResult | null>(initialGrade);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (failure: unknown, fallback: string) =>
    setError(failure instanceof Error ? failure.message : fallback);

  const card = (
    <SqlLabCard
      challenge={challenge}
      grade={grade}
      isSubmitting={submitting}
      workspacePresentation={workspacePresentation}
      isCodeMaximized={isCodeMaximized}
      onToggleCodeMaximized={onToggleCodeMaximized}
      renderSections={renderSections}
      onSubmitQuery={(sql) => {
        setSubmitting(true);
        setError(null);
        onSubmit(challenge.id, sql)
          .then((response) => {
            if (response?.grade) setGrade(response.grade);
            if (response?.challenge) {
              setChallenge(response.challenge);
              onGraded(response.challenge, sql);
            }
          })
          .catch((failure: unknown) => fail(failure, "Could not run your SQL query."))
          .finally(() => setSubmitting(false));
      }}
      onRequestRevealSql={() => {
        setError(null);
        onReveal(challenge.id)
          .then((response) => {
            if (response?.challenge) setChallenge(response.challenge);
          })
          .catch((failure: unknown) => fail(failure, "Could not reveal the reference SQL."));
      }}
    />
  );

  if (workspacePresentation) {
    return card;
  }

  return (
    <div data-testid="sql-lab-session">
      {card}
      {error && (
        <p role="alert" className="m-0 mt-1.5 text-[12px] text-[var(--sara-rose-text,#be123c)]">
          {error}
        </p>
      )}
    </div>
  );
};
