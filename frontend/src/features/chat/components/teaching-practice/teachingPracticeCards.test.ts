import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  ConcludeCardPayload,
  ExplainCardPayload,
  ProblemCardPayload,
  QuizCardPayload,
} from "@charan-interiors/contracts";
import { ConcludeSolutionCard, PracticeProblemCard, QuizPredictCheckCard } from "./index";

describe("Teaching & Practice Interactive Cards", () => {
  it("enforces Reveal Law: predict quiz arrives open, teacher check quiz collapses behind Check your understanding", () => {
    const predictQuiz: QuizCardPayload = {
      kind: "quiz",
      id: "quiz-1",
      role: "predict",
      nodeId: "chain-rule",
      question: "What happens to the derivative of f(g(x)) when g(x) doubles its slope?",
      options: [
        { label: "It doubles", value: "doubles" },
        { label: "It stays constant", value: "constant" },
      ],
      explanation: "By the chain rule, f'(g(x)) * g'(x) scales linearly with g'(x).",
      correctAnswer: "doubles",
    };

    const predictHtml = renderToStaticMarkup(
      React.createElement(QuizPredictCheckCard, { card: predictQuiz })
    );
    assert.ok(predictHtml.includes('data-testid="teaching-question-card"'));
    assert.ok(!predictHtml.includes("Check your understanding"));
    assert.ok(predictHtml.includes("It doubles"));
    assert.ok(predictHtml.includes("I don&#x27;t know"));
    for (const stop of [0, 30, 50, 70, 90, 100]) {
      assert.ok(predictHtml.includes(`data-testid="confidence-stop-${stop}"`));
    }
    // Committed explanation stays hidden before submission.
    assert.ok(!predictHtml.includes("scales linearly"));

    const checkQuiz: QuizCardPayload = {
      ...predictQuiz,
      id: "quiz-2",
      role: "check",
    };

    const checkHtml = renderToStaticMarkup(
      React.createElement(QuizPredictCheckCard, { card: checkQuiz })
    );
    assert.ok(checkHtml.includes('data-testid="teaching-question-card-collapsed"'));
    assert.ok(checkHtml.includes("Check your understanding"));
    assert.ok(!checkHtml.includes("It doubles"));
  });

  it("renders probe open and reveals explain committed answer only after submission", () => {
    const probeCard: QuizCardPayload = {
      kind: "probe",
      id: "probe-1",
      question: "Which structure enforces LIFO order?",
      options: [
        { label: "Stack", value: "stack" },
        { label: "Queue", value: "queue" },
      ],
      explanation: "Stacks push and pop from the top.",
      correctAnswer: "stack",
    };
    const probeHtml = renderToStaticMarkup(
      React.createElement(QuizPredictCheckCard, { card: probeCard })
    );
    assert.ok(probeHtml.includes('data-testid="teaching-question-card"'));
    assert.ok(probeHtml.includes("Stack"));

    const explainCard: ExplainCardPayload = {
      kind: "explain",
      id: "exp-1",
      role: "predict",
      nodeId: "backprop",
      question: "Explain why reverse-mode autodiff is preferred for scalar losses.",
      correctAnswer: "One backward pass computes gradients with respect to all parameters.",
    };
    const openExplainHtml = renderToStaticMarkup(
      React.createElement(QuizPredictCheckCard, { card: explainCard })
    );
    assert.ok(openExplainHtml.includes('data-testid="teaching-explain-textarea"'));
    assert.ok(!openExplainHtml.includes("One backward pass computes gradients"));

    const { correctAnswer, ...learnerExplainCard } = explainCard;
    const awaitingHtml = renderToStaticMarkup(
      React.createElement(QuizPredictCheckCard, {
        card: learnerExplainCard,
        initialSubmitted: true,
      })
    );
    assert.ok(awaitingHtml.includes('data-testid="teaching-question-feedback"'));
    assert.ok(awaitingHtml.includes("Answer sent."));

    const submittedExplainHtml = renderToStaticMarkup(
      React.createElement(QuizPredictCheckCard, {
        card: learnerExplainCard,
        initialSubmitted: true,
        reveal: { correctAnswer },
      })
    );
    assert.ok(submittedExplainHtml.includes('data-testid="teaching-question-feedback"'));
    assert.ok(submittedExplainHtml.includes("One backward pass computes gradients"));
  });

  it("PracticeProblemCard displays statement, demand mode, and targets while hiding modelSolution", () => {
    const problemCard: ProblemCardPayload = {
      kind: "problem",
      id: "prob-1",
      statement: "Differentiate h(x) = sin(3x^2) with respect to x.",
      mode: "composition",
      target: ["chain-rule", "trig-derivatives"],
    };

    const html = renderToStaticMarkup(
      React.createElement(PracticeProblemCard, { card: problemCard })
    );
    assert.ok(html.includes('data-testid="practice-problem-card"'));
    assert.ok(html.includes("Composition"));
    assert.ok(html.includes("Differentiate h(x) = sin(3x^2)"));
    assert.ok(html.includes("chain-rule"));
    assert.ok(html.includes("trig-derivatives"));
    assert.ok(!html.includes("Committed Model Solution"));
  });

  it("ConcludeSolutionCard reveals committed modelSolution verbatim and renders Next Problem CTA", () => {
    const concludeCard: ConcludeCardPayload = {
      kind: "conclude",
      id: "prob-1",
      outcome: "solvedWithHints",
      verdict: "Correct outer derivative; needed a cue for the inner 6x factor.",
      rung: "R3",
      missClass: "cue",
      retest: true,
      modelSolution: "h'(x) = cos(3x^2) * 6x = 6x cos(3x^2).",
      statement: "Differentiate h(x) = sin(3x^2) with respect to x.",
      paused: true,
    };

    const html = renderToStaticMarkup(
      React.createElement(ConcludeSolutionCard, { card: concludeCard })
    );
    assert.ok(html.includes('data-testid="practice-conclude-card"'));
    assert.ok(html.includes("Solved with hints"));
    assert.ok(html.includes("R3"));
    assert.ok(html.includes("Miss: cue"));
    assert.ok(html.includes("Retest queued"));
    assert.ok(html.includes("h&#x27;(x) = cos(3x^2) * 6x = 6x cos(3x^2)."));
    assert.ok(html.includes('data-testid="practice-next-problem-cta"'));
    assert.ok(html.includes("Next Problem"));
  });
});
