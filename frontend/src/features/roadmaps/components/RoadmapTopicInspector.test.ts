import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("katex/dist/katex.min.css")) {
      return { format: "module", source: "export default {};", shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { RoadmapTopicInspector } = await import("./RoadmapTopicInspector.js");

test("RoadmapTopicInspector removes notes and proof-of-work and renders topic overview + Free Resources", () => {
  const markup = renderToStaticMarkup(
    createElement(RoadmapTopicInspector, {
      roadmapTitle: "Backend",
      roadmapId: "backend",
      status: "in_progress",
      topic: {
        id: "postgresql",
        title: "PostgreSQL",
        sectionTitle: "Relational Databases",
        stageTitle: "Relational Databases",
        kind: "topic",
        linkedRoadmapId: "postgresql",
      },
      nodeGuide: {
        description:
          "PostgreSQL is an advanced, open-source relational database known for strict ACID compliance and rich indexing.",
        resources: [
          {
            kind: "official",
            title: "PostgreSQL Official Documentation",
            url: "https://www.postgresql.org/docs/current/",
          },
          {
            kind: "article",
            title: "Use The Index, Luke — SQL Indexing Guide",
            url: "https://use-the-index-luke.com/",
          },
        ],
      },
      onChangeStatus: () => undefined,
      onOpenLinkedRoadmap: () => undefined,
      onClose: () => undefined,
    })
  );

  // Notes and Proof of work must be removed
  assert.doesNotMatch(markup, /Your notes/);
  assert.doesNotMatch(markup, /roadmap-topic-note-input/);
  assert.doesNotMatch(markup, /Proof of work/);
  assert.doesNotMatch(markup, /roadmap-topic-proof-input/);

  // The Ask Sara block was removed on purpose (f7ef83ee); overview + Free Resources render
  assert.doesNotMatch(markup, /data-testid="roadmap-topic-tutor"/);
  assert.match(markup, /data-testid="roadmap-topic-overview"/);
  assert.match(markup, /strict ACID compliance and rich indexing/);
  assert.match(markup, /data-testid="roadmap-free-resources"/);
  assert.match(markup, />Free Resources</);
  assert.match(markup, />Roadmap</);
  assert.match(markup, /Visit Dedicated PostgreSQL Roadmap/);
  assert.match(markup, />Official</);
  assert.match(markup, /PostgreSQL Official Documentation/);
  assert.match(markup, />Article</);
  assert.match(markup, /Use The Index, Luke/);
});
