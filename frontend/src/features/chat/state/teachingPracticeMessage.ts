import {
  TeachingPracticeMetadataSchema,
  type AnsweredQuestionReveal,
  type LearnerQuestionCard,
  type PracticeAttemptSubmission,
  type QuestionAnswerSubmission,
  type TeachingPracticeMetadata,
} from "@charan-interiors/contracts";
import type { ChatMessage } from "../components/chatTypes";

/** Validates `teachingPractice` from a stream `done` event or persisted message metadata. */
export function parseTeachingPracticeMetadata(raw: unknown): TeachingPracticeMetadata | undefined {
  if (raw === undefined || raw === null) return undefined;
  const parsed = TeachingPracticeMetadataSchema.safeParse(raw);
  return parsed.success ? (parsed.data as TeachingPracticeMetadata) : undefined;
}

/**
 * A turn that only poses a question can end with no prose. Persisted messages need
 * content, so fall back to the question text.
 */
export function resolveTeachingPracticeContent(
  content: string,
  teachingPractice: TeachingPracticeMetadata | undefined
): string {
  if (content.trim()) return content;
  return teachingPractice?.openQuestion?.question ?? content;
}

export interface LearnerQuestionAnswer {
  card: LearnerQuestionCard;
  selectedValues?: string[] | undefined;
  freeText?: string | undefined;
  confidence: number | null;
  dontKnow: boolean;
}

/** Display text for the learner's answer; the model receives the graded `toQuestionAnswerSubmission` instead. */
export function formatLearnerAnswerMessage(answer: LearnerQuestionAnswer): string {
  if (answer.dontKnow) return "I don't know.";
  const { card } = answer;
  let body: string;
  if ("options" in card) {
    const values = answer.selectedValues ?? [];
    const labels = values.map(
      (value) => card.options.find((option) => option.value === value)?.label ?? value
    );
    body = `My answer: ${labels.join(", ")}`;
  } else {
    body = `My answer: ${(answer.freeText ?? "").trim()}`;
  }
  return answer.confidence === null ? body : `${body}\n\nConfidence: ${answer.confidence}%`;
}

/** The structured answer sent with the chat request; the server grades it against the committed answer. */
export function toQuestionAnswerSubmission(
  answer: LearnerQuestionAnswer
): QuestionAnswerSubmission {
  const { card } = answer;
  return {
    questionId: card.id,
    kind: card.kind,
    ...(answer.dontKnow ? { dontKnow: true } : {}),
    ...("options" in card
      ? { values: answer.dontKnow ? [] : (answer.selectedValues ?? []) }
      : { text: answer.dontKnow ? "" : (answer.freeText ?? "").trim() }),
    ...(!answer.dontKnow && answer.confidence !== null ? { confidence: answer.confidence } : {}),
  };
}

export interface LearnerPracticeAttempt {
  problemId: string;
  text: string;
  dontKnow: boolean;
}

/** Display text for the learner's practice attempt; the model receives `toPracticeAttemptSubmission`. */
export function formatPracticeAttemptMessage(attempt: LearnerPracticeAttempt): string {
  if (attempt.dontKnow) return "I'm stuck — can I get a hint?";
  return `My attempt: ${attempt.text.trim()}`;
}

/** The structured attempt sent with the chat request against the active /practice problem. */
export function toPracticeAttemptSubmission(
  attempt: LearnerPracticeAttempt
): PracticeAttemptSubmission {
  return {
    problemId: attempt.problemId,
    ...(attempt.dontKnow ? { dontKnow: true } : { text: attempt.text.trim() }),
  };
}

/** The server's grade for a question, released on a later assistant message once the learner answered. */
export function findAnsweredQuestionReveal(
  messages: readonly ChatMessage[],
  questionId: string
): AnsweredQuestionReveal | undefined {
  for (const message of messages) {
    const answered = message.teachingPractice?.answeredQuestion;
    if (answered?.id === questionId) return answered;
  }
  return undefined;
}

/**
 * True on the first assistant message carrying a /diagnose readiness verdict, so the
 * verdict card shows once even though later teaching replies keep it in metadata.
 */
export function introducesReadinessVerdict(
  messages: readonly ChatMessage[],
  index: number
): boolean {
  const verdict = messages[index]?.teachingPractice?.diagnostic?.verdict;
  if (!verdict) return false;
  for (let i = index - 1; i >= 0; i -= 1) {
    const previous = messages[i];
    if (previous?.role !== "assistant" || !previous.teachingPractice) continue;
    return (
      JSON.stringify(previous.teachingPractice.diagnostic?.verdict ?? null) !==
      JSON.stringify(verdict)
    );
  }
  return true;
}

/**
 * True on the assistant message where the plan was made or changed, so the plan
 * card shows once per version instead of under every teaching reply.
 */
export function introducesTeachingPlan(messages: readonly ChatMessage[], index: number): boolean {
  const plan = messages[index]?.teachingPractice?.plan;
  if (!plan) return false;
  for (let i = index - 1; i >= 0; i -= 1) {
    const previous = messages[i];
    if (previous?.role !== "assistant" || !previous.teachingPractice) continue;
    return JSON.stringify(previous.teachingPractice.plan ?? null) !== JSON.stringify(plan);
  }
  return true;
}

/**
 * True on the assistant message where this active practice problem first appeared,
 * so `PracticeProblemCard` renders once instead of under every hint/follow-up reply.
 */
export function introducesActiveProblem(messages: readonly ChatMessage[], index: number): boolean {
  const id = messages[index]?.teachingPractice?.activeProblem?.id;
  if (!id) return false;
  for (let i = index - 1; i >= 0; i -= 1) {
    const previous = messages[i];
    if (previous?.role !== "assistant" || !previous.teachingPractice) continue;
    return previous.teachingPractice.activeProblem?.id !== id;
  }
  return true;
}

/**
 * True on the assistant message where this concluded practice problem first appeared,
 * so `ConcludeSolutionCard` renders once instead of repeating on later replies.
 */
export function introducesConcludedProblem(
  messages: readonly ChatMessage[],
  index: number
): boolean {
  const id = messages[index]?.teachingPractice?.lastConcludedProblem?.problemId;
  if (!id) return false;
  for (let i = index - 1; i >= 0; i -= 1) {
    const previous = messages[i];
    if (previous?.role !== "assistant" || !previous.teachingPractice) continue;
    return previous.teachingPractice.lastConcludedProblem?.problemId !== id;
  }
  return true;
}

/** The /teaching or /practice state after the most recent reply that reported one. */
export function latestTeachingPracticeMetadata(
  messages: readonly ChatMessage[]
): TeachingPracticeMetadata | undefined {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const metadata = messages[i]?.role === "assistant" ? messages[i]?.teachingPractice : undefined;
    if (metadata) return metadata;
  }
  return undefined;
}

/**
 * True when the empty composer's Send button should morph into a "Next problem"
 * button: `/practice` is concluded/paused, no other learning mode is active,
 * the model is idle, and the learner has not typed or attached anything.
 */
export function shouldShowNextPracticeProblemMorph(params: {
  isThinking: boolean;
  isSendDisabled: boolean;
  hasChapterContext: boolean;
  hasOtherLearningMode: boolean;
  teachingPracticeMetadata?: TeachingPracticeMetadata | undefined;
  hasNextPracticeProblemHandler: boolean;
  draftText: string;
  attachmentCount: number;
  quoteCount: number;
}): boolean {
  if (
    params.isThinking ||
    params.isSendDisabled ||
    params.hasChapterContext ||
    params.hasOtherLearningMode ||
    !params.hasNextPracticeProblemHandler
  ) {
    return false;
  }
  if (
    params.teachingPracticeMetadata?.mode !== "practice" ||
    !params.teachingPracticeMetadata.concludePaused
  ) {
    return false;
  }
  return (
    params.draftText.trim().length === 0 && params.attachmentCount === 0 && params.quoteCount === 0
  );
}
