import React from "react";
import { createRoot } from "react-dom/client";
import "@xyflow/react/dist/style.css";
import { AssistantResponse } from "./components/AssistantResponse";
import { ArtifactContentView } from "../artifacts/publicApi";
import { initializeColorTheme } from "../../app/theme/colorTheme";
import "../../index.css";

const COMPACT_FLOWCHART_RESPONSE = `Here is the request validation flow (compact single-line Mermaid fence with decision branches and long labels):

\`\`\`mermaid flowchart TD; Start["User submits diagram or chart request"] --> Check{"Is schema and semantic validation passing?"}; Check -->|Yes| Render["Render verified visual in Sara chat"]; Check -->|No| Repair["Run bounded repair with diagnostics"]; Repair --> Retry{"Valid after retry?"}; Retry -->|Yes| Render; Retry -->|No| Notice["Show honest failure notice"]\`\`\``;

const SEQUENCE_RESPONSE = `Sequence diagram:

\`\`\`mermaid
sequenceDiagram
  participant User
  participant API as Sara Backend
  participant Validator as Visual Validator
  User->>API: Request architecture diagram
  API->>Validator: Validate syntax and semantics
  Validator-->>API: Verified Mermaid block
  API-->>User: Stream final response
\`\`\``;

const STATE_DIAGRAM_RESPONSE = `State diagram:

\`\`\`mermaid
stateDiagram-v2
  [*] --> Streaming
  Streaming --> Validating: Stream complete
  Validating --> Rendered: Valid SVG
  Validating --> Repairing: Invalid output
  Repairing --> Rendered: Repaired
  Repairing --> FailedNotice: Max retries reached
\`\`\``;

const CLASS_DIAGRAM_RESPONSE = `Class diagram:

\`\`\`mermaid
classDiagram
  class VisualValidator {
    +validate(source)
    +sanitize(svg)
  }
  class DiagramRenderer {
    +render(chart)
    +checkContrast()
  }
  VisualValidator --> DiagramRenderer : feeds verified source
\`\`\``;

const COMPOSITE_AND_CHART_RESPONSE = `\`\`\`sara-ui:composite
{
  "type": "composite",
  "title": "Read-Through Cache Architecture",
  "subtitle": "Multi-block presentation combining prose, structured diagram, and measured latency chart",
  "blocks": [
    {
      "kind": "text",
      "title": "How it works",
      "body": "Application servers check Redis first and fall back to Postgres on a cache miss."
    },
    {
      "kind": "diagram",
      "title": "Request Path",
      "direction": "LR",
      "nodes": [
        { "id": "client", "title": "Web Client", "detail": "Browser request" },
        { "id": "api", "title": "API Service", "detail": "Checks cache key" },
        { "id": "redis", "title": "Redis Cache", "detail": "2 ms median" },
        { "id": "db", "title": "Postgres DB", "detail": "48 ms median" }
      ],
      "edges": [
        { "from": "client", "to": "api", "label": "HTTPS" },
        { "from": "api", "to": "redis", "label": "lookup" },
        { "from": "redis", "to": "db", "label": "cache miss" }
      ]
    },
    {
      "kind": "chart",
      "chart": {
        "type": "chart",
        "chartType": "bar",
        "title": "Measured Median Latency (ms)",
        "xAxisLabels": ["Redis Hit", "Postgres Miss"],
        "series": [{ "label": "Latency (ms)", "values": [2, 48] }]
      }
    }
  ]
}
\`\`\``;

const TRUNCATED_AND_INVALID_RESPONSE = `Truncated diagram block:

\`\`\`mermaid
flowchart LR
  Client --> Gateway
  Gateway -->`;

const PERSISTED_ARTIFACT_MD = `# Saved Architecture Artifact

Persisted visual artifact reopened from storage:

\`\`\`mermaid
flowchart LR
  Browser["Student Browser"] -->|HTTPS| Gateway["API Gateway"]
  Gateway -->|Query| DB[("Course Database")]
\`\`\``;

const UNSAFE_HTML_ARTIFACT = `<section style="padding:12px"><h2>Sanitized HTML Preview</h2><p>Static content renders safely.</p><script>document.body.dataset.xssExecuted='true'</script><img src="x" onerror="document.body.dataset.onerrorExecuted='true'" /></section>`;

const FLOWCHART_ALIAS_WITH_INIT_AND_APOSTROPHES = `\`\`\`flowchart LR
%%{init: {'flowchart': {'htmlLabels': true}}}%%
  A[User's Request] --> B[Parse (JSON)]
  B --> C{Count > 0}
  C -->|Yes| D[Save Record]
\`\`\``;

const TILDE_MERMAID_RESPONSE = `~~~mermaid
flowchart LR
  Client["Client App"] --> Cache["Redis Cache"]
~~~`;

const JSON_DIAGRAM_ALIAS_RESPONSE = `\`\`\`json
{
  "title": "Alias JSON Flowchart",
  "nodes": [
    { "id": "start", "label": "User Input", "description": "Form submit" },
    { "id": "end", "label": "Saved State", "description": "Persisted" }
  ],
  "edges": [
    { "source": "start", "target": "end", "text": "validate" }
  ]
}
\`\`\``;

const VisualPipelinePreview: React.FC = () => (
  <main className="mx-auto max-w-4xl space-y-8 bg-[var(--surface-base)] px-4 py-6 text-[var(--text-strong)] sm:px-8">
    <header className="border-b border-[var(--border-weak)] pb-4">
      <h1 className="font-serif text-2xl font-normal">
        Sara Visual Pipeline End-to-End Verification
      </h1>
      <p className="mt-1 text-sm text-[var(--text-weak)]">
        Exercises compact Mermaid flowcharts, sequence/state diagrams, composite presentations with
        diagrams &amp; charts, truncated error states, persisted visual artifacts, and sanitized
        HTML previews.
      </p>
    </header>

    <section
      data-testid="case-compact-flowchart"
      className="rounded-2xl border border-[var(--border-weak)] p-4"
    >
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        1. Compact Mermaid Flowchart (Decision Branches &amp; Long Labels)
      </h2>
      <AssistantResponse content={COMPACT_FLOWCHART_RESPONSE} isStreaming={false} />
    </section>

    <section
      data-testid="case-sequence-diagram"
      className="rounded-2xl border border-[var(--border-weak)] p-4"
    >
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        2a. Sequence Diagram
      </h2>
      <AssistantResponse content={SEQUENCE_RESPONSE} isStreaming={false} />
    </section>

    <section
      data-testid="case-state-diagram"
      className="rounded-2xl border border-[var(--border-weak)] p-4"
    >
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        2b. State Diagram (stateDiagram-v2)
      </h2>
      <AssistantResponse content={STATE_DIAGRAM_RESPONSE} isStreaming={false} />
    </section>

    <section
      data-testid="case-class-diagram"
      className="rounded-2xl border border-[var(--border-weak)] p-4"
    >
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        2c. Class Diagram (classDiagram)
      </h2>
      <AssistantResponse content={CLASS_DIAGRAM_RESPONSE} isStreaming={false} />
    </section>

    <section
      data-testid="case-composite-chart"
      className="rounded-2xl border border-[var(--border-weak)] p-4"
    >
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        3. Composite Presentation (Text + Structured Diagram + Chart)
      </h2>
      <AssistantResponse content={COMPOSITE_AND_CHART_RESPONSE} isStreaming={false} />
    </section>

    <section
      data-testid="case-truncated-error"
      className="rounded-2xl border border-[var(--border-weak)] p-4"
    >
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        4. Truncated Stream Error State
      </h2>
      <AssistantResponse content={TRUNCATED_AND_INVALID_RESPONSE} isStreaming={false} />
    </section>

    <section
      data-testid="case-persisted-artifact"
      className="rounded-2xl border border-[var(--border-weak)] p-4"
    >
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        5. Reopened Persisted Visual Artifact
      </h2>
      <ArtifactContentView
        category="Documents"
        content={PERSISTED_ARTIFACT_MD}
        language="markdown"
      />
    </section>

    <section
      data-testid="case-sanitized-html"
      className="rounded-2xl border border-[var(--border-weak)] p-4"
    >
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        6. Sanitized Static HTML Artifact Preview
      </h2>
      <ArtifactContentView category="Code" content={UNSAFE_HTML_ARTIFACT} language="html" />
    </section>

    <section
      data-testid="case-flowchart-alias"
      className="rounded-2xl border border-[var(--border-weak)] p-4"
    >
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        7. Flowchart Fence Alias with init(htmlLabels) &amp; Apostrophes
      </h2>
      <AssistantResponse content={FLOWCHART_ALIAS_WITH_INIT_AND_APOSTROPHES} isStreaming={false} />
    </section>

    <section
      data-testid="case-tilde-mermaid"
      className="rounded-2xl border border-[var(--border-weak)] p-4"
    >
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        8. Tilde-Fenced Mermaid Flowchart
      </h2>
      <AssistantResponse content={TILDE_MERMAID_RESPONSE} isStreaming={false} />
    </section>

    <section
      data-testid="case-json-diagram-alias"
      className="rounded-2xl border border-[var(--border-weak)] p-4"
    >
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        9. JSON Diagram with label/source/target Aliases
      </h2>
      <AssistantResponse content={JSON_DIAGRAM_ALIAS_RESPONSE} isStreaming={false} />
    </section>
  </main>
);

// The theme comes from the browser's storage, as in the app.
initializeColorTheme();
const root = createRoot(document.getElementById("root")!);
root.render(<VisualPipelinePreview />);
