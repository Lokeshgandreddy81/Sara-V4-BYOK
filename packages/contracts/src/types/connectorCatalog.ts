/**
 * Hosted MCP servers users can connect with their own accounts. Each entry pre-fills the
 * connect form; Sara checks the server live before saving, so a moved endpoint fails visibly
 * instead of silently. Each URL and auth kind was probed live on 2026-12-17: sign-in servers
 * publish OAuth metadata with dynamic client registration unless noted.
 */

export const CONNECTOR_CATEGORIES = [
  "Developer tools",
  "Docs & knowledge",
  "Project management",
  "Design",
  "Data & databases",
  "Payments & commerce",
  "Analytics",
  "Communication",
  "Sales & CRM",
  "Files & automation",
  "Google Workspace",
] as const;

export type ConnectorCategory = (typeof CONNECTOR_CATEGORIES)[number];

/** How the user proves who they are: OAuth sign-in, a pasted token, or nothing (public server). */
export type ConnectorAuthKind = "oauth" | "token" | "none";

export interface CatalogConnector {
  id: string;
  name: string;
  category: ConnectorCategory;
  description: string;
  url: string;
  auth: ConnectorAuthKind;
  /**
   * The server offers no dynamic client registration, so sign-in needs the user's own OAuth
   * app (client ID, optional secret) registered with Sara's redirect URL.
   */
  ownOAuthClient?: boolean;
  /**
   * The OAuth scopes Sara asks for, in place of everything the server lists. Use it where the
   * server's list is far broader than its tools need (Google lists full mailbox access). Empty
   * means no scope is sent, for servers that refuse one (Asana).
   */
  oauthScopes?: readonly string[];
  /**
   * The sign-in server refuses every RFC 8707 `resource` value (`invalid_target`), so Sara leaves
   * it out of sign-in and token requests. Semgrep does this.
   */
  omitResourceIndicator?: boolean;
  /**
   * The vendor accepts sign-in only from apps or return addresses it has approved, and has not
   * approved Sara's yet (checked live). Sara never offers it as a card in a chat; connecting from
   * Customize explains the refusal.
   */
  needsVendorApproval?: string;
  /** For `ownOAuthClient` connectors: what to set up in the vendor's console, in one line. */
  oauthSetup?: string;
  /** For `token` connectors: what to paste and where to create it. */
  tokenLabel?: string;
  tokenUrl?: string;
  /**
   * For `token` connectors whose server lists its tools to any token and checks it only when a
   * tool runs (Render): a read-only, argument-free tool Sara calls before saving, so a wrong
   * token is refused instead of saved as connected.
   */
  tokenCheckTool?: string;
  docsUrl: string;
}

/**
 * Google Workspace's official MCP servers. Sensitive actions (sending mail or Chat messages,
 * sharing files, deleting events or tasks) stop for Google's own confirmation, which Sara asks
 * the user through its approval prompt (MCP form elicitation). Google offers no dynamic
 * registration, so the user brings their own OAuth app, and its metadata lists every scope, so
 * each entry asks only for what Google's setup guide gives for its tools.
 */
function googleWorkspace(entry: {
  id: string;
  name: string;
  host: string;
  description: string;
  scopes: readonly string[];
  apis: string;
  docsPath: string;
}): CatalogConnector {
  return {
    id: entry.id,
    name: entry.name,
    category: "Google Workspace",
    description: entry.description,
    url: `https://${entry.host}.googleapis.com/mcp/v1`,
    auth: "oauth",
    ownOAuthClient: true,
    oauthScopes: entry.scopes.map((scope) => `https://www.googleapis.com/auth/${scope}`),
    oauthSetup: `In Google Cloud, enable the ${entry.apis}, create an OAuth client of type Web application with the redirect URL below, and add yourself as a test user. Google requires the client secret.`,
    docsUrl: `https://developers.google.com/workspace/${entry.docsPath}/guides/configure-mcp-server`,
  };
}

const GOOGLE_WORKSPACE_CONNECTORS: readonly CatalogConnector[] = [
  googleWorkspace({
    id: "gmail",
    name: "Gmail",
    host: "gmailmcp",
    description:
      "Search and read mail, draft and send replies, and label, archive or trash threads.",
    scopes: ["gmail.readonly", "gmail.compose", "gmail.modify"],
    apis: "Gmail API and Gmail MCP API",
    docsPath: "gmail/api",
  }),
  googleWorkspace({
    id: "google-drive",
    name: "Google Drive",
    host: "drivemcp",
    description:
      "Search and read Drive files, create and update files, and share the files Sara makes.",
    scopes: ["drive.readonly", "drive.file"],
    apis: "Google Drive API and Drive MCP API",
    docsPath: "drive/api",
  }),
  googleWorkspace({
    id: "google-calendar",
    name: "Google Calendar",
    host: "calendarmcp",
    description:
      "Read your calendars, find free time, and create, update, answer or delete events.",
    scopes: [
      "calendar.calendarlist.readonly",
      "calendar.events.freebusy",
      "calendar.events.readonly",
      "calendar.events",
    ],
    apis: "Google Calendar API and Calendar MCP API",
    docsPath: "calendar/api",
  }),
  googleWorkspace({
    id: "google-docs",
    name: "Google Docs",
    host: "docsmcp",
    description: "Read Google Docs and edit them.",
    scopes: ["drive.readonly", "drive.file", "documents"],
    apis: "Google Docs API and Docs MCP API",
    docsPath: "docs/api",
  }),
  googleWorkspace({
    id: "google-sheets",
    name: "Google Sheets",
    host: "sheetsmcp",
    description: "Read spreadsheets and update values, formulas and rows.",
    scopes: ["drive.readonly", "drive.file", "spreadsheets"],
    apis: "Google Sheets API and Sheets MCP API",
    docsPath: "sheets/api",
  }),
  googleWorkspace({
    id: "google-slides",
    name: "Google Slides",
    host: "slidesmcp",
    description: "Read presentations and slides, and edit decks.",
    scopes: ["drive.readonly", "drive.file", "presentations"],
    apis: "Google Slides API and Slides MCP API",
    docsPath: "slides/api",
  }),
  googleWorkspace({
    id: "google-chat",
    name: "Google Chat",
    host: "chatmcp",
    description: "Search and read Chat messages and conversations, and send messages.",
    scopes: [
      "chat.spaces.readonly",
      "chat.memberships.readonly",
      "chat.messages.readonly",
      "chat.messages.create",
      "chat.users.readstate",
      "chat.users.spacesettings",
    ],
    apis: "Google Chat API and Chat MCP API",
    docsPath: "chat/api",
  }),
  googleWorkspace({
    id: "google-tasks",
    name: "Google Tasks",
    host: "tasksmcp",
    description: "Read, create, complete, organize and delete your task lists and tasks.",
    scopes: ["tasks"],
    apis: "Tasks MCP API",
    docsPath: "tasks",
  }),
];

export const CONNECTOR_CATALOG: readonly CatalogConnector[] = [
  {
    id: "github",
    name: "GitHub",
    category: "Developer tools",
    description: "Read and act on repositories, issues, pull requests and Actions runs.",
    url: "https://api.githubcopilot.com/mcp/",
    auth: "token",
    tokenLabel: "GitHub personal access token",
    tokenUrl: "https://github.com/settings/personal-access-tokens/new",
    docsUrl: "https://github.com/github/github-mcp-server",
  },
  {
    id: "sentry",
    name: "Sentry",
    category: "Developer tools",
    description: "Look up issues, stack traces and releases to debug production errors.",
    url: "https://mcp.sentry.dev/mcp",
    auth: "oauth",
    docsUrl: "https://docs.sentry.io/product/sentry-mcp/",
  },
  {
    id: "vercel",
    name: "Vercel",
    category: "Developer tools",
    description: "Inspect projects, deployments and build logs.",
    url: "https://mcp.vercel.com",
    auth: "oauth",
    docsUrl: "https://vercel.com/docs/mcp/vercel-mcp",
  },
  {
    id: "netlify",
    name: "Netlify",
    category: "Developer tools",
    description: "Create, deploy and manage Netlify sites.",
    url: "https://netlify-mcp.netlify.app/mcp",
    auth: "oauth",
    docsUrl: "https://docs.netlify.com/build/build-with-ai/netlify-mcp-server/",
  },
  {
    id: "render",
    name: "Render",
    category: "Developer tools",
    description: "Manage Render services, deploys, logs and metrics.",
    url: "https://mcp.render.com/mcp",
    auth: "token",
    tokenLabel: "Render API key",
    tokenUrl: "https://dashboard.render.com/u/settings#api-keys",
    tokenCheckTool: "list_workspaces",
    docsUrl: "https://render.com/docs/mcp-server",
  },
  {
    id: "semgrep",
    name: "Semgrep",
    category: "Developer tools",
    description: "Scan code for security issues with Semgrep rules.",
    url: "https://mcp.semgrep.ai/mcp",
    auth: "oauth",
    omitResourceIndicator: true,
    docsUrl: "https://github.com/semgrep/mcp",
  },
  {
    id: "context7",
    name: "Context7",
    category: "Docs & knowledge",
    description: "Up-to-date, version-specific library and framework documentation.",
    url: "https://mcp.context7.com/mcp",
    auth: "none",
    docsUrl: "https://github.com/upstash/context7",
  },
  {
    id: "deepwiki",
    name: "DeepWiki",
    category: "Docs & knowledge",
    description: "Ask questions about any public GitHub repository's code and docs.",
    url: "https://mcp.deepwiki.com/mcp",
    auth: "none",
    docsUrl: "https://docs.devin.ai/work-with-devin/deepwiki-mcp",
  },
  {
    id: "cloudflare-docs",
    name: "Cloudflare Docs",
    category: "Docs & knowledge",
    description: "Search Cloudflare's developer documentation.",
    url: "https://docs.mcp.cloudflare.com/mcp",
    auth: "none",
    docsUrl: "https://github.com/cloudflare/mcp-server-cloudflare",
  },
  {
    id: "notion",
    name: "Notion",
    category: "Docs & knowledge",
    description: "Search, read and update your Notion pages and databases.",
    url: "https://mcp.notion.com/mcp",
    auth: "oauth",
    docsUrl: "https://developers.notion.com/docs/mcp",
  },
  {
    id: "hugging-face",
    name: "Hugging Face",
    category: "Docs & knowledge",
    description: "Search models, datasets, papers and Spaces on the Hugging Face Hub.",
    url: "https://huggingface.co/mcp",
    auth: "none",
    docsUrl: "https://huggingface.co/settings/mcp",
  },
  {
    id: "linear",
    name: "Linear",
    category: "Project management",
    description: "Find, create and update Linear issues, projects and cycles.",
    url: "https://mcp.linear.app/mcp",
    auth: "oauth",
    docsUrl: "https://linear.app/docs/mcp",
  },
  {
    id: "atlassian",
    name: "Atlassian (Jira & Confluence)",
    category: "Project management",
    description: "Search and update Jira issues and Confluence pages.",
    url: "https://mcp.atlassian.com/v2/mcp",
    auth: "oauth",
    docsUrl: "https://support.atlassian.com/atlassian-rovo-mcp-server/",
  },
  {
    id: "asana",
    name: "Asana",
    category: "Project management",
    description: "Read and manage Asana tasks, projects and goals.",
    url: "https://mcp.asana.com/v2/mcp",
    auth: "oauth",
    ownOAuthClient: true,
    // Asana's guide: "MCP apps don't require scopes—remove the scope parameter entirely"; a
    // scope can fail with "Invalid scope(s) requested".
    oauthScopes: [],
    oauthSetup:
      "In Asana's developer console (app.asana.com/0/my-apps), create an app of type MCP app, add the redirect URL below on its OAuth tab, and under Manage distribution allow your workspace. Asana requires the client secret.",
    docsUrl: "https://developers.asana.com/docs/using-asanas-mcp-server",
  },
  {
    id: "monday",
    name: "monday.com",
    category: "Project management",
    description: "Work with monday.com boards, items and updates.",
    url: "https://mcp.monday.com/mcp",
    auth: "oauth",
    docsUrl: "https://developer.monday.com/apps/docs/mondaycom-mcp-integration",
  },
  {
    id: "intercom",
    name: "Intercom",
    category: "Project management",
    description: "Search customer conversations, contacts and tickets.",
    url: "https://mcp.intercom.com/mcp",
    auth: "oauth",
    needsVendorApproval:
      "Intercom allows only allowlisted redirect URIs besides localhost; request Sara's via Intercom Customer Support.",
    docsUrl: "https://developers.intercom.com/docs/guides/mcp",
  },
  {
    id: "figma",
    name: "Figma",
    category: "Design",
    description: "Pull design context, variables and components from Figma files.",
    url: "https://mcp.figma.com/mcp",
    auth: "oauth",
    needsVendorApproval:
      "Figma allows only clients in its MCP catalog (registration answers 403); join Figma's MCP client waitlist.",
    docsUrl: "https://developers.figma.com/docs/figma-mcp-server/",
  },
  {
    id: "canva",
    name: "Canva",
    category: "Design",
    description: "Search, create and export Canva designs.",
    url: "https://mcp.canva.com/mcp",
    auth: "oauth",
    docsUrl: "https://www.canva.dev/docs/connect/canva-mcp-server-setup/",
  },
  {
    id: "supabase",
    name: "Supabase",
    category: "Data & databases",
    description: "Query tables, manage migrations and inspect Supabase projects.",
    url: "https://mcp.supabase.com/mcp",
    auth: "oauth",
    docsUrl: "https://supabase.com/docs/guides/getting-started/mcp",
  },
  {
    id: "neon",
    name: "Neon",
    category: "Data & databases",
    description: "Manage Neon Postgres projects, branches and queries.",
    url: "https://mcp.neon.tech/mcp",
    auth: "oauth",
    docsUrl: "https://neon.com/docs/ai/neon-mcp-server",
  },
  {
    id: "prisma",
    name: "Prisma Postgres",
    category: "Data & databases",
    description: "Create and manage Prisma Postgres databases.",
    url: "https://mcp.prisma.io/mcp",
    auth: "oauth",
    docsUrl: "https://www.prisma.io/docs/postgres/integrations/mcp-server",
  },
  {
    id: "stripe",
    name: "Stripe",
    category: "Payments & commerce",
    description: "Look up customers, payments and subscriptions; create payment links.",
    url: "https://mcp.stripe.com",
    auth: "oauth",
    docsUrl: "https://docs.stripe.com/mcp",
  },
  {
    id: "paypal",
    name: "PayPal",
    category: "Payments & commerce",
    description: "Manage PayPal invoices, orders and transactions.",
    url: "https://mcp.paypal.com/mcp",
    auth: "oauth",
    docsUrl: "https://developer.paypal.com/tools/mcp-server/",
  },
  {
    id: "posthog",
    name: "PostHog",
    category: "Analytics",
    description: "Query product analytics, feature flags and experiments.",
    url: "https://mcp.posthog.com/mcp",
    auth: "oauth",
    docsUrl: "https://posthog.com/docs/model-context-protocol",
  },
  {
    id: "gitlab",
    name: "GitLab",
    category: "Developer tools",
    description: "Search projects, issues, merge requests and pipelines.",
    url: "https://gitlab.com/api/v4/mcp",
    auth: "oauth",
    docsUrl: "https://docs.gitlab.com/user/model_context_protocol/mcp_server/",
  },
  {
    id: "cloudflare-observability",
    name: "Cloudflare Observability",
    category: "Developer tools",
    description: "Read Workers logs and analytics to debug your deployments.",
    url: "https://observability.mcp.cloudflare.com/mcp",
    auth: "oauth",
    docsUrl:
      "https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/",
  },
  {
    id: "cloudflare-bindings",
    name: "Cloudflare Workers Bindings",
    category: "Developer tools",
    description: "Manage Workers, KV, R2 and D1 resources in your account.",
    url: "https://bindings.mcp.cloudflare.com/mcp",
    auth: "oauth",
    docsUrl:
      "https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/",
  },
  {
    id: "cloudflare-builds",
    name: "Cloudflare Builds",
    category: "Developer tools",
    description: "Check Workers build status and read build logs.",
    url: "https://builds.mcp.cloudflare.com/mcp",
    auth: "oauth",
    docsUrl:
      "https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/",
  },
  {
    id: "buildkite",
    name: "Buildkite",
    category: "Developer tools",
    description: "Inspect pipelines, builds, jobs and test results.",
    url: "https://mcp.buildkite.com/mcp",
    auth: "oauth",
    docsUrl: "https://buildkite.com/docs/apis/mcp-server",
  },
  {
    id: "postman",
    name: "Postman",
    category: "Developer tools",
    description: "Work with your collections, environments and API specs.",
    url: "https://mcp.postman.com/mcp",
    auth: "oauth",
    docsUrl: "https://learning.postman.com/docs/reference/postman-api/postman-mcp-server/overview",
  },
  {
    id: "honeycomb",
    name: "Honeycomb",
    category: "Developer tools",
    description: "Query traces, SLOs and triggers while debugging.",
    url: "https://mcp.honeycomb.io/mcp",
    auth: "oauth",
    docsUrl: "https://docs.honeycomb.io/integrations/mcp/concepts",
  },
  {
    id: "axiom",
    name: "Axiom",
    category: "Developer tools",
    description: "Query logs and event datasets with APL.",
    url: "https://mcp.axiom.co/mcp",
    auth: "oauth",
    docsUrl: "https://axiom.co/docs/console/intelligence/mcp-server",
  },
  {
    id: "pagerduty",
    name: "PagerDuty",
    category: "Developer tools",
    description: "Look up incidents, services and on-call schedules.",
    url: "https://mcp.pagerduty.com/mcp",
    auth: "oauth",
    ownOAuthClient: true,
    oauthSetup:
      "In PagerDuty, open Integrations → Developer Tools → App Registration, create a New App, add OAuth (Scoped OAuth, with the pd_advance.write scope for AI agent tools), add the redirect URL below, and copy the client ID and secret.",
    docsUrl: "https://docs.pagerduty.com/ai-automation/advance/pagerduty-mcp-server",
  },
  {
    id: "rootly",
    name: "Rootly",
    category: "Developer tools",
    description: "Investigate and manage incidents and retrospectives.",
    url: "https://mcp.rootly.com/mcp",
    auth: "oauth",
    docsUrl: "https://docs.rootly.com/integrations/mcp-server",
  },
  {
    id: "railway",
    name: "Railway",
    category: "Developer tools",
    description: "Manage projects, services, deployments and logs.",
    url: "https://mcp.railway.com/mcp",
    auth: "oauth",
    docsUrl: "https://docs.railway.com/ai/mcp-server",
  },
  {
    id: "heroku",
    name: "Heroku",
    category: "Developer tools",
    description: "Manage apps, dynos, add-ons and logs.",
    url: "https://mcp.heroku.com/mcp",
    auth: "oauth",
    docsUrl: "https://devcenter.heroku.com/articles/heroku-mcp-server",
  },
  {
    id: "launchdarkly",
    name: "LaunchDarkly",
    category: "Developer tools",
    description: "Create and manage feature flags and rollouts.",
    url: "https://mcp.launchdarkly.com/mcp",
    auth: "oauth",
    docsUrl: "https://launchdarkly.com/docs/home/getting-started/mcp",
  },
  {
    id: "socket",
    name: "Socket",
    category: "Developer tools",
    description: "Score open-source dependencies for supply-chain risk.",
    url: "https://mcp.socket.dev/",
    auth: "oauth",
    docsUrl: "https://github.com/SocketDev/socket-mcp",
  },
  {
    id: "jam",
    name: "Jam",
    category: "Developer tools",
    description: "Read bug reports with console logs, network requests and repro steps.",
    url: "https://mcp.jam.dev/mcp",
    auth: "oauth",
    docsUrl: "https://jam.dev/docs/jam-mcp",
  },
  {
    id: "apify",
    name: "Apify",
    category: "Developer tools",
    description: "Run web scrapers and automation actors from the Apify Store.",
    url: "https://mcp.apify.com",
    auth: "oauth",
    docsUrl: "https://docs.apify.com/mcp",
  },
  {
    id: "microsoft-learn",
    name: "Microsoft Learn",
    category: "Docs & knowledge",
    description: "Search official Microsoft and Azure documentation.",
    url: "https://learn.microsoft.com/api/mcp",
    auth: "none",
    docsUrl: "https://learn.microsoft.com/en-us/training/support/mcp",
  },
  {
    id: "aws-knowledge",
    name: "AWS Knowledge",
    category: "Docs & knowledge",
    description: "Search AWS documentation, regional availability and best practices.",
    url: "https://knowledge-mcp.global.api.aws",
    auth: "none",
    docsUrl: "https://awslabs.github.io/mcp/servers/aws-knowledge-mcp-server",
  },
  {
    id: "openai-docs",
    name: "OpenAI Docs",
    category: "Docs & knowledge",
    description: "Search the OpenAI developer documentation.",
    url: "https://developers.openai.com/mcp",
    auth: "none",
    docsUrl: "https://developers.openai.com/resources/docs-mcp",
  },
  {
    id: "astro-docs",
    name: "Astro Docs",
    category: "Docs & knowledge",
    description: "Search the Astro framework documentation.",
    url: "https://mcp.docs.astro.build/mcp",
    auth: "none",
    docsUrl: "https://docs.astro.build/en/guides/build-with-ai/",
  },
  {
    id: "exa",
    name: "Exa",
    category: "Docs & knowledge",
    description: "Search the web and read pages with Exa (free, rate-limited).",
    url: "https://mcp.exa.ai/mcp",
    auth: "none",
    docsUrl: "https://exa.ai/docs/get-started/exa-mcp",
  },
  {
    id: "clickup",
    name: "ClickUp",
    category: "Project management",
    description: "Read and update tasks, lists, docs and time tracking.",
    url: "https://mcp.clickup.com/mcp",
    auth: "oauth",
    docsUrl: "https://developer.clickup.com/docs/connect-an-ai-assistant-to-clickups-mcp-server",
  },
  {
    id: "todoist",
    name: "Todoist",
    category: "Project management",
    description: "Add, find and complete tasks and projects.",
    url: "https://ai.todoist.net/mcp",
    auth: "oauth",
    docsUrl: "https://github.com/todoist/todoist-mcp",
  },
  {
    id: "miro",
    name: "Miro",
    category: "Design",
    description: "Read boards and turn diagrams and stickies into plans.",
    url: "https://mcp.miro.com/",
    auth: "oauth",
    docsUrl: "https://developers.miro.com/docs/mcp-intro",
  },
  {
    id: "lucid",
    name: "Lucid",
    category: "Design",
    description: "Search and create Lucidchart and Lucidspark diagrams.",
    url: "https://mcp.lucid.app/mcp",
    auth: "oauth",
    docsUrl:
      "https://help.lucid.co/hc/en-us/articles/42578801807508-Integrate-Lucid-with-AI-tools-using-the-Lucid-MCP-server",
  },
  {
    id: "gamma",
    name: "Gamma",
    category: "Design",
    description: "Generate presentations, documents and web pages.",
    url: "https://mcp.gamma.app/mcp",
    auth: "oauth",
    needsVendorApproval:
      "Gamma registers only allowlisted redirect URIs, localhost included; request Sara's with Gamma's Request MCP Access form.",
    docsUrl: "https://developers.gamma.app/mcp/gamma-mcp-server",
  },
  {
    id: "webflow",
    name: "Webflow",
    category: "Design",
    description: "Manage sites, pages and CMS collections.",
    url: "https://mcp.webflow.com/mcp",
    auth: "oauth",
    docsUrl: "https://developers.webflow.com/mcp/reference/overview",
  },
  {
    id: "wix",
    name: "Wix",
    category: "Design",
    description: "Build and manage Wix sites and business apps.",
    url: "https://mcp.wix.com/mcp",
    auth: "oauth",
    docsUrl: "https://dev.wix.com/docs/sdk/articles/use-the-wix-mcp/about-the-wix-mcp",
  },
  {
    id: "heygen",
    name: "HeyGen",
    category: "Design",
    description: "Create AI avatar videos.",
    url: "https://mcp.heygen.com/mcp/v1/",
    auth: "oauth",
    docsUrl: "https://developers.heygen.com/docs/mcp",
  },
  {
    id: "hex",
    name: "Hex",
    category: "Data & databases",
    description: "Ask questions of your data and run Hex projects.",
    url: "https://app.hex.tech/mcp",
    auth: "oauth",
    docsUrl: "https://learn.hex.tech/docs/api-integrations/mcp-server",
  },
  {
    id: "airtable",
    name: "Airtable",
    category: "Data & databases",
    description: "Read and write bases, tables and records.",
    url: "https://mcp.airtable.com/mcp",
    auth: "oauth",
    docsUrl: "https://support.airtable.com/articles/9897799762-using-the-airtable-mcp-server",
  },
  {
    id: "sanity",
    name: "Sanity",
    category: "Data & databases",
    description: "Query and edit structured content in your Sanity projects.",
    url: "https://mcp.sanity.io",
    auth: "oauth",
    docsUrl: "https://www.sanity.io/docs/ai/mcp-server",
  },
  {
    id: "square",
    name: "Square",
    category: "Payments & commerce",
    description: "Work with payments, orders, catalog and customers.",
    url: "https://mcp.squareup.com/mcp",
    auth: "oauth",
    needsVendorApproval:
      "Square registers only allowlisted redirect domains (localhost works); request tosara.in with Square's MCP allowlist request form.",
    docsUrl: "https://developer.squareup.com/docs/mcp",
  },
  {
    id: "plaid",
    name: "Plaid",
    category: "Payments & commerce",
    description: "Check your Plaid integration, items and usage.",
    url: "https://api.dashboard.plaid.com/mcp/",
    auth: "oauth",
    docsUrl: "https://plaid.com/docs/resources/mcp/",
  },
  {
    id: "mercury",
    name: "Mercury",
    category: "Payments & commerce",
    description: "Read balances, transactions and account details.",
    url: "https://mcp.mercury.com/mcp",
    auth: "oauth",
    docsUrl: "https://docs.mercury.com/reference/mcp",
  },
  {
    id: "amplitude",
    name: "Amplitude",
    category: "Analytics",
    description: "Query charts, cohorts, experiments and dashboards.",
    url: "https://mcp.amplitude.com/mcp",
    auth: "oauth",
    docsUrl: "https://amplitude.com/docs/amplitude-ai/amplitude-mcp",
  },
  {
    id: "mixpanel",
    name: "Mixpanel",
    category: "Analytics",
    description: "Query events, funnels and retention reports.",
    url: "https://mcp.mixpanel.com/mcp",
    auth: "oauth",
    docsUrl: "https://docs.mixpanel.com/docs/mcp",
  },
  {
    id: "slack",
    name: "Slack",
    category: "Communication",
    description: "Search messages and channels, and post updates.",
    url: "https://mcp.slack.com/mcp",
    auth: "oauth",
    oauthSetup:
      "At api.slack.com/apps, create an app in your own workspace (only internal or Marketplace apps can use Slack's MCP server), add the redirect URL below under OAuth & Permissions, add the user token scopes for the tools you want, and copy the client ID and secret.",
    ownOAuthClient: true,
    docsUrl: "https://docs.slack.dev/ai/slack-mcp-server/",
  },
  {
    id: "granola",
    name: "Granola",
    category: "Communication",
    description: "Search your meeting notes and transcripts.",
    url: "https://mcp.granola.ai/mcp",
    auth: "oauth",
    docsUrl: "https://docs.granola.ai/help-center/sharing/integrations/mcp",
  },
  {
    id: "fireflies",
    name: "Fireflies",
    category: "Communication",
    description: "Search meeting transcripts, summaries and action items.",
    url: "https://api.fireflies.ai/mcp",
    auth: "oauth",
    docsUrl: "https://docs.fireflies.ai/getting-started/mcp-configuration",
  },
  {
    id: "hubspot",
    name: "HubSpot",
    category: "Sales & CRM",
    description: "Read and update contacts, companies and deals.",
    url: "https://mcp.hubspot.com/",
    auth: "oauth",
    oauthSetup:
      "In HubSpot, open Development → MCP Connectors → Create MCP connector, enter the redirect URL below, and copy the client ID and secret it shows.",
    ownOAuthClient: true,
    docsUrl: "https://developers.hubspot.com/ai-tools/mcp",
  },
  {
    id: "attio",
    name: "Attio",
    category: "Sales & CRM",
    description: "Search and update records, lists and notes.",
    url: "https://mcp.attio.com/mcp",
    auth: "oauth",
    docsUrl: "https://docs.attio.com/mcp/overview",
  },
  {
    id: "close",
    name: "Close",
    category: "Sales & CRM",
    description: "Work with leads, opportunities and activities.",
    url: "https://mcp.close.com/mcp",
    auth: "oauth",
    docsUrl: "https://help.close.com/integrations/close-mcp-server",
  },
  {
    id: "box",
    name: "Box",
    category: "Files & automation",
    description: "Search, read and organize files in Box.",
    url: "https://mcp.box.com/",
    auth: "oauth",
    oauthSetup:
      "In the Box Admin Console, open Integrations, find Box MCP server → Configure → Add Integration Credentials, enter the redirect URL below, choose its access scopes, save, and copy the client ID and secret.",
    ownOAuthClient: true,
    docsUrl: "https://developer.box.com/guides/box-mcp/setup",
  },
  {
    id: "dropbox",
    name: "Dropbox",
    category: "Files & automation",
    description: "Search and read files and folders in Dropbox.",
    url: "https://mcp.dropbox.com/mcp",
    auth: "oauth",
    ownOAuthClient: true,
    oauthScopes: [
      "account_info.read",
      "files.metadata.read",
      "files.metadata.write",
      "files.content.read",
      "files.content.write",
      "sharing.read",
      "sharing.write",
      "file_requests.read",
      "file_requests.write",
    ],
    oauthSetup:
      "Dropbox lets only its listed partners register automatically. In the Dropbox App Console, create an app with Scoped access and Full Dropbox, enable account_info.read, files.metadata.read, files.metadata.write, files.content.read, files.content.write, sharing.read, sharing.write, file_requests.read and file_requests.write, add the redirect URL below, and copy the app key and secret.",
    docsUrl: "https://help.dropbox.com/integrations/connect-dropbox-mcp-server",
  },
  {
    id: "zapier",
    name: "Zapier",
    category: "Files & automation",
    description: "Run actions across thousands of apps through your Zapier account.",
    url: "https://mcp.zapier.com/api/mcp/mcp",
    auth: "oauth",
    docsUrl: "https://zapier.com/mcp",
  },
  ...GOOGLE_WORKSPACE_CONNECTORS,
];

export function getCatalogConnector(id: string): CatalogConnector | undefined {
  return CONNECTOR_CATALOG.find((connector) => connector.id === id);
}

/** Server URLs compared without case in the host and without a trailing slash. */
export function normalizeConnectorUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, "")}${parsed.search}`;
  } catch {
    return url.trim().replace(/\/+$/, "");
  }
}

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).host;
  } catch {
    return undefined;
  }
}

/**
 * The catalog connector a stored server stands for. The address decides, as anyone can claim an
 * ID: it has to be the one in the catalog, or another one at the host of the claimed entry, for a
 * vendor that has moved its server since. Shared by the server and the browser so "connected"
 * means the same thing everywhere.
 */
export function catalogIdForServer(server: {
  catalogId?: string | undefined;
  url: string;
}): string | undefined {
  const claimed = server.catalogId ? getCatalogConnector(server.catalogId) : undefined;
  if (claimed && hostOf(claimed.url) === hostOf(server.url)) return claimed.id;
  const key = normalizeConnectorUrl(server.url);
  return CONNECTOR_CATALOG.find((connector) => normalizeConnectorUrl(connector.url) === key)?.id;
}

/**
 * A connector Sara offers in the chat when answering needs one the user hasn't connected. Sara
 * writes it into the reply as a fenced block in this language holding the JSON payload, so the
 * card is saved with the message and renders again on reload.
 */
export const CONNECTOR_CARD_LANGUAGE = "sara-connector";

export interface ConnectorCardPayload {
  /** A catalog connector id. */
  id: string;
  /** Why Sara needs it for this question, in one short sentence. */
  reason: string;
}

/** Reads a connector card's JSON, or null when it isn't a valid card for an offerable catalog connector. */
export function parseConnectorCard(source: string): ConnectorCardPayload | null {
  try {
    const raw = JSON.parse(source) as unknown;
    if (!raw || typeof raw !== "object") return null;
    const { id, reason } = raw as Record<string, unknown>;
    const entry = typeof id === "string" ? getCatalogConnector(id) : undefined;
    if (!entry || entry.needsVendorApproval) return null;
    return { id: entry.id, reason: typeof reason === "string" ? reason.trim().slice(0, 200) : "" };
  } catch {
    return null;
  }
}
