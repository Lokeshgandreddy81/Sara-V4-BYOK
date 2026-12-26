import type {
  CodingGradeResult,
  DebugLabGradeResult,
  SqlGradeResult,
  TeachingPracticeSessionState,
} from "@charan-interiors/contracts";
import type { FlashcardsStore } from "./flashcardsStore.js";

const OUTPUT_LIMIT = 2_000;

function clip(text: string): string {
  return text.length > OUTPUT_LIMIT ? `${text.slice(0, OUTPUT_LIMIT)}…` : text;
}

/**
 * The learner's last /coding or /debug attempt, as the model sees it. Hidden tests are reported
 * only as counts: never their names, inputs, expected or actual values.
 */
export function formatTestResult(grade: CodingGradeResult | DebugLabGradeResult): string {
  const lines = [
    `Attempt ${grade.attemptNumber}: ${grade.passedCount}/${grade.totalCount} tests passed${grade.passed ? " (all passed)" : ""}.`,
  ];
  const visibleFailures = grade.caseResults.filter((result) => !result.passed && !result.hidden);
  for (const failure of visibleFailures.slice(0, 5)) {
    const detail = [
      failure.expected !== undefined ? `expected ${failure.expected}` : "",
      failure.actual !== undefined ? `got ${failure.actual}` : "",
      failure.error ? `error: ${failure.error}` : "",
    ]
      .filter(Boolean)
      .join("; ");
    lines.push(`- Failed visible test "${failure.name}"${detail ? `: ${clip(detail)}` : ""}`);
  }
  const hiddenFailures = grade.caseResults.filter((result) => !result.passed && result.hidden);
  if (hiddenFailures.length > 0) {
    lines.push(`- ${hiddenFailures.length} hidden test(s) failed (details stay hidden).`);
  }
  for (const diagnostic of grade.diagnostics.slice(0, 5)) {
    lines.push(
      `- ${diagnostic.severity} at line ${diagnostic.line}:${diagnostic.column}: ${clip(diagnostic.message)}`
    );
  }
  if (grade.testResult.timedOut) lines.push("- The run timed out.");
  return lines.join("\n");
}

/** The learner's last /sql attempt, as the model sees it. */
export function formatQueryResult(grade: SqlGradeResult): string {
  if (grade.passed) return `Attempt ${grade.attemptNumber}: the query is right.`;
  const reason = grade.error ?? grade.diffSummary ?? "The result differs from the expected one.";
  return `Attempt ${grade.attemptNumber}: not right yet. ${clip(reason)}`;
}

/**
 * An exercise that was set in an earlier message. The learner's view of it isn't part of the
 * conversation, so without this the model can't give a hint. `exercise` is what the learner sees.
 */
export function describeExercise(exercise: { id: string }, lastResult: string | undefined): string {
  return [
    "<exercise>",
    "The exercise you set, as the learner sees it. Until it is solved or revealed, help without giving away the solution or hidden tests.",
    JSON.stringify(exercise),
    ...(lastResult ? [`The learner's last result. ${lastResult}`] : []),
    "</exercise>",
  ].join("\n");
}

const MAX_CARDS_SHOWN = 60;

/** The learner's cards: Sara needs their IDs to rate them, and should not write them again. */
export function describeCards(
  store: FlashcardsStore,
  owner: { userId: string; conversationId: string }
): string {
  const deck = store.findDeckByConversation(owner.conversationId, owner.userId);
  if (!deck) return "";
  const open = store.nextCard(deck.id);
  const { dueNow, totalCards } = store.getDeckStats(deck.id);
  const cards = store.listCardsByDeck(deck.id).slice(-MAX_CARDS_SHOWN);
  return [
    "<flashcards>",
    `The learner's deck "${deck.title}" has ${totalCards} cards, ${dueNow} of them due.`,
    ...(open
      ? [
          `This card is open now. The learner sees its question; never give away the answer before they tried: ${JSON.stringify({ id: open.id, front: open.front, back: open.back })}`,
        ]
      : []),
    `The ${cards.length === totalCards ? "" : "newest "}cards: ${JSON.stringify(cards.map(({ id, front }) => ({ id, front })))}`,
    "</flashcards>",
  ].join("\n");
}

/**
 * Where a /teaching, /practice or /diagnose session stands. Its questions, plan and problems are
 * cards, not text, so the conversation alone doesn't tell the model what it asked or planned.
 */
export function describeLesson(session: TeachingPracticeSessionState): string {
  const { mode, topic, probeAssessment, planTree, diagnostic, openQuestion, activeProblem } =
    session;
  const known = {
    ...(topic ? { topic } : {}),
    ...(mode === "teaching" && probeAssessment ? { assessment: probeAssessment } : {}),
    ...(mode === "teaching" && planTree
      ? {
          plan: planTree,
          visitedNodeIds: session.visitedPlanNodeIds,
          ...(session.currentPlanNodeId ? { currentNodeId: session.currentPlanNodeId } : {}),
        }
      : {}),
    ...(mode === "diagnose" && diagnostic
      ? { roadmapNode: diagnostic.anchor, checks: diagnostic.checks }
      : {}),
    ...(openQuestion ? { openQuestion } : {}),
    ...(activeProblem ? { activeProblem } : {}),
    ...(mode === "practice" && session.concludePaused
      ? { waitingFor: "The learner asks for the next problem." }
      : {}),
  };
  if (Object.keys(known).length === 0) return "";
  return [
    "<session>",
    "Where this session stood before the learner's message. The learner doesn't see correctAnswer, explanation or modelSolution: use them to judge the reply, and never give them away early.",
    JSON.stringify(known),
    "</session>",
  ].join("\n");
}
