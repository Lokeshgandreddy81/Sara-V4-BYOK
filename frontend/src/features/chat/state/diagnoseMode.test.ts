import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { TeachingPracticeMetadata } from "@charan-interiors/contracts";
import type { ChatMessage } from "../components/chatTypes";
import { buildSlashCommands, filterSlashCommands } from "../components/composerAutocomplete";
import { parseDirectSubmitSlashCommand } from "../components/slashCommandDirectives";
import { TeachingPracticeModePill } from "../components/TeachingPracticeModePill";
import { QuizPredictCheckCard, ReadinessVerdictCard } from "../components/teaching-practice";
import {
  isTeachingPracticeChatMode,
  latestStickyChatMode,
  parseChatModeMetadata,
  resolveOutgoingChatMode,
} from "./modeMetadata";
import { introducesReadinessVerdict, toQuestionAnswerSubmission } from "./teachingPracticeMessage";

const assistant = (id: string, teachingPractice?: TeachingPracticeMetadata): ChatMessage => ({
  id,
  role: "assistant",
  content: "reply",
  ...(teachingPractice ? { teachingPractice } : {}),
});

const probeCard = {
  kind: "probe" as const,
  id: "probe-1",
  question: "What does an effect with an empty dependency array do?",
  options: [
    { label: "Runs after every render", value: "every" },
    { label: "Runs once after the first render", value: "once" },
  ],
};

const anchor = {
  roadmapId: "react",
  roadmapTitle: "React",
  nodeId: "hooks",
  nodeTitle: "Hooks",
  stageContext: "Core concepts",
  nextNodeTitles: ["Custom hooks"],
};

const verdict = {
  verified: ["JavaScript closures"],
  gap: "Effect dependency arrays",
  nextStep: "Start with how React compares dependencies between renders.",
};

const diagnosing: TeachingPracticeMetadata = {
  mode: "diagnose",
  topic: "React hooks",
  openQuestion: probeCard,
  diagnostic: { anchor, asked: 1, answered: 0, maxQuestions: 3 },
};

const afterVerdict: TeachingPracticeMetadata = {
  mode: "teaching",
  phase: "teacher",
  diagnostic: { anchor, asked: 2, answered: 2, maxQuestions: 3, verdict },
};

describe("/diagnose command", () => {
  it("is offered by the composer autocomplete", () => {
    const commands = buildSlashCommands({
      hasNewChat: true,
      hasToggleTemp: true,
      isTemporaryChat: false,
      hasCompact: true,
      canCompact: true,
      hasOpenFiles: true,
      hasOpenSkills: true,
      hasOpenProjects: true,
      hasOpenProviders: true,
      hasOpenPlugins: true,
      hasOpenBenchmarks: true,
      hasDraftContent: false,
    });
    assert.equal(filterSlashCommands(commands, "diag")[0]?.command, "/diagnose");
    assert.equal(filterSlashCommands(commands, "readiness")[0]?.id, "diagnose");
  });

  it("is sent verbatim on direct submit so the server parses it", () => {
    assert.equal(parseDirectSubmitSlashCommand("/diagnose React hooks"), null);
    assert.equal(parseDirectSubmitSlashCommand("/diagnose"), null);
    // A typed slash command chooses its own mode, even mid-lesson.
    assert.equal(
      resolveOutgoingChatMode({
        text: "/diagnose React hooks",
        currentMode: "teaching",
        leaving: false,
      }),
      undefined
    );
  });
});

describe("/diagnose mode metadata", () => {
  it("round-trips through a done event and stays sticky until the verdict hands off", () => {
    const parsed = parseChatModeMetadata({ teachingPractice: diagnosing });
    assert.deepEqual(parsed.teachingPractice, diagnosing);

    const messages = [assistant("a1", parsed.teachingPractice)];
    assert.equal(latestStickyChatMode(messages).mode, "diagnose");
    assert.equal(
      resolveOutgoingChatMode({ text: "My answer: B", currentMode: "diagnose", leaving: false }),
      "diagnose"
    );
    assert.equal(
      latestStickyChatMode([...messages, assistant("a2", afterVerdict)]).mode,
      "teaching"
    );
    assert.equal(isTeachingPracticeChatMode("diagnose"), true);
    assert.equal(isTeachingPracticeChatMode("flashcards"), false);
  });

  it("drops metadata that carries an answer key", () => {
    const leaked = parseChatModeMetadata({
      teachingPractice: {
        ...diagnosing,
        openQuestion: { ...probeCard, correctAnswer: "once", explanation: "why" },
      },
    });
    assert.equal(leaked.teachingPractice, undefined);
  });

  it("submits the diagnose question card like any server-graded question", () => {
    const html = renderToStaticMarkup(
      React.createElement(QuizPredictCheckCard, { card: probeCard })
    );
    assert.ok(html.includes('data-testid="teaching-question-card"'));
    assert.ok(html.includes("Runs once after the first render"));
    assert.deepEqual(
      toQuestionAnswerSubmission({
        card: probeCard,
        selectedValues: ["once"],
        confidence: 70,
        dontKnow: false,
      }),
      { questionId: "probe-1", kind: "probe", values: ["once"], confidence: 70 }
    );
  });
});

describe("/diagnose UI", () => {
  it("shows a Diagnose pill with answered checks", () => {
    const html = renderToStaticMarkup(
      React.createElement(TeachingPracticeModePill, { metadata: diagnosing, onExit: () => {} })
    );
    assert.ok(html.includes('data-mode="diagnose"'));
    assert.ok(html.includes(">Diagnose<"));
    assert.ok(html.includes("0/3 checks"));
    assert.ok(html.includes('aria-label="Exit Diagnose mode"'));
  });

  it("renders the readiness verdict with the roadmap anchor", () => {
    const html = renderToStaticMarkup(
      React.createElement(ReadinessVerdictCard, { verdict, anchor, answered: 2 })
    );
    assert.ok(html.includes("Readiness verdict"));
    assert.ok(html.includes("JavaScript closures"));
    assert.ok(html.includes("Effect dependency arrays"));
    assert.ok(html.includes("React · Hooks · Core concepts"));
    assert.ok(html.includes("Unlocks next: Custom hooks"));
    assert.ok(html.includes("2 checks"));
  });

  it("shows the verdict card once, on the reply that made it", () => {
    const messages: ChatMessage[] = [
      assistant("a1", diagnosing),
      { id: "u1", role: "user", content: "My answer: B" },
      assistant("a2", afterVerdict),
      { id: "u2", role: "user", content: "ok" },
      assistant("a3", { ...afterVerdict, currentPlanNodeId: "gap" }),
    ];
    assert.equal(introducesReadinessVerdict(messages, 0), false);
    assert.equal(introducesReadinessVerdict(messages, 2), true);
    assert.equal(introducesReadinessVerdict(messages, 4), false);
  });
});
