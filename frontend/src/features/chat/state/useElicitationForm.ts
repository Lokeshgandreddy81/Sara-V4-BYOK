import { useState } from "react";
import type { ChatElicitationField, ChatElicitationValue } from "@charan-interiors/contracts";
import {
  elicitationProblem,
  elicitationSubmission,
  initialElicitationValues,
  type ElicitationValues,
} from "./elicitationValues";

/** Answers, the first problem with them, and a submit that sends only checked answers. */
export function useElicitationForm(
  fields: readonly ChatElicitationField[] | undefined,
  onSubmit: (values: Record<string, ChatElicitationValue>) => void
) {
  const [values, setValues] = useState<ElicitationValues>(() =>
    fields ? initialElicitationValues(fields) : {}
  );
  const [problem, setProblem] = useState<string | null>(null);
  return {
    values,
    problem,
    setValue: (name: string, value: ChatElicitationValue | undefined) =>
      setValues((previous) => ({ ...previous, [name]: value })),
    submit: () => {
      if (!fields) return;
      const issue = elicitationProblem(fields, values);
      setProblem(issue);
      if (!issue) onSubmit(elicitationSubmission(fields, values));
    },
  };
}
