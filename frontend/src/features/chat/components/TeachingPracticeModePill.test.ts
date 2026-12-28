import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildSlashCommands, filterSlashCommands } from "./composerAutocomplete";
import { TeachingPracticeModePill } from "./TeachingPracticeModePill";

describe("TeachingPracticeModePill & slash command autocomplete", () => {
  it("exposes /teaching, /practice, and /flashcards in buildSlashCommands and filters them accurately", () => {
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

    const teachingMatches = filterSlashCommands(commands, "teach");
    assert.equal(teachingMatches[0]?.id, "teaching");
    assert.equal(teachingMatches[0]?.command, "/teaching");

    const practiceMatches = filterSlashCommands(commands, "pract");
    assert.equal(practiceMatches[0]?.id, "practice");
    assert.equal(practiceMatches[0]?.command, "/practice");

    const flashcardsMatches = filterSlashCommands(commands, "flash");
    assert.equal(flashcardsMatches[0]?.id, "flashcards");
    assert.equal(flashcardsMatches[0]?.command, "/flashcards");

    const codingMatches = filterSlashCommands(commands, "cod");
    assert.equal(codingMatches[0]?.id, "coding");
    assert.equal(codingMatches[0]?.command, "/coding");

    const notesMatches = filterSlashCommands(commands, "not");
    assert.equal(notesMatches[0]?.id, "notes");
    assert.equal(notesMatches[0]?.command, "/notes");
  });

  it("renders null in default mode", () => {
    const html = renderToStaticMarkup(
      React.createElement(TeachingPracticeModePill, {
        metadata: { mode: "default" },
      })
    );
    assert.equal(html, "");
  });

  it("renders Teaching · Prober and Teaching · Teacher pills", () => {
    const proberHtml = renderToStaticMarkup(
      React.createElement(TeachingPracticeModePill, {
        metadata: { mode: "teaching", phase: "prober" },
        onExit: () => undefined,
      })
    );
    assert.ok(proberHtml.includes("Teaching · Prober"));
    assert.ok(proberHtml.includes('data-testid="teaching-practice-mode-exit"'));

    const teacherHtml = renderToStaticMarkup(
      React.createElement(TeachingPracticeModePill, {
        metadata: { mode: "teaching", phase: "teacher" },
      })
    );
    assert.ok(teacherHtml.includes("Teaching · Teacher"));
    assert.ok(!teacherHtml.includes('data-testid="teaching-practice-mode-exit"'));
  });

  it("renders Practice pill and optional Paused — Next Problem badge", () => {
    const activePracticeHtml = renderToStaticMarkup(
      React.createElement(TeachingPracticeModePill, {
        metadata: { mode: "practice", activeProblemId: "prob-1", concludePaused: false },
      })
    );
    assert.ok(activePracticeHtml.includes("Practice"));
    assert.ok(!activePracticeHtml.includes("Paused — Next Problem"));

    const pausedPracticeHtml = renderToStaticMarkup(
      React.createElement(TeachingPracticeModePill, {
        metadata: { mode: "practice", concludePaused: true },
        onExit: () => undefined,
      })
    );
    assert.ok(pausedPracticeHtml.includes("Practice"));
    assert.ok(pausedPracticeHtml.includes("Paused — Next Problem"));
  });

  it("renders Flashcards pill with optional due count badge and exit control", () => {
    const flashcardsHtml = renderToStaticMarkup(
      React.createElement(TeachingPracticeModePill, {
        metadata: {
          mode: "flashcards",
          deckId: "deck-1",
          deckTitle: "ACID Transactions",
          dueCount: 4,
          totalCards: 12,
        },
        onExit: () => undefined,
      })
    );
    assert.ok(flashcardsHtml.includes("Flashcards"));
    assert.ok(flashcardsHtml.includes('data-mode="flashcards"'));
    assert.ok(flashcardsHtml.includes('data-testid="flashcards-due-badge"'));
    assert.ok(flashcardsHtml.includes("4 due"));
    assert.ok(flashcardsHtml.includes('data-testid="teaching-practice-mode-exit"'));
  });

  it("renders Coding pill without dead language pill and with inline test status metadata", () => {
    const codingHtml = renderToStaticMarkup(
      React.createElement(TeachingPracticeModePill, {
        metadata: {
          mode: "coding",
          activeChallengeId: "ch-1",
          language: "typescript",
          passedCount: 2,
          totalCount: 3,
        },
        onExit: () => undefined,
      })
    );
    assert.ok(codingHtml.includes("Coding"));
    assert.ok(codingHtml.includes('data-mode="coding"'));
    assert.ok(!codingHtml.includes('data-testid="coding-language-badge"'));
    assert.ok(!codingHtml.includes("typescript"));
    assert.ok(codingHtml.includes('data-testid="coding-progress-badge"'));
    assert.ok(codingHtml.includes("2/3 tests"));
    assert.ok(codingHtml.includes('data-testid="teaching-practice-mode-exit"'));
  });

  it("renders Notes pill with section and highlight count badges and exit control", () => {
    const notesHtml = renderToStaticMarkup(
      React.createElement(TeachingPracticeModePill, {
        metadata: {
          mode: "notes",
          activeNoteId: "note-1",
          title: "Raft Consensus",
          sectionCount: 3,
          highlightCount: 2,
        },
        onExit: () => undefined,
      })
    );
    assert.ok(notesHtml.includes("Notes"));
    assert.ok(notesHtml.includes('data-mode="notes"'));
    assert.ok(notesHtml.includes('data-testid="notes-sections-badge"'));
    assert.ok(notesHtml.includes("3 sections"));
    assert.ok(notesHtml.includes('data-testid="notes-highlights-badge"'));
    assert.ok(notesHtml.includes("2 highlights"));
    assert.ok(notesHtml.includes('data-testid="teaching-practice-mode-exit"'));
  });

  it("offers Next problem after a practice conclusion", () => {
    const metadata = { mode: "practice" as const, concludePaused: true };
    const withAction = renderToStaticMarkup(
      React.createElement(TeachingPracticeModePill, { metadata, onNextProblem: () => undefined })
    );
    assert.ok(withAction.includes('data-testid="next-problem-button"'));
    const withoutAction = renderToStaticMarkup(
      React.createElement(TeachingPracticeModePill, { metadata })
    );
    assert.ok(withoutAction.includes('data-testid="practice-paused-badge"'));
  });
});
