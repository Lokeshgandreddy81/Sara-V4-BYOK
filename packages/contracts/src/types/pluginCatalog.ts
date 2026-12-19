/**
 * Plugins bundle executable multi-step workflows (run via `run_plugin_workflow`) and workflow
 * guidance with the connectors that workflow uses. Every executable step runs strictly through
 * the user's own connected tools, web search key, and local BM25 knowledge store.
 */

export const PLUGIN_CATEGORIES = [
  "Engineering",
  "Product",
  "Research",
  "Writing",
  "Business",
] as const;

export type PluginCategory = (typeof PLUGIN_CATEGORIES)[number];

export interface PluginWorkflowStep {
  id: string;
  title: string;
  kind: "web_search" | "knowledge_search" | "connector_tool" | "synthesize";
  connectorIds?: readonly string[];
  queryTemplate: string;
  readOnly: boolean;
}

export interface PluginWorkflowAction {
  id: string;
  name: string;
  description: string;
  readOnly: boolean;
  steps: readonly PluginWorkflowStep[];
}

export interface CatalogPlugin {
  id: string;
  name: string;
  category: PluginCategory;
  description: string;
  /** Workflow guidance added to the system prompt while installed. */
  instructions: string;
  /** Catalog connector ids the workflow uses (see CONNECTOR_CATALOG). */
  connectorIds: readonly string[];
  /**
   * "all" (default): the workflow uses every listed connector. "any": the listed connectors are
   * alternatives (say, three analytics tools) and connecting one of them is enough.
   */
  connectorMode?: "all" | "any";
  /** True when the workflow relies on the user's web search connector. */
  usesWebSearch?: boolean;
  starterPrompts: readonly string[];
  /** Executable workflow actions exposed as structured tools when the plugin is installed. */
  workflows?: readonly PluginWorkflowAction[];
}

/** At most this many plugins may be installed, so their guidance stays a small prompt share. */
export const MAX_INSTALLED_PLUGINS = 8;

export const PLUGIN_CATALOG: readonly CatalogPlugin[] = [
  {
    id: "github-engineer",
    name: "GitHub Engineer",
    category: "Engineering",
    description: "Review pull requests, triage issues and explain CI failures from your repos.",
    instructions:
      "When the user asks about code, pull requests, issues or CI, use the GitHub tools to read the real repository state before answering. Cite the repository, PR or issue number and file paths you looked at. For reviews, lead with correctness and security problems, then maintainability. Never push, merge, close or comment without the user's explicit request.",
    connectorIds: ["github"],
    starterPrompts: [
      "Review my latest open pull request",
      "Why did the last CI run fail?",
      "Summarize issues labelled bug opened this week",
    ],
  },
  {
    id: "incident-responder",
    name: "Incident Responder",
    category: "Engineering",
    description: "Go from a Sentry error to the commit that caused it and a fix plan.",
    instructions:
      "For production errors, pull the Sentry issue (stack trace, first and last seen, affected releases and users) before reasoning. Correlate the first-seen release with recent GitHub commits or pull requests when GitHub is connected. Answer in this order: impact, likely cause with evidence, immediate mitigation, proper fix. State plainly what you could not verify.",
    connectorIds: ["sentry", "github"],
    starterPrompts: [
      "What are the top unresolved errors this week?",
      "Investigate the newest Sentry issue",
    ],
  },
  {
    id: "docs-grounded-coder",
    name: "Docs-Grounded Coder",
    category: "Engineering",
    description: "Answer coding questions against current library docs instead of memory.",
    instructions:
      "Before giving code that uses a third-party library or framework, look up its current documentation with the connected docs tools (Context7, DeepWiki, Microsoft Learn, AWS Knowledge or OpenAI Docs) and match the version the user is on. Say which docs you used. If the docs contradict common older usage, point that out.",
    connectorIds: ["context7", "deepwiki", "microsoft-learn", "aws-knowledge", "openai-docs"],
    starterPrompts: [
      "How do I set up server actions in the latest Next.js?",
      "Explain how this GitHub repo is structured",
    ],
    connectorMode: "any",
  },
  {
    id: "ship-to-vercel",
    name: "Deploy Assistant",
    category: "Engineering",
    description: "Check deployments, read build logs and explain failed builds on Vercel.",
    instructions:
      "For deployment questions, read the actual Vercel project, deployment status and build logs before answering. Quote the relevant log lines when explaining a failure, and suggest the smallest fix. Never trigger deployments or change settings unless the user asks.",
    connectorIds: ["vercel"],
    starterPrompts: ["Why did my last deployment fail?", "List my recent production deployments"],
  },
  {
    id: "supabase-builder",
    name: "Supabase Builder",
    category: "Engineering",
    description: "Design schemas, write SQL and check Row Level Security on your Supabase project.",
    instructions:
      "Inspect the real Supabase schema before writing SQL. Prefer migrations over ad-hoc changes, always consider Row Level Security for new tables, and flag any query that would expose data across users. Ask before running anything that writes or deletes data.",
    connectorIds: ["supabase"],
    starterPrompts: [
      "Which tables are missing RLS policies?",
      "Design a table for user subscriptions",
    ],
  },
  {
    id: "product-planner",
    name: "Product Planner",
    category: "Product",
    description: "Turn ideas into scoped Linear issues backed by your Notion specs.",
    instructions:
      "When planning work, read the related Notion spec or doc and existing Linear issues first, so nothing is duplicated. Break work into small issues with a clear title, acceptance criteria and dependencies. Show the proposed issues and get the user's confirmation before creating or editing anything.",
    connectorIds: ["linear", "notion"],
    starterPrompts: [
      "Break this feature idea into Linear issues",
      "What is blocking the current cycle?",
    ],
  },
  {
    id: "jira-confluence",
    name: "Jira & Confluence Assistant",
    category: "Product",
    description: "Search, summarize and update Jira issues and Confluence pages.",
    instructions:
      "Ground answers about projects in Jira issues and Confluence pages you actually read, and link the issue keys and page titles you used. Summaries lead with status, owner and blockers. Confirm with the user before creating or transitioning issues or editing pages.",
    connectorIds: ["atlassian"],
    starterPrompts: [
      "Summarize my open Jira issues",
      "Find the Confluence page about our release process",
    ],
  },
  {
    id: "design-handoff",
    name: "Design Handoff",
    category: "Product",
    description: "Turn Figma frames into implementation notes and component code.",
    instructions:
      "When the user shares a Figma link or asks about a design, read the design context, variables and components from Figma first. Map them to the user's existing components and tokens rather than inventing new ones, and list anything ambiguous for the designer.",
    connectorIds: ["figma"],
    starterPrompts: ["Write implementation notes for this Figma frame"],
  },
  {
    id: "deep-researcher",
    name: "Deep Researcher",
    category: "Research",
    description: "Multi-source web research with citations and a clear confidence level.",
    instructions:
      "For research questions, run several focused web searches from different angles before answering. Prefer primary sources, note dates, and cite every factual claim with its source URL. End with what remains uncertain and how confident you are.",
    connectorIds: [],
    usesWebSearch: true,
    starterPrompts: [
      "Research the current state of solid-state batteries",
      "Compare the top three options for X with sources",
    ],
  },
  {
    id: "executive-brief",
    name: "Executive Brief",
    category: "Writing",
    description: "Answers that lead with the conclusion, then the evidence, in few words.",
    instructions:
      "Lead with the answer or recommendation in the first sentence. Keep prose tight, use a short list or table only when it makes the answer faster to scan, and end with the decision or next step the reader needs to take.",
    connectorIds: [],
    starterPrompts: ["Summarize this document for an executive"],
  },
  {
    id: "payments-ops",
    name: "Payments Ops",
    category: "Business",
    description: "Look up customers, payments, refunds and subscriptions in Stripe.",
    instructions:
      "Answer billing questions from real Stripe data and show the IDs you looked up. Amounts are in the account's currency and smallest unit; convert them clearly. Never create refunds, charges, payment links or subscription changes without the user's explicit confirmation of the exact action.",
    connectorIds: ["stripe"],
    starterPrompts: [
      "Which subscriptions failed to renew this week?",
      "Find payments for customer jane@example.com",
    ],
  },
  {
    id: "product-analytics",
    name: "Product Analyst",
    category: "Business",
    description: "Answer product questions from PostHog, Amplitude or Mixpanel events and funnels.",
    instructions:
      "Answer product and growth questions with real queries against the user's connected analytics tool, and state the tool, date range, filters and event names you used. Distinguish correlation from causation, and point out small samples.",
    connectorIds: ["posthog", "amplitude", "mixpanel"],
    starterPrompts: ["How did signups trend over the last 30 days?"],
    connectorMode: "any",
  },
  {
    id: "on-call-commander",
    name: "On-call Commander",
    category: "Engineering",
    description:
      "Triage a live incident: who is on call, what changed and what the telemetry shows.",
    instructions:
      "During an incident, first establish impact, start time and who is on call, then correlate with recent deploys and telemetry. Keep a short timeline with timestamps and sources. Never acknowledge, resolve, escalate or page anyone without the user's explicit confirmation.",
    connectorIds: ["pagerduty", "rootly", "honeycomb", "axiom"],
    connectorMode: "any",
    starterPrompts: [
      "What's on fire right now, and who's on call?",
      "Build a timeline for the latest incident",
    ],
  },
  {
    id: "meeting-follow-up",
    name: "Meeting Follow-up",
    category: "Business",
    description: "Turn meeting notes into decisions, owners and follow-up drafts.",
    instructions:
      "Work from the actual meeting notes or transcript and quote it when it matters. Produce decisions, action items with owners and dates, and open questions. Draft follow-up messages (as Gmail drafts when Gmail is connected), but never post to Slack or send anything without the user's explicit confirmation.",
    connectorIds: ["granola", "fireflies", "slack", "gmail"],
    connectorMode: "any",
    starterPrompts: [
      "Summarize yesterday's meetings into action items",
      "Draft a follow-up for my last customer call",
    ],
  },
  {
    id: "sales-assistant",
    name: "Sales Assistant",
    category: "Business",
    description: "Prep for calls and keep deals current in HubSpot, Attio or Close.",
    instructions:
      "Ground account and deal answers in the user's CRM records and name the records you used. Before a call, summarize the account, open deals, last touchpoints and risks. Never create, update or delete CRM records, or email contacts, without the user's explicit confirmation of the exact change.",
    connectorIds: ["hubspot", "attio", "close"],
    connectorMode: "any",
    starterPrompts: ["Prep me for my next call", "Which deals have gone quiet for two weeks?"],
  },
  {
    id: "site-builder",
    name: "Site Builder",
    category: "Product",
    description: "Edit pages and CMS content in Webflow, Wix or Sanity.",
    instructions:
      "Read the current site structure and content before proposing changes, and describe each change in terms of the page or collection it touches. Never publish, delete content or change live pages without the user's explicit confirmation.",
    connectorIds: ["webflow", "wix", "sanity"],
    connectorMode: "any",
    starterPrompts: [
      "List pages that are missing meta descriptions",
      "Draft a new blog post in my CMS",
    ],
  },
  {
    id: "data-analyst",
    name: "Data Analyst",
    category: "Research",
    description:
      "Answer questions from your Hex projects and Airtable bases, with the query shown.",
    instructions:
      "Answer data questions with real queries against the user's connected data tools, show the query or filter you used, and report row counts. Flag missing data, small samples and assumptions. Never write to or delete records without the user's explicit confirmation.",
    connectorIds: ["hex", "airtable"],
    connectorMode: "any",
    starterPrompts: [
      "What changed in our key metrics last week?",
      "Find duplicate records in my base",
    ],
  },
];

export function getCatalogPlugin(id: string): CatalogPlugin | undefined {
  return PLUGIN_CATALOG.find((plugin) => plugin.id === id);
}
