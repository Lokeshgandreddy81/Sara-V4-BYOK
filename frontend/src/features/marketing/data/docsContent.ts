import { PROVIDER_CATALOG, PROVIDER_IDS } from "@charan-interiors/contracts";

export const gettingStartedSteps = [
  {
    id: "install",
    number: "01",
    title: "Install",
    description: "Clone the repository and run npm ci.",
  },
  {
    id: "provider-key",
    number: "02",
    title: "Add a model key",
    description: "Save a key in Customize or send it with your API request.",
  },
  {
    id: "chat",
    number: "03",
    title: "Start a chat",
    description: "Open Chat or call POST /api/chat/stream with a model and message.",
  },
  {
    id: "document",
    number: "04",
    title: "Add a document",
    description: "Upload a PDF to break into chapters and ask questions with citations.",
  },
];

export const docConcepts = [
  {
    id: "concept-chat",
    title: "Chat across models",
    description: "Keep a conversation going while switching providers and attaching files.",
  },
  {
    id: "concept-documents",
    title: "Ask questions about PDFs",
    description: "Split long PDFs into chapters and get answers with page citations.",
  },
  {
    id: "concept-agents",
    title: "Use coding agents",
    description:
      "Let agents inspect and edit code in isolated containers, with skills for specialized tasks.",
  },
];

export const docProviders = PROVIDER_IDS.map((id) => PROVIDER_CATALOG[id].name);

export const docApiEndpoints = [
  {
    method: "POST",
    path: "/api/chat/stream",
    summary: "Streaming multi-provider chat (server-sent events)",
  },
  {
    method: "POST",
    path: "/api/chat",
    summary: "Multi-provider chat, single JSON response",
  },
  {
    method: "POST",
    path: "/api/parse-pdf-chapters",
    summary: "Hierarchical PDF chapter segmentation",
  },
];

export const docEnvVars = [
  { name: "PORT", defaultValue: "3000" },
  { name: "BYOK_ENCRYPTION_KEY", defaultValue: "None" },
  { name: "SANDBOX_MODE", defaultValue: "docker" },
];

export const docFaqs = [
  {
    id: "faq-byok-model",
    question: "How do I connect a model provider?",
    answer:
      "Sign in and save your key in Customize. Keys need an account and are stored encrypted in your vault, decrypted only for requests to the endpoint saved with them. API clients may also send x-provider-key with a signed-in request.",
  },
  {
    id: "faq-connectors",
    question: "How do web search and MCP tools work?",
    answer:
      "Add them in Customize → Connectors with your own credentials: a Tavily, Brave Search or Serper key for web search, and MCP servers from the directory or by URL, signed in with your account (or your own OAuth app, for servers like Asana and the Google Workspace apps that require one; when Google asks to confirm an action such as sending mail, Sara asks you first) or a token. Connector tools run only in chats, where you can approve them; in multi-agent chats and Teamwork Sara can hand them to the specialists that need them, and each of their tool calls still asks you first. Sara checks each one before saving and stores it encrypted in your vault. Sara has no search key or tool server of its own.",
  },
  {
    id: "faq-scanned-pdfs",
    question: "How are PDFs processed?",
    answer:
      "Text PDFs are parsed locally. Scanned pages use your selected vision model, with requests limited to eight pages at a time.",
  },
];
