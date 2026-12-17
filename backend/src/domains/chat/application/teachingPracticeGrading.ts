import type {
  ActivePracticeProblem,
  AnsweredQuestionReveal,
  ExplainCardPayload,
  PracticeAttemptSubmission,
  QuestionAnswerSubmission,
  QuizCardPayload,
} from "@charan-interiors/contracts";

export interface GradedQuestionAnswer {
  /** Released to the learner's card. */
  reveal: AnsweredQuestionReveal;
  /** Replaces the learner's chat text in the model's context: the answer as a structured result. */
  modelText: string;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

/** Maps each committed answer to an option value; the model may commit a label or a value. */
function correctOptionValues(card: QuizCardPayload): Set<string> {
  const committed = Array.isArray(card.correctAnswer) ? card.correctAnswer : [card.correctAnswer];
  const values = new Set<string>();
  for (const answer of committed) {
    const match = card.options.find(
      (option) =>
        normalize(option.value) === normalize(answer) ||
        normalize(option.label) === normalize(answer)
    );
    values.add(match ? match.value : answer);
  }
  return values;
}

/**
 * Grades a learner's answer against the committed question, server-side, the way
 * LearnHarness grades a question tool's answer before it becomes the call's result.
 * Multiple choice is graded exactly; free text (explain/recall) is left to the model.
 */
export function gradeQuestionAnswer(
  card: QuizCardPayload | ExplainCardPayload,
  submission: QuestionAnswerSubmission
): GradedQuestionAnswer {
  const dontKnow = Boolean(submission.dontKnow);
  const isChoice = card.kind === "quiz" || card.kind === "probe";

  let correct: boolean | null = null;
  let answers: Array<{ letter: string; label: string }> | undefined;
  if (isChoice) {
    const selected = dontKnow ? [] : (submission.values ?? []);
    answers = selected.map((value) => {
      const index = card.options.findIndex((option) => option.value === value);
      return {
        letter: index >= 0 ? (LETTERS[index] ?? String(index + 1)) : "?",
        label: index >= 0 ? card.options[index]!.label : value,
      };
    });
    if (!dontKnow) {
      const expected = correctOptionValues(card);
      const chosen = new Set(selected);
      correct = expected.size === chosen.size && [...expected].every((v) => chosen.has(v));
    } else {
      correct = false;
    }
  }

  const reveal: AnsweredQuestionReveal = {
    id: card.id,
    correct,
    dontKnow,
    correctAnswer: card.correctAnswer,
    ...(isChoice ? { explanation: (card as QuizCardPayload).explanation } : {}),
  };

  const confidence = dontKnow ? undefined : submission.confidence;
  const result = {
    kind: card.kind,
    ...(answers ? { answers } : {}),
    ...(!isChoice && !dontKnow ? { text: (submission.text ?? "").trim() } : {}),
    ...(correct !== null ? { correct } : {}),
    ...(confidence !== undefined ? { confidence } : {}),
    ...(submission.thinking?.trim() ? { thinking: submission.thinking.trim() } : {}),
    ...(submission.readingThinking?.trim()
      ? { thinkingWhileReading: submission.readingThinking.trim() }
      : {}),
    dontKnow,
  };

  const modelText = [
    `[Learner's answer to your ${card.kind} question ${card.id}. The question was posed and this is its graded result; continue teaching from it.]`,
    JSON.stringify(result),
  ].join("\n");

  return { reveal, modelText };
}

/**
 * Formats a learner's attempt against the active /practice problem for the model.
 * Never returns `modelSolution` to the client — only `conclude` reveals it.
 */
export function formatPracticeAttemptForModel(
  activeProblem: ActivePracticeProblem,
  submission: PracticeAttemptSubmission
): string {
  const dontKnow = Boolean(submission.dontKnow);
  const text = (submission.text ?? "").trim();
  const payload = {
    problemId: activeProblem.id,
    mode: activeProblem.mode,
    ...(dontKnow ? { dontKnow: true } : { text, dontKnow: false }),
  };

  return [
    `[Learner's attempt on active practice problem ${activeProblem.id} (${activeProblem.mode}). Evaluate against your committed hidden model solution. Offer an adaptive hint without revealing the solution, or call conclude once ready.]`,
    JSON.stringify(payload),
  ].join("\n");
}
