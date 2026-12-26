import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import type { ComparisonTablePayload } from "@charan-interiors/contracts";
import { ChatMessages } from "./components/ChatMessages.js";
import type { ChatMessage } from "./components/chatTypes.js";
import {
  fromAssistantUiMessage,
  toAssistantUiMessage,
} from "./components/assistantUiMessageAdapter.js";
import { initializeColorTheme } from "../../app/theme/colorTheme.js";
import "../../index.css";
import "@xyflow/react/dist/style.css";

initializeColorTheme();

const payload: ComparisonTablePayload = {
  type: "comparison_table",
  title: "Course choice",
  columns: [{ key: "price", header: "Price" }],
  rows: [
    { criterion: "Alpha", price: 20 },
    { criterion: "Beta", price: 30 },
  ],
  criteria: [{ id: "price", name: "Price", weight: 5, direction: "lower" }],
  cells: [
    { optionId: "Alpha", criterionId: "price", value: 20, score: 8 },
    { optionId: "Beta", criterionId: "price", value: 30, score: 5 },
  ],
  evidence: [],
};

const validContent = `A useful comparison follows.\n\n\`\`\`sara-ui:table\n${JSON.stringify(payload)}\n\`\`\`\n\nCheck the figures before deciding.`;
const comparisonMarkdownContent = `For daily commuting, a balanced pick depends on how you weigh sound, comfort, and battery life.\n\n## Head-to-head comparison\n\n| Model | Sound quality | Comfort & ergonomics | Battery life & power |\n|---|---|---|---|\n| Sony WH-1000XM5 | Dynamic tuning with clear detail and flexible EQ. | Lightweight fit with soft ear cushions for long rides. | Around 30 hours with noise cancellation enabled. |\n| Bose QuietComfort Ultra | Immersive spatial audio with a full, bass-forward sound. | Plush padding and even weight distribution. | Around 24 hours with noise cancellation enabled. |\n| Sennheiser Momentum 4 | Detailed sound with a warm, natural balance. | Generous padding, though the frame feels heavier. | Around 60 hours for longer trips between charges. |\n\nThe best choice depends on your priorities and fit; use the figures as a starting point.`;
const invalidContent =
  'The answer text remains visible.\n\n```sara-ui:table\n{"type":"comparison_table","rows":[]}\n```\n\nThis conclusion needs more data.';
const compositeContent = `Intro text stays with Sara's visual answer.

\`\`\`sara-ui:composite
${JSON.stringify({
  type: "composite",
  title: "How an async request completes",
  subtitle: "A short, readable walkthrough",
  blocks: [
    { kind: "text", title: "The idea", body: "Waiting does not block the JavaScript thread." },
    {
      kind: "callout",
      tone: "insight",
      body: "The event loop resumes work when its result is ready.",
    },
    {
      kind: "steps",
      title: "The sequence",
      steps: [
        { title: "Start", body: "Send the request." },
        { title: "Wait", body: "Keep handling other work." },
        { title: "Resume", body: "Handle the result." },
      ],
    },
    {
      kind: "diagram",
      title: "Request flow",
      direction: "LR",
      nodes: [
        { id: "send", title: "Send request", detail: "The browser starts the call." },
        { id: "wait", title: "Wait for response", detail: "Other work can continue." },
        { id: "resume", title: "Handle result", detail: "The promise settles." },
      ],
      edges: [
        { from: "send", to: "wait", label: "network call" },
        { from: "wait", to: "resume", label: "response arrives" },
      ],
    },
  ],
})}
\`\`\`

Closing text remains visible.`;
const assumptionTestContent = `Here is a small way to check the uncertain claim before treating it as true.

\`\`\`sara-ui:composite
${JSON.stringify({
  type: "composite",
  title: "Test the onboarding assumption",
  blocks: [
    {
      kind: "assumption_test",
      title: "Check whether a shorter setup helps",
      assumption:
        "New users finish setup more often when the first session takes under five minutes.",
      basis: "The current chat says several users leave during setup, but does not identify why.",
      experiment:
        "Offer a shortened setup flow to a small group of new users and compare completion.",
      timebox: "One week or 20 new users",
      observation:
        "Record eligible visits, setup completion, elapsed time, and any support request.",
      steps: [
        {
          id: "define",
          title: "Define the group",
          body: "Include the next 20 first-time users and use the same eligibility rule.",
        },
        {
          id: "offer",
          title: "Offer the shorter flow",
          body: "Show the shortened setup to each eligible user during the test window.",
        },
        {
          id: "review",
          title: "Review the record",
          body: "Compare completion and time with the prior four-week baseline.",
        },
      ],
      successCriteria: ["At least 16 of 20 eligible users complete setup."],
      contraryEvidence: [
        "Fewer than 12 of 20 complete, or completion does not improve over baseline.",
      ],
      guardrails: ["Do not remove required consent or security steps."],
      nextDecision:
        "If the success criterion is met without a guardrail breach, consider a broader pilot; otherwise inspect where users still leave.",
    },
  ],
})}
\`\`\`

The experiment is a proposal; no test has been run.`;
const openUiContent = `A concise explanation stays readable around the visual.

\`\`\`openui
root = Presentation("How photosynthesis stores energy", "A short, grounded explanation", [process, takeaway])
process = Text("The process", "Plants use light to convert water and carbon dioxide into sugars and oxygen.")
takeaway = Callout("insight", "Why it matters", "The stored chemical energy supports growth and food webs.")
\`\`\`

The closing note remains in Sara's chat.`;
const rippleContent = `Try changing either value; the calculation stays local to this chat.

\`\`\`ripple
${JSON.stringify({
  version: "1.0",
  state: { price: 120, discount: 15 },
  ui: {
    type: "SaraCalculator",
    props: {
      title: "Discount calculator",
      summary: "Adjust the price and discount to explore the result.",
      resultLabel: "Discount amount",
      expression: "state.price * state.discount / 100",
      inputs: [
        { id: "price", label: "Price", min: 0, max: 100_000, step: 1 },
        { id: "discount", label: "Discount (%)", min: 0, max: 100, step: 0.5 },
      ],
    },
  },
})}
\`\`\`

The displayed amount is calculated from your current inputs.`;
const projectPlanningContent = `Adjust effort and weekly capacity to explore a simple timeline estimate.

\`\`\`ripple
${JSON.stringify({
  version: "1.0",
  state: { effort: 40, capacity: 10 },
  ui: {
    type: "SaraCalculator",
    props: {
      title: "Project timeline and capacity",
      summary: "Estimated duration is total effort divided by team capacity per week.",
      assumptions: [
        "Effort is measured in person-days.",
        "Team capacity stays steady each week.",
        "Work is treated as sequential; dependencies and calendar time are not modeled.",
      ],
      resultLabel: "Estimated duration (weeks)",
      expression: "state.effort / state.capacity",
      inputs: [
        {
          id: "effort",
          label: "Estimated effort (person-days)",
          min: 10,
          max: 200,
          step: 10,
          control: "slider",
        },
        {
          id: "capacity",
          label: "Team capacity (person-days per week)",
          min: 1,
          max: 40,
          step: 1,
          control: "slider",
        },
      ],
    },
  },
})}
\`\`\`

Use this ratio as a planning estimate, not a delivery commitment.`;
const a2uiContent = `A short introduction stays readable.

\`\`\`a2ui
${[
  JSON.stringify({
    version: "v0.9.1",
    createSurface: { surfaceId: "request_flow", catalogId: "tosara.in:intelligent-ui:v0.9.1" },
  }),
  JSON.stringify({
    version: "v0.9.1",
    updateComponents: {
      surfaceId: "request_flow",
      components: [
        {
          id: "root",
          component: "Presentation",
          title: "How a web request travels",
          subtitle: "A compact, connected explanation",
          children: ["send", "route", "response"],
        },
        {
          id: "send",
          component: "Steps",
          title: "1 · The browser sends",
          steps: [
            { title: "Build", body: "The browser creates an HTTP request." },
            { title: "Transmit", body: "It sends the request to the server." },
          ],
        },
        {
          id: "route",
          component: "Callout",
          tone: "insight",
          title: "At the server",
          body: "The app routes the request to the correct handler.",
        },
        {
          id: "response",
          component: "Text",
          title: "Back to the browser",
          text: "The server returns a response that the page can display.",
        },
      ],
    },
  }),
].join("\n")}
\`\`\`

The closing explanation stays beside the visual.`;
const invalidA2uiContent = `Intro remains.

\`\`\`a2ui
${[
  JSON.stringify({
    version: "v0.9.1",
    createSurface: { surfaceId: "unsafe", catalogId: "tosara.in:intelligent-ui:v0.9.1" },
  }),
  JSON.stringify({
    version: "v0.9.1",
    updateComponents: {
      surfaceId: "unsafe",
      components: [
        { id: "root", component: "Presentation", title: "Unsupported", children: ["widget"] },
        { id: "widget", component: "RemoteWidget", url: "https://example.invalid" },
      ],
    },
  }),
].join("\n")}
\`\`\`

Closing note remains.`;
const planContent = `Let's make this manageable.

\`\`\`sara-ui:composite
${JSON.stringify({
  type: "composite",
  title: "Prepare the launch",
  blocks: [
    {
      kind: "plan",
      title: "Launch checklist",
      steps: [
        { title: "Define the goal", body: "Write down the outcome and who it serves." },
        { title: "Review the work", body: "Check the result against the goal." },
      ],
    },
  ],
})}
\`\`\``;

const projectHealthContent = [
  "Here is a review of the details supplied so far.",
  "```sara-ui:composite",
  JSON.stringify({
    type: "composite",
    title: "Delivery readiness",
    blocks: [
      {
        kind: "project_health",
        title: "Project health check",
        overallSignal: "insufficient_information",
        summary:
          "One reported blocker and a possible handoff risk need review. The target date has not been confirmed.",
        milestones: [
          {
            id: "design",
            title: "Design approval",
            reportedStatus: "complete",
            targetDateText: "Week of 10 May",
            note: "Approval was reported complete.",
          },
          {
            id: "integration",
            title: "Partner integration",
            reportedStatus: "in_progress",
            targetDateText: "Week of 24 May",
            note: "Partner test access is still pending.",
          },
          {
            id: "launch",
            title: "Launch review",
            reportedStatus: "planned",
            note: "Date not supplied.",
          },
        ],
        blockers: [
          {
            id: "access",
            title: "Partner test access",
            basis: "The supplied update says the account has not been provisioned.",
          },
        ],
        potentialRisks: [
          {
            id: "handoff",
            title: "Integration handoff may slip",
            basis: "The integration owner is not identified in the supplied notes.",
            mitigation: "Confirm an owner and review the handoff date.",
            likelihood: "medium",
            impact: "high",
            urgency: "high",
          },
          {
            id: "access",
            title: "Partner access setup could take longer",
            basis: "Provisioning is still in progress according to the supplied update.",
            likelihood: "high",
            impact: "medium",
            urgency: "medium",
          },
          {
            id: "review",
            title: "Review feedback may need another pass",
            basis: "The review criteria are still being finalized.",
            likelihood: "medium",
            impact: "low",
            urgency: "low",
          },
          {
            id: "scope",
            title: "Late scope change",
            basis: "The update mentions a possible late request but gives no assessment.",
          },
        ],
        unknowns: ["Is the launch date fixed?", "Who owns the integration handoff?"],
      },
    ],
  }),
  "```",
  "This review uses reported details; it does not calculate schedule status.",
].join("\n\n");

const questionnaireContent = [
  "I can tailor the next step once I know your priority.",
  "```sara-ui:composite",
  JSON.stringify({
    type: "composite",
    title: "Choose a priority",
    blocks: [
      {
        kind: "questionnaire",
        question: "What matters most for your project?",
        description: "Choose one; I’ll use it to shape the recommendation.",
        choices: ["Lower cost", "Easier maintenance", "Room to scale"],
      },
    ],
  }),
  "```",
].join("\n");

const intelligenceActivityContent = [
  "Recent updates from this chat, in the order they were discussed.",
  "```sara-ui:composite",
  JSON.stringify({
    type: "composite",
    title: "Intelligence activity",
    blocks: [
      {
        kind: "intelligence_activity",
        title: "Recent intelligence",
        entries: [
          {
            id: "analysis-1",
            category: "analysis",
            summary:
              "Compared the two launch options using the costs and timing shared in the conversation.",
            dateText: "Nov 28",
          },
          {
            id: "assumption-1",
            category: "assumption_change",
            summary:
              "The delivery estimate changed after the team capacity assumption was revised from five to four people.",
            dateText: "Nov 29",
          },
          {
            id: "recommendation-1",
            category: "recommendation",
            summary: "Keep the smaller launch scope until partner access is confirmed.",
          },
          {
            id: "plan-change-1",
            category: "plan_change",
            summary: "The team revised the launch budget after confirming the supplier quote.",
            dateText: "Nov 30",
            change: {
              label: "Launch budget",
              before: "$24,000",
              after: "$27,500",
              reason: "The confirmed supplier quote was higher than the estimate.",
            },
          },
        ],
      },
    ],
  }),
  "```",
  "Dates appear only when they were included in the conversation context.",
].join("\n\n");

const dependencyExplorerContent = [
  "These links come from the plan provided in this chat.",
  "```sara-ui:composite",
  JSON.stringify({
    type: "composite",
    title: "Plan dependencies",
    blocks: [
      {
        kind: "dependency_explorer",
        title: "Decision and delivery dependencies",
        nodes: [
          { id: "scope", title: "Confirm project scope", type: "decision" },
          { id: "design", title: "Approve the design", type: "milestone" },
          { id: "build", title: "Complete implementation", type: "task" },
          { id: "review", title: "Run acceptance review", type: "milestone" },
        ],
        dependencies: [
          {
            prerequisiteId: "scope",
            dependentId: "design",
            reason: "The design review uses the agreed scope.",
          },
          {
            prerequisiteId: "design",
            dependentId: "build",
            reason: "Implementation starts after design approval.",
          },
          {
            prerequisiteId: "build",
            dependentId: "review",
            reason: "Acceptance review checks the completed implementation.",
          },
        ],
      },
    ],
  }),
  "```",
  "No dates or unlisted dependencies are inferred.",
].join("\n\n");

const constraintTrackerContent = [
  "Here are the limits stated for the launch plan.",
  "```sara-ui:composite",
  JSON.stringify({
    type: "composite",
    title: "Launch constraints",
    blocks: [
      {
        kind: "constraint_tracker",
        title: "Plan limits",
        constraints: [
          {
            id: "budget",
            title: "Launch budget",
            type: "budget",
            plannedAmount: 23000,
            maximumAmount: 20000,
            currency: "USD",
            basis: "The approved cap is $20,000.",
          },
          {
            id: "deadline",
            title: "Launch deadline",
            type: "deadline",
            plannedFinish: "2026-07-14",
            deadline: "2026-06-30",
            basis: "The launch brief sets June 30 as the latest finish.",
          },
          {
            id: "support",
            title: "Support coverage",
            type: "qualitative",
            status: "unknown",
            basis: "Coverage has not been confirmed.",
          },
        ],
      },
    ],
  }),
  "```",
].join("\n\n");

const riskScenarioContent = [
  "Compare the conditional impacts of this reported supplier risk.",
  "```sara-ui:composite",
  JSON.stringify({
    type: "composite",
    title: "Supplier delay scenarios",
    blocks: [
      {
        kind: "risk_scenario",
        title: "Supplier delivery delay",
        risk: {
          title: "Supplier misses the delivery window",
          basis: "The supplier has not confirmed the shipment date.",
          likelihood: "medium",
        },
        baseline: {
          budget: { amount: 20000, currency: "USD" },
          finishDate: "2026-06-30",
          outcome: "Launch on the planned date.",
        },
        scenarios: [
          {
            id: "wait",
            title: "Wait for delivery",
            budgetDelta: 0,
            delayCalendarDays: 14,
            outcome: "Launch may move by two weeks.",
            assumptions: ["The supplier delay lasts 14 calendar days."],
          },
          {
            id: "expedite",
            title: "Expedite delivery",
            budgetDelta: 3000,
            delayCalendarDays: 0,
            outcome: "Protect the planned launch date if expedited shipping succeeds.",
            assumptions: ["Expedited shipping is available and succeeds."],
          },
        ],
      },
    ],
  }),
  "```",
].join("\n\n");

const stakeholderImpactContent = [
  "These impacts were stated in the project discussion.",
  "```sara-ui:composite",
  JSON.stringify({
    type: "composite",
    title: "Launch stakeholder impacts",
    blocks: [
      {
        kind: "stakeholder_impact",
        title: "Who is affected",
        stakeholders: [
          { id: "ops", name: "Operations team", team: "Operations", role: "Launch readiness" },
          { id: "support", name: "Customer support", team: "Support" },
          { id: "partners", name: "Partner team", role: "Integration" },
        ],
        impacts: [
          {
            id: "ops-scope",
            stakeholderId: "ops",
            decision: "Smaller launch scope",
            impact: "Operations can use the existing readiness checklist.",
            basis: "The operations lead said the checklist covers the smaller launch.",
          },
          {
            id: "support-date",
            stakeholderId: "support",
            decision: "Launch date",
            impact: "Support needs the final launch date before scheduling training.",
            basis: "The support manager requested the confirmed date.",
          },
        ],
      },
    ],
  }),
  "```",
].join("\n\n");

const planConsistencyContent = [
  "These checks compare only facts supplied in the plan.",
  "```sara-ui:composite",
  JSON.stringify({
    type: "composite",
    title: "Plan consistency review",
    blocks: [
      {
        kind: "plan_consistency",
        title: "Cross-checks",
        checks: [
          {
            id: "budget",
            dimension: "budget",
            result: "conflict",
            facts: [
              {
                label: "Stated budget cap",
                value: "$20,000",
                basis: "Approved budget in the brief.",
              },
              { label: "Plan estimate", value: "$23,000", basis: "Current estimate in the plan." },
            ],
            explanation: "The supplied estimate is above the stated cap.",
          },
          {
            id: "deadline",
            dimension: "timeline",
            result: "aligned",
            facts: [
              { label: "Stated deadline", value: "June 30, 2026" },
              { label: "Planned finish", value: "June 30, 2026" },
            ],
            explanation: "Both supplied dates match.",
          },
          {
            id: "dependencies",
            dimension: "dependencies",
            result: "not_assessed",
            facts: [],
            explanation: "No dependency facts were supplied for this check.",
          },
        ],
      },
    ],
  }),
  "```",
].join("\n\n");

const decisionBriefContent = [
  "A concise brief based on the choices and evidence shared in this chat.",
  "```sara-ui:composite",
  JSON.stringify({
    type: "composite",
    title: "Launch decision brief",
    blocks: [
      {
        kind: "decision_brief",
        title: "Decision brief",
        recommendation:
          "Choose the smaller launch scope, subject to confirming the partner access date.",
        options: [
          {
            id: "small",
            title: "Smaller launch",
            summary: "Start with the core customer workflow.",
            tradeoffs: [
              "Keeps the launch scope focused.",
              "Leaves partner-dependent features for a later release.",
            ],
          },
          {
            id: "full",
            title: "Full launch",
            summary: "Include all planned features at launch.",
            tradeoffs: [
              "Provides the complete feature set.",
              "Depends on partner access and added support capacity.",
            ],
          },
        ],
        evidenceStatus: "provided",
        evidence: [
          {
            statement: "The smaller scope fits the approved launch budget.",
            source: "Budget review in this chat",
            support: "strong",
          },
          {
            statement: "Partner access is still awaiting confirmation.",
            source: "Partner status update",
            support: "moderate",
          },
        ],
        questionsStatus: "provided",
        openQuestions: [
          "When will partner access be confirmed?",
          "Can support training use the proposed launch date?",
        ],
        nextStep:
          "Confirm the partner access date with the named partner contact before locking the launch scope.",
      },
    ],
  }),
  "```",
].join("\n\n");

const decisionGuideContent = [
  "Answer two questions to compare the planning trade-offs.",
  "```sara-ui:composite",
  JSON.stringify({
    type: "composite",
    title: "Project team decision",
    blocks: [
      {
        kind: "decision_guide",
        title: "Choose a delivery approach",
        options: [
          {
            id: "core-team",
            title: "Core team",
            summary: "Keep the current team focused on the highest-priority work.",
            benefits: ["Preserves focused ownership."],
            costs: ["Requires existing staff time."],
            downsides: ["Less room to absorb delays."],
          },
          {
            id: "add-support",
            title: "Add short-term support",
            summary: "Add temporary capacity to parallelize selected work.",
            benefits: ["Adds capacity for parallel work."],
            costs: ["Requires a short-term support budget."],
            downsides: ["Adds onboarding and coordination."],
          },
        ],
        questions: [
          {
            id: "deadline",
            question: "How fixed is the delivery date?",
            description: "Choose the schedule constraint that fits.",
            choices: [
              {
                id: "fixed",
                label: "Fixed date",
                effects: [
                  { optionId: "core-team", impact: "tradeoff", text: "Less buffer for changes." },
                  {
                    optionId: "add-support",
                    impact: "supports",
                    text: "Added capacity can protect the date.",
                  },
                ],
              },
              {
                id: "flexible",
                label: "Flexible date",
                effects: [
                  {
                    optionId: "core-team",
                    impact: "supports",
                    text: "More room to sequence work.",
                  },
                  {
                    optionId: "add-support",
                    impact: "tradeoff",
                    text: "Extra capacity may add coordination overhead.",
                  },
                ],
              },
            ],
          },
          {
            id: "capacity",
            question: "How much team capacity is available each week?",
            choices: [
              {
                id: "constrained",
                label: "Capacity is constrained",
                effects: [
                  {
                    optionId: "core-team",
                    impact: "tradeoff",
                    text: "The timeline may need more buffer.",
                  },
                  {
                    optionId: "add-support",
                    impact: "supports",
                    text: "Temporary help can cover the capacity gap.",
                  },
                ],
              },
              {
                id: "available",
                label: "Capacity is available",
                effects: [
                  {
                    optionId: "core-team",
                    impact: "supports",
                    text: "The current team can absorb the work.",
                  },
                  {
                    optionId: "add-support",
                    impact: "tradeoff",
                    text: "Extra help may not be necessary.",
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  }),
  "```",
].join("\n\n");

function createMessage(caseName: string): ChatMessage {
  const content =
    window.localStorage.getItem("intelligent_ui_full_trace_content") ??
    (caseName === "streaming-markdown"
      ? "Sara keeps **formatting readable as the reply streams"
      : caseName === "comparison-markdown"
        ? comparisonMarkdownContent
        : caseName === "near-miss"
          ? "Explain whether to use TCP or UDP historically."
          : caseName === "invalid"
            ? invalidContent
            : caseName === "composite"
              ? compositeContent
              : caseName === "assumption-test"
                ? assumptionTestContent
                : caseName === "openui"
                  ? openUiContent
                  : caseName === "ripple"
                    ? rippleContent
                    : caseName === "project-planning"
                      ? projectPlanningContent
                      : caseName === "project-health"
                        ? projectHealthContent
                        : caseName === "intelligence-activity"
                          ? intelligenceActivityContent
                          : caseName === "what-changed"
                            ? intelligenceActivityContent
                            : caseName === "dependency-explorer"
                              ? dependencyExplorerContent
                              : caseName === "constraint-tracker"
                                ? constraintTrackerContent
                                : caseName === "stakeholder-impact"
                                  ? stakeholderImpactContent
                                  : caseName === "plan-consistency"
                                    ? planConsistencyContent
                                    : caseName === "decision-brief"
                                      ? decisionBriefContent
                                      : caseName === "risk-scenario"
                                        ? riskScenarioContent
                                        : caseName === "decision-guide"
                                          ? decisionGuideContent
                                          : caseName === "a2ui"
                                            ? a2uiContent
                                            : caseName === "questionnaire"
                                              ? questionnaireContent
                                              : caseName === "a2ui-invalid"
                                                ? invalidA2uiContent
                                                : caseName === "plan"
                                                  ? planContent
                                                  : validContent);
  return {
    id: "assistant-preview",
    role: "assistant",
    content,
    timestamp: new Date(0).toISOString(),
    ...(caseName === "streaming-markdown" ? { isStreaming: true } : {}),
    retryPayload: {
      prompt: "Compare options",
      model: "gpt-6-luna",
      effort: "Medium",
      attachments: [],
    },
  };
}

const caseName = new URLSearchParams(window.location.search).get("case") ?? "workspace";
const previewParams = new URLSearchParams(window.location.search);
const root = createRoot(document.getElementById("root")!);

export function Preview() {
  const [message, setMessage] = useState(() => {
    const source = createMessage(caseName === "assistant-ui" ? "composite" : caseName);
    if (caseName !== "assistant-ui") return source;
    const bridged = toAssistantUiMessage(source);
    return fromAssistantUiMessage(bridged) ?? source;
  });
  const [isThinking, setIsThinking] = useState(false);
  const [submittedClarification, setSubmittedClarification] = useState("");
  return (
    <main className="mx-auto flex h-screen w-full max-w-4xl flex-col px-4 py-6">
      <ChatMessages
        messages={[message]}
        isThinking={isThinking}
        isResponding={false}
        interactiveUiStateUserId={previewParams.get("user") ?? "preview-user"}
        interactiveUiStateConversationId={
          previewParams.get("conversation") ?? "preview-conversation"
        }
        thinkingElapsedSeconds={0}
        onSelectActionChip={setSubmittedClarification}
        onRetryMessage={async (_messageId, retryPayload) => {
          setIsThinking(true);
          try {
            const response = await fetch("/api/chat/stream", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(retryPayload),
            });
            const result = (await response.json()) as { content: string };
            setMessage((current) => ({ ...current, content: result.content }));
          } finally {
            setIsThinking(false);
          }
        }}
      />
      {submittedClarification && (
        <p className="mt-2 text-sm text-neutral-600" role="status">
          Sent to Sara: {submittedClarification}
        </p>
      )}
    </main>
  );
}

root.render(<Preview />);
