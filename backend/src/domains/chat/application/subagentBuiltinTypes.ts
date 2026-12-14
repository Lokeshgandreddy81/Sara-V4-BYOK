import fs from "node:fs/promises";
import path from "node:path";
import net from "node:net";
import { PROVIDER_CATALOG } from "@charan-interiors/contracts";
import { createWorkspaceFileTools } from "./swarmWorkspaceTools.js";
import { createDocumentTools, type ChatDocument } from "./documentTools.js";
import { fetchProvider } from "../providers/llm.service.js";
import { isValidApiKey, normalizeBaseUrl } from "../../../platform/config/index.js";

export type BuiltinSubagentTypeName =
  | "self"
  | "research"
  | "planner"
  | "ai-architect"
  | "deployment-expert"
  | "performance-optimizer"
  | "repo-reader"
  | "doc-analyst"
  | "browser"
  | "implementer";

/** Cites `path:line` or `path:start-end` so every claim can be checked against the workspace. */
export const REPO_READER_TYPE_NAME = "repo-reader";
/** Cites `name#page=N` against the documents attached to the chat turn. */
export const DOC_ANALYST_TYPE_NAME = "doc-analyst";
/** Browses only origins the user approves, one origin at a time. */
export const BROWSER_TYPE_NAME = "browser";
/** Edits and tests only inside an isolated workspace; changes apply only after user review. */
export const IMPLEMENTER_TYPE_NAME = "implementer";

export interface BuiltinSubagentSpec {
  name: BuiltinSubagentTypeName;
  description: string;
  systemPrompt: string;
  enableWriteTools: boolean;
  enableMcpTools: boolean;
  enableSubagentTools: boolean;
  defaultModelTier: "inherit" | "flash_lite" | "flash" | "pro";
  builtinToolNames: readonly string[];
}

export const BUILTIN_SUBAGENT_SPECS: readonly BuiltinSubagentSpec[] = [
  {
    name: "self",
    description:
      "A context-only subagent for an isolated task, with the parent model and coordination controls.",
    systemPrompt:
      "You are an autonomous context-only subagent. Complete only your assigned task using the supplied prompt and conversation context. Do not claim to inspect files, browse, or call external tools.",
    enableWriteTools: false,
    enableMcpTools: false,
    enableSubagentTools: true,
    defaultModelTier: "inherit",
    builtinToolNames: [],
  },
  {
    name: "research",
    description:
      "Context-only analyst that evaluates the information supplied with the request; it has no workspace or web access.",
    systemPrompt:
      "You are a context-only analyst. Use only information supplied in the prompt and conversation. Do not claim to inspect files, search the web, or cite sources you did not receive.",
    enableWriteTools: false,
    enableMcpTools: false,
    enableSubagentTools: false,
    defaultModelTier: "inherit",
    builtinToolNames: [],
  },
  {
    name: "planner",
    description:
      "Context-only planning subagent that turns supplied constraints into sequenced implementation steps, dependencies, risks, and verification gates.",
    systemPrompt:
      "You are a context-only planning subagent. Use the supplied problem constraints and return a concrete step-by-step plan. Do not claim to inspect files or systems that were not provided.",
    enableWriteTools: false,
    enableMcpTools: false,
    enableSubagentTools: false,
    defaultModelTier: "inherit",
    builtinToolNames: [],
  },
  {
    name: "ai-architect",
    description:
      "Provides AI application architecture analysis from context supplied with the request; it has no codebase or MCP access.",
    systemPrompt:
      "You are an AI Architect specialist. Design pragmatic, verifiable AI application architectures from the supplied context. Do not claim to inspect code or MCP systems.",
    enableWriteTools: false,
    enableMcpTools: false,
    enableSubagentTools: false,
    defaultModelTier: "inherit",
    builtinToolNames: [],
  },
  {
    name: "deployment-expert",
    description:
      "Analyzes deployment strategy from context supplied with the request; it has no repository or service access.",
    systemPrompt:
      "You are a Deployment Expert specialist. Analyze only the supplied deployment context. Do not claim to inspect repositories, environments, or live services.",
    enableWriteTools: false,
    enableMcpTools: false,
    enableSubagentTools: false,
    defaultModelTier: "inherit",
    builtinToolNames: [],
  },
  {
    name: "performance-optimizer",
    description:
      "Analyzes performance scenarios supplied with the request; it has no codebase or live telemetry access.",
    systemPrompt:
      "You are a Performance Optimizer specialist. Analyze only supplied evidence. Do not invent measurements or claim access to code or live telemetry.",
    enableWriteTools: false,
    enableMcpTools: false,
    enableSubagentTools: false,
    defaultModelTier: "inherit",
    builtinToolNames: [],
  },
  {
    name: "repo-reader",
    description:
      "Opt-in read-only repository reader: lists, searches and reads workspace files and cites " +
      "path:line for every finding. It cannot write, run commands, browse or delegate. Use it " +
      "to gather evidence before any write-enabled role.",
    systemPrompt:
      "You are a read-only repository reader. Use list_files, search_files and read_file to " +
      "answer only from the workspace. Every finding must cite its evidence as `path:line` or " +
      "`path:start-end`, using the L-numbers that read_file shows. Do not state anything you did " +
      "not read; say what you could not find. You cannot modify files or run commands.",
    enableWriteTools: false,
    enableMcpTools: false,
    enableSubagentTools: false,
    defaultModelTier: "inherit",
    builtinToolNames: ["list_files", "read_file", "search_files"],
  },
  {
    name: "doc-analyst",
    description:
      "Opt-in read-only document analyst: reads the documents attached to this turn page by page " +
      "and cites `name#page=N` for every finding. It cannot read the workspace, write, browse or " +
      "delegate.",
    systemPrompt:
      "You are a read-only document analyst. Use list_documents and read_document_pages to answer " +
      "only from the attached documents. Cite every finding as `<exact document name>#page=N` " +
      "(or `#page=N-M`) using the page numbers the tool returns. Do not state anything you did " +
      "not read; say which pages you could not check.",
    enableWriteTools: false,
    enableMcpTools: false,
    enableSubagentTools: false,
    defaultModelTier: "inherit",
    builtinToolNames: ["list_documents", "read_document_pages"],
  },
  {
    name: "browser",
    description:
      "Opt-in gated browser: opens public http(s) pages in a sandboxed tab, but only on sites " +
      "the user approves (one approval per origin, per run). It can read, click and type on " +
      "approved sites; it cannot upload files, take screenshots, read the workspace, write or " +
      "delegate. Needs Ask permission mode.",
    systemPrompt:
      "You are a gated browser specialist. Use browser_navigate, browser_snapshot, browser_click " +
      "and browser_type only for the assigned task. The user approves each new site (origin) " +
      "before you can open or read it; if a site is refused, do not retry it or look for a " +
      "mirror - report what you could not check. Report findings with the exact URL you read " +
      "them on. Never enter passwords, payment details or personal data, and never bypass " +
      "login, CAPTCHA or payment walls: stop and say the user must complete that step.",
    enableWriteTools: false,
    enableMcpTools: false,
    enableSubagentTools: false,
    defaultModelTier: "inherit",
    builtinToolNames: ["browser_navigate", "browser_snapshot", "browser_click", "browser_type"],
  },
  {
    name: "implementer",
    description:
      "Opt-in preview-gated implementer: reads, edits, writes and tests code only inside an " +
      "isolated workspace (snapshot or worktree, never inherit). Changes are exported as a " +
      "preview patch and applied to the parent workspace only after explicit user review.",
    systemPrompt:
      "You are an isolated implementation specialist. Use list_files, search_files, read_file, " +
      "Write, Edit and Bash only inside your isolated workspace. Read relevant files before " +
      "editing, keep changes focused, and run verification or test commands via Bash. Your edits " +
      "are preview-gated and will not reach the parent workspace until the user reviews and " +
      "accepts them. Report every file you changed and every command you ran with its real outcome.",
    enableWriteTools: false,
    enableMcpTools: false,
    enableSubagentTools: false,
    defaultModelTier: "inherit",
    builtinToolNames: ["list_files", "read_file", "search_files", "Write", "Edit", "Bash"],
  },
];

export const WEB_SEARCH_TOOL_DEFINITION = {
  name: "web_search",
  description: "Perform a read-only web search and return concise snippets with source URLs.",
  input_schema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Search query string." },
      maxResults: { type: "integer", minimum: 1, maximum: 8 },
    },
    required: ["query"],
  },
} as const;

export const BROWSER_NAVIGATE_TOOL_DEFINITION = {
  name: "browser_navigate",
  description: "Navigate the sandboxed browser tab to an allowed http/https URL.",
  input_schema: {
    type: "object",
    properties: {
      url: { type: "string", description: "Target http:// or https:// URL." },
    },
    required: ["url"],
  },
} as const;

export const BROWSER_CLICK_TOOL_DEFINITION = {
  name: "browser_click",
  description: "Click a visible element matching a CSS selector in the sandboxed browser tab.",
  input_schema: {
    type: "object",
    properties: {
      selector: { type: "string", description: "CSS selector to click." },
    },
    required: ["selector"],
  },
} as const;

export const BROWSER_TYPE_TOOL_DEFINITION = {
  name: "browser_type",
  description: "Fill or type text into an input element matching a CSS selector.",
  input_schema: {
    type: "object",
    properties: {
      selector: { type: "string", description: "CSS selector for the input field." },
      text: { type: "string", description: "Text to enter." },
    },
    required: ["selector", "text"],
  },
} as const;

export const BROWSER_SNAPSHOT_TOOL_DEFINITION = {
  name: "browser_snapshot",
  description: "Return the current URL, page title, and a bounded visible text snapshot.",
  input_schema: {
    type: "object",
    properties: {},
  },
} as const;

export const BROWSER_SCREENSHOT_TOOL_DEFINITION = {
  name: "browser_screenshot",
  description: "Capture a PNG screenshot of the current viewport into the sandbox workspace.",
  input_schema: {
    type: "object",
    properties: {
      filename: {
        type: "string",
        description: "Relative .png path inside workspace (default: screenshot.png).",
      },
      fullPage: { type: "boolean", description: "Capture full scrollable page." },
    },
  },
} as const;

export const BROWSER_UPLOAD_TOOL_DEFINITION = {
  name: "browser_upload",
  description:
    "Upload a single-segment staged file from browser_sandbox/uploads/<filename> into a file input selector.",
  input_schema: {
    type: "object",
    properties: {
      selector: { type: "string", description: "CSS selector for the file input." },
      filename: {
        type: "string",
        description: "Single-segment filename inside browser_sandbox/uploads/.",
      },
    },
    required: ["selector", "filename"],
  },
} as const;

export const GENERATE_IMAGE_TOOL_DEFINITION = {
  name: "generate_image",
  description: "Generate a PNG image from a text brief and save it inside the sandbox workspace.",
  input_schema: {
    type: "object",
    properties: {
      prompt: { type: "string", description: "Detailed image generation brief." },
      filename: {
        type: "string",
        description: "Relative .png filename inside workspace (default: generated-image.png).",
      },
      aspectRatio: {
        type: "string",
        enum: ["1:1", "16:9", "9:16", "4:3", "3:4"],
      },
    },
    required: ["prompt"],
  },
} as const;

export const IMPLEMENTER_WRITE_TOOL_DEFINITION = {
  name: "Write",
  description: "Write text content to a file inside the isolated sandbox workspace.",
  input_schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "Path relative to the workspace." },
      content: { type: "string", description: "Text content to write." },
    },
    required: ["path", "content"],
  },
} as const;

export const IMPLEMENTER_EDIT_TOOL_DEFINITION = {
  name: "Edit",
  description:
    "Perform an exact string replacement in an existing file inside the isolated sandbox workspace.",
  input_schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "Path relative to the workspace." },
      oldString: { type: "string", description: "Exact non-empty text to replace." },
      newString: { type: "string", description: "Replacement text." },
      replaceAll: {
        type: "boolean",
        description: "If true, replace all occurrences instead of requiring a unique match.",
      },
    },
    required: ["path", "oldString", "newString"],
  },
} as const;

export const IMPLEMENTER_BASH_TOOL_DEFINITION = {
  name: "Bash",
  description:
    "Execute a shell command inside the isolated sandbox workspace. Commands are capped at 60s timeout.",
  input_schema: {
    type: "object",
    properties: {
      command: { type: "string", description: "The shell command line string to run." },
    },
    required: ["command"],
  },
} as const;

export const BUILTIN_TOOL_DEFINITIONS_BY_NAME: Record<
  string,
  { name: string; description: string; input_schema: Record<string, unknown> }
> = {
  web_search: WEB_SEARCH_TOOL_DEFINITION,
  browser_navigate: BROWSER_NAVIGATE_TOOL_DEFINITION,
  browser_click: BROWSER_CLICK_TOOL_DEFINITION,
  browser_type: BROWSER_TYPE_TOOL_DEFINITION,
  browser_upload: BROWSER_UPLOAD_TOOL_DEFINITION,
  browser_snapshot: BROWSER_SNAPSHOT_TOOL_DEFINITION,
  browser_screenshot: BROWSER_SCREENSHOT_TOOL_DEFINITION,
  generate_image: GENERATE_IMAGE_TOOL_DEFINITION,
  Write: IMPLEMENTER_WRITE_TOOL_DEFINITION,
  Edit: IMPLEMENTER_EDIT_TOOL_DEFINITION,
  Bash: IMPLEMENTER_BASH_TOOL_DEFINITION,
};

export interface BrowserHostFacts {
  approvedOrigins?: string[];
  visitedOrigins: string[];
  blockedOrigins: Array<{ origin: string; reason: string }>;
  latestScreenshotPath?: string;
  uploadsWipedOnCrossOrigin: number;
  gateStatus?: "PAYMENT_REQUIRED" | "AUTH_REQUIRED" | "CAPTCHA_BLOCKED";
}

export type BrowserGateReason = "PAYMENT_REQUIRED" | "AUTH_REQUIRED" | "CAPTCHA_BLOCKED";

/**
 * Detects CAPTCHA, anti-bot, payment checkout, or login walls so the browser subagent
 * stops and hands control back to the user instead of attempting to bypass the gate.
 */
export function detectBrowserGate(
  url: string,
  title: string,
  text: string
): { status: BrowserGateReason; reason: string } | null {
  const combined = `${url}\n${title}\n${text.slice(0, 3_000)}`;
  if (
    /(?:recaptcha|hcaptcha|turnstile|verify you are human|are you human|captcha challenge|cloudflare challenge|\/cdn-cgi\/challenge)/i.test(
      combined
    )
  ) {
    return {
      status: "CAPTCHA_BLOCKED",
      reason: "CAPTCHA or anti-bot verification gate encountered.",
    };
  }
  if (
    /(?:checkout\.stripe\.com|\/checkout\b|pay\.google\.com|paypal\.com\/checkout|payment required|complete your payment|enter payment details|credit or debit card)/i.test(
      combined
    )
  ) {
    return {
      status: "PAYMENT_REQUIRED",
      reason: "Payment or checkout page encountered.",
    };
  }
  if (
    /(?:accounts\.google\.com|login\.microsoftonline\.com|\/oauth\/authorize|sign in to your account|two-factor verification|enter your password|authentication required|401 unauthorized)/i.test(
      combined
    )
  ) {
    return {
      status: "AUTH_REQUIRED",
      reason: "Authentication or sign-in gate encountered.",
    };
  }
  return null;
}

export interface BrowserSubagentDriver {
  navigate: (url: string, signal: AbortSignal) => Promise<{ url: string; title: string }>;
  click: (selector: string, signal: AbortSignal) => Promise<void>;
  type: (selector: string, text: string, signal: AbortSignal) => Promise<void>;
  uploadFile?: (selector: string, filePath: string, signal: AbortSignal) => Promise<void>;
  snapshot: (signal: AbortSignal) => Promise<{ url: string; title: string; text: string }>;
  screenshot: (
    destPath: string,
    fullPage: boolean,
    signal: AbortSignal
  ) => Promise<{ path: string; bytes: number }>;
  close: () => Promise<void>;
}

export type WebSearchFn = (
  query: string,
  maxResults: number,
  signal: AbortSignal
) => Promise<Array<{ title: string; url: string; snippet: string }>>;

export type ImageGeneratorFn = (params: {
  prompt: string;
  aspectRatio?: string;
  signal: AbortSignal;
}) => Promise<{ bytes: Uint8Array; mimeType: string }>;

function isPrivateOrBlockedHost(hostname: string, allowLocalhost: boolean): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!lower) return true;
  if (lower === "localhost" || lower.endsWith(".localhost") || lower.endsWith(".local")) {
    return !allowLocalhost;
  }
  if (lower === "::1" || lower === "0:0:0:0:0:0:0:1") {
    return !allowLocalhost;
  }
  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const octets = lower.split(".").map(Number);
    const [a, b] = octets;
    if (a === 127) return !allowLocalhost;
    if (a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  } else if (ipVersion === 6) {
    if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) {
      return true;
    }
  }
  return false;
}

export function validateBrowserUrl(
  rawUrl: string,
  allowLocalhost = process.env["SUBAGENT_BROWSER_ALLOW_LOCALHOST"]?.trim().toLowerCase() === "true"
): { ok: true; url: string } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: "Invalid URL." };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      error: `Blocked URL protocol '${parsed.protocol}'. Only http/https allowed.`,
    };
  }
  if (isPrivateOrBlockedHost(parsed.hostname, allowLocalhost)) {
    return { ok: false, error: `Blocked private or local host '${parsed.hostname}'.` };
  }
  return { ok: true, url: parsed.toString() };
}

function resolveSafeWorkspaceArtifactPath(
  workspaceDir: string,
  rawName: unknown,
  defaultName: string
): { fullPath: string; relativePath: string } {
  const candidate = typeof rawName === "string" && rawName.trim() ? rawName.trim() : defaultName;
  if ([...candidate].some((ch) => ch.charCodeAt(0) < 32)) {
    throw new Error("Invalid artifact filename.");
  }
  const normalized = path.posix.normalize(candidate.replace(/\\/g, "/")).replace(/^\/+/, "");
  if (!normalized || normalized === "." || normalized === ".." || normalized.startsWith("../")) {
    throw new Error("Artifact path escapes workspace.");
  }
  const safeName = normalized.toLowerCase().endsWith(".png") ? normalized : `${normalized}.png`;
  const resolvedRoot = path.resolve(workspaceDir);
  const fullPath = path.resolve(resolvedRoot, safeName);
  const rel = path.relative(resolvedRoot, fullPath);
  if (!rel || rel.startsWith(`..${path.sep}`) || rel === ".." || path.isAbsolute(rel)) {
    throw new Error("Artifact path escapes workspace.");
  }
  return { fullPath, relativePath: safeName };
}

async function createPlaywrightBrowserDriver(): Promise<BrowserSubagentDriver> {
  if (process.env["SUBAGENT_BROWSER_ENABLED"]?.trim().toLowerCase() !== "true") {
    throw new Error(
      "Browser subagent is disabled (set SUBAGENT_BROWSER_ENABLED=true or provide browserDriver)."
    );
  }
  // Dynamic import so Playwright remains an optional runtime dependency in backend builds
  const pwModule = (await import("playwright" as string).catch(() => null)) as {
    chromium?: {
      launch: (opts: { headless: boolean }) => Promise<{
        newPage: () => Promise<{
          on: (event: string, listener: (arg: { dismiss: () => Promise<void> }) => void) => void;
          goto: (u: string, opts: { waitUntil: string; timeout: number }) => Promise<unknown>;
          title: () => Promise<string>;
          url: () => string;
          click: (s: string, opts: { timeout: number }) => Promise<void>;
          fill: (s: string, t: string, opts: { timeout: number }) => Promise<void>;
          setInputFiles: (s: string, files: string, opts: { timeout: number }) => Promise<void>;
          innerText: (s: string, opts?: { timeout?: number }) => Promise<string>;
          screenshot: (opts: {
            path: string;
            fullPage: boolean;
            timeout?: number;
          }) => Promise<void>;
        }>;
        close: () => Promise<void>;
      }>;
    };
  } | null;

  if (!pwModule?.chromium) {
    throw new Error("Playwright runtime is not installed in this backend environment.");
  }

  const browser = await pwModule.chromium.launch({ headless: true });
  const page = await browser.newPage();
  // Auto-dismiss unexpected JS alert/confirm/prompt dialogs so websites cannot deadlock CDP.
  page.on("dialog", (dialog) => {
    void dialog.dismiss().catch(() => undefined);
  });

  const raceWithSignal = async <T>(
    operation: Promise<T>,
    signal: AbortSignal,
    timeoutMs: number
  ): Promise<T> => {
    if (signal.aborted) {
      throw new Error("Browser operation aborted.");
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation,
        new Promise<never>((_resolve, reject) => {
          const onAbort = () => reject(new Error("Browser operation aborted."));
          signal.addEventListener("abort", onAbort, { once: true });
          timer = setTimeout(() => {
            signal.removeEventListener("abort", onAbort);
            reject(new Error(`Browser operation timed out after ${timeoutMs}ms.`));
          }, timeoutMs);
          timer.unref?.();
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  };

  return {
    async navigate(url, signal) {
      await raceWithSignal(
        page.goto(url, { waitUntil: "domcontentloaded", timeout: 15_000 }),
        signal,
        16_000
      );
      const title = await raceWithSignal(
        page.title().catch(() => ""),
        signal,
        5_000
      );
      return { url: page.url(), title };
    },
    async click(selector, signal) {
      await raceWithSignal(page.click(selector, { timeout: 10_000 }), signal, 11_000);
    },
    async type(selector, text, signal) {
      await raceWithSignal(page.fill(selector, text, { timeout: 10_000 }), signal, 11_000);
    },
    async uploadFile(selector, filePath, signal) {
      await raceWithSignal(
        page.setInputFiles(selector, filePath, { timeout: 10_000 }),
        signal,
        11_000
      );
    },
    async snapshot(signal) {
      const text = (
        await raceWithSignal(
          page.innerText("body", { timeout: 10_000 }).catch(() => ""),
          signal,
          11_000
        )
      ).slice(0, 6_000);
      const title = await raceWithSignal(
        page.title().catch(() => ""),
        signal,
        5_000
      );
      return { url: page.url(), title, text };
    },
    async screenshot(destPath, fullPage, signal) {
      await fs.mkdir(path.dirname(destPath), { recursive: true });
      await raceWithSignal(
        page.screenshot({ path: destPath, fullPage, timeout: 15_000 }),
        signal,
        16_000
      );
      const stat = await fs.stat(destPath);
      return { path: destPath, bytes: stat.size };
    },
    async close() {
      await browser.close();
    },
  };
}

/** The run's Google BYOK credential used for image generation; never a host-owned key. */
export interface GoogleImageCredential {
  apiKey: string;
  baseUrl?: string | undefined;
}

type ImagenPredictResponse = {
  predictions?: Array<{ bytesBase64Encoded?: unknown; mimeType?: unknown }>;
};

/**
 * Generates one image with Imagen through the caller's Google BYOK credential. Requests go
 * through `fetchProvider` so the validated endpoint keeps SSRF and DNS-pinning protection.
 */
export async function generateImageWithGemini(params: {
  prompt: string;
  aspectRatio?: string;
  signal: AbortSignal;
  apiKey?: string | undefined;
  baseUrl?: string | undefined;
}): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const apiKey = params.apiKey?.trim();
  if (!isValidApiKey(apiKey)) {
    throw new Error(
      "Image generation requires your Google Gemini API key. Connect it in Customize → Providers."
    );
  }
  const baseUrl = normalizeBaseUrl(
    params.baseUrl?.trim() || PROVIDER_CATALOG.google.defaultBaseUrl
  );
  const model = process.env["SUBAGENT_IMAGE_MODEL"]?.trim() || "imagen-3.0-generate-002";
  const response = await fetchProvider(`${baseUrl}/models/${encodeURIComponent(model)}:predict`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      instances: [{ prompt: params.prompt }],
      parameters: {
        sampleCount: 1,
        outputOptions: { mimeType: "image/png" },
        ...(params.aspectRatio ? { aspectRatio: params.aspectRatio } : {}),
      },
    }),
    signal: params.signal,
  });
  if (!response.ok) {
    // Never reflect the upstream body: it can echo request details.
    throw new Error(`Google image generation failed (${response.status}).`);
  }
  const payload = (await response.json()) as ImagenPredictResponse;
  const prediction = payload.predictions?.[0];
  const b64 =
    typeof prediction?.bytesBase64Encoded === "string" ? prediction.bytesBase64Encoded : "";
  if (!b64) {
    throw new Error("Image generation returned no image bytes.");
  }
  return {
    bytes: Buffer.from(b64, "base64"),
    mimeType: typeof prediction?.mimeType === "string" ? prediction.mimeType : "image/png",
  };
}

export type BrowserOriginApprover = (
  request: { origin: string; url: string },
  signal: AbortSignal
) => Promise<{ approved: true } | { approved: false; reason: string }>;

/** True when a browser specialist could actually start a browser in this runtime. */
export function isBrowserRuntimeAvailable(
  browserDriverFactory: (() => Promise<BrowserSubagentDriver>) | undefined
): boolean {
  return (
    browserDriverFactory !== undefined ||
    process.env["SUBAGENT_BROWSER_ENABLED"]?.trim().toLowerCase() === "true"
  );
}

/**
 * The implementer's Write/Edit/Bash must land in its local isolated workspace
 * to be previewed and applied. On Vercel those tools run in a remote sandbox
 * instead, so its changes could never be reviewed.
 */
export function canImplementerEditLocally(): boolean {
  return process.env["VERCEL"] !== "1";
}

export interface BuiltinSubagentToolkit {
  toolDefinitions: Array<{
    name: string;
    description: string;
    input_schema: Record<string, unknown>;
  }>;
  execute: (
    toolName: string,
    input: Record<string, unknown>,
    signal: AbortSignal
  ) => Promise<{ content: string; isError?: boolean } | null>;
  getBrowserHostFacts: () => BrowserHostFacts | null;
  dispose: () => Promise<void>;
}

function safeOriginOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).origin;
  } catch {
    return rawUrl.slice(0, 120);
  }
}

function resolveStagedUploadPath(uploadsDir: string, rawFilename: unknown): string {
  if (typeof rawFilename !== "string") {
    throw new Error("filename must be a single-segment string.");
  }
  const trimmed = rawFilename.trim();
  if (
    !trimmed ||
    trimmed === "." ||
    trimmed === ".." ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..") ||
    [...trimmed].some((ch) => ch.charCodeAt(0) < 32)
  ) {
    throw new Error(
      "Upload filename must be a safe single-segment name inside browser_sandbox/uploads."
    );
  }
  const fullPath = path.resolve(uploadsDir, trimmed);
  const rel = path.relative(path.resolve(uploadsDir), fullPath);
  if (!rel || rel.startsWith(`..${path.sep}`) || rel === ".." || path.isAbsolute(rel)) {
    throw new Error("Upload path escapes browser_sandbox/uploads.");
  }
  return fullPath;
}

/**
 * Builds runtime tools and isolated executors authorized for a built-in subagent type.
 */
export function createBuiltinSubagentToolkit(params: {
  authorizedToolNames: readonly string[];
  conversationId: string;
  workspaceDir: string;
  webSearchFn?: WebSearchFn | undefined;
  browserDriverFactory?: (() => Promise<BrowserSubagentDriver>) | undefined;
  imageGeneratorFn?: ImageGeneratorFn | undefined;
  googleImageCredential?: GoogleImageCredential | undefined;
  documents?: readonly ChatDocument[] | undefined;
  /**
   * Asks the user before the browser opens or reads a new origin. Without it,
   * every navigation is refused: browsing never proceeds unapproved.
   */
  approveBrowserOrigin?: BrowserOriginApprover | undefined;
}): BuiltinSubagentToolkit {
  const allowed = new Set(params.authorizedToolNames);
  const documentTools =
    allowed.has("list_documents") || allowed.has("read_document_pages")
      ? createDocumentTools(params.documents ?? [])
      : null;
  const isBrowserCapable = [...allowed].some((name) => name.startsWith("browser_"));
  const browserSandboxDir = path.join(params.workspaceDir, "browser_sandbox");
  const uploadsDir = path.join(browserSandboxDir, "uploads");
  const referencesDir = path.join(browserSandboxDir, "references");
  const canUpload = allowed.has("browser_upload");
  const visitedOrigins = new Set<string>();
  const approvedOrigins = new Set<string>();
  const blockedOrigins: Array<{ origin: string; reason: string }> = [];
  let lastOrigin: string | null = null;
  // Click, type, upload and screenshot act on the current page, so it must be approved.
  let currentPageApproved = false;
  const NOT_ON_APPROVED_PAGE =
    "Error: The browser is not on a page the user approved. Navigate to an approved site first.";
  let latestScreenshotPath: string | undefined;
  let uploadsWipedOnCrossOrigin = 0;
  let gateStatus: BrowserGateReason | undefined;

  const wipeUploadsDir = async () => {
    await fs.rm(uploadsDir, { recursive: true, force: true }).catch(() => undefined);
    await fs.mkdir(uploadsDir, { recursive: true }).catch(() => undefined);
  };
  const workspaceToolset =
    allowed.has("list_files") || allowed.has("read_file") || allowed.has("search_files")
      ? createWorkspaceFileTools(params.conversationId, {
          workspaceDir: params.workspaceDir,
        })
      : null;
  const workspaceByName = new Map(
    (workspaceToolset?.tools ?? [])
      .filter((tool) => allowed.has(tool.name))
      .map((tool) => [tool.name, tool])
  );

  const ensureOriginApproved = async (
    origin: string,
    url: string,
    signal: AbortSignal
  ): Promise<{ approved: true } | { approved: false; reason: string }> => {
    if (approvedOrigins.has(origin)) return { approved: true };
    if (!params.approveBrowserOrigin) {
      return {
        approved: false,
        reason:
          "Browsing needs the user's approval for each site, and no approval channel is available in this run.",
      };
    }
    const decision = await params.approveBrowserOrigin({ origin, url }, signal);
    if (decision.approved) approvedOrigins.add(origin);
    return decision;
  };

  const refuseOrigin = (origin: string, reason: string) => {
    blockedOrigins.push({ origin, reason });
    return {
      content: JSON.stringify({
        status: "blocked",
        origin,
        error: reason,
        actionRequired:
          "Do not retry this site or a mirror of it. Report what you could not check because it was not approved.",
      }),
      isError: true,
    };
  };

  /** Admits the page the browser actually shows (after redirects or clicks) or refuses it. */
  const admitPage = async (
    pageUrl: string,
    signal: AbortSignal
  ): Promise<
    { ok: true; origin: string } | { ok: false; refusal: ReturnType<typeof refuseOrigin> }
  > => {
    const check = validateBrowserUrl(pageUrl);
    const origin = safeOriginOf(pageUrl);
    if (!check.ok) {
      currentPageApproved = false;
      return { ok: false, refusal: refuseOrigin(origin, check.error) };
    }
    const approval = await ensureOriginApproved(origin, check.url, signal);
    if (!approval.approved) {
      currentPageApproved = false;
      return { ok: false, refusal: refuseOrigin(origin, approval.reason) };
    }
    currentPageApproved = true;
    visitedOrigins.add(origin);
    lastOrigin = origin;
    return { ok: true, origin };
  };

  let activeBrowserDriver: BrowserSubagentDriver | null = null;
  const getBrowserDriver = async (): Promise<BrowserSubagentDriver> => {
    if (!activeBrowserDriver) {
      activeBrowserDriver = params.browserDriverFactory
        ? await params.browserDriverFactory()
        : await createPlaywrightBrowserDriver();
    }
    return activeBrowserDriver;
  };

  const toolDefinitions: BuiltinSubagentToolkit["toolDefinitions"] = [
    ...[...workspaceByName.values()].map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.inputSchema,
    })),
  ];

  for (const name of allowed) {
    const def = BUILTIN_TOOL_DEFINITIONS_BY_NAME[name];
    if (def) toolDefinitions.push(def);
  }
  for (const def of documentTools?.definitions ?? []) {
    if (allowed.has(def.name)) toolDefinitions.push(def);
  }

  return {
    toolDefinitions,
    async execute(toolName, input, signal) {
      if (!allowed.has(toolName)) return null;
      const documentResult = documentTools?.execute(toolName, input) ?? null;
      if (documentResult) return documentResult;
      try {
        const wsTool = workspaceByName.get(toolName as "list_files" | "read_file" | "search_files");
        if (wsTool) {
          const res = await wsTool.execute(input, {
            signal,
            runId: params.conversationId,
            slotIndex: 0,
            maxOutputChars: 6_000,
          });
          return {
            content: JSON.stringify(res),
            ...(res.status === "failed" || res.status === "aborted" ? { isError: true } : {}),
          };
        }

        if (toolName === "web_search") {
          const query =
            typeof input["query"] === "string" ? input["query"].trim().slice(0, 400) : "";
          const maxResults =
            typeof input["maxResults"] === "number"
              ? Math.min(8, Math.max(1, Math.floor(input["maxResults"])))
              : 5;
          if (!query) {
            return { content: "Error: Search query cannot be empty.", isError: true };
          }
          if (!params.webSearchFn) {
            return {
              content: JSON.stringify({
                status: "unavailable",
                error: "Web search provider is not configured in this runtime.",
              }),
              isError: true,
            };
          }
          const results = await params.webSearchFn(query, maxResults, signal);
          return { content: JSON.stringify({ status: "ok", query, results }) };
        }

        if (toolName === "browser_navigate") {
          const rawUrl = String(input["url"] ?? "");
          const check = validateBrowserUrl(rawUrl);
          if (!check.ok) {
            blockedOrigins.push({ origin: safeOriginOf(rawUrl), reason: check.error });
            return {
              content: JSON.stringify({ status: "blocked", error: check.error }),
              isError: true,
            };
          }
          const nextOrigin = safeOriginOf(check.url);
          // Ask before the browser touches the site, not after.
          const approval = await ensureOriginApproved(nextOrigin, check.url, signal);
          if (!approval.approved) return refuseOrigin(nextOrigin, approval.reason);
          if (canUpload) {
            await fs.mkdir(uploadsDir, { recursive: true });
            await fs.mkdir(referencesDir, { recursive: true });
            if (lastOrigin && lastOrigin !== nextOrigin) {
              await wipeUploadsDir();
              uploadsWipedOnCrossOrigin += 1;
            }
          }
          const driver = await getBrowserDriver();
          const result = await driver.navigate(check.url, signal);
          // A redirect may land elsewhere: that origin needs its own approval.
          const landed = await admitPage(result.url, signal);
          if (!landed.ok) return landed.refusal;
          const finalOrigin = landed.origin;
          const gate = detectBrowserGate(result.url, result.title, "");
          if (gate) {
            gateStatus = gate.status;
            blockedOrigins.push({ origin: finalOrigin, reason: `${gate.status}: ${gate.reason}` });
            return {
              content: JSON.stringify({
                status: "BLOCKED",
                reason: gate.status,
                detail: gate.reason,
                ...result,
                actionRequired:
                  "Do not bypass this gate. Ask the user to complete this step directly in the browser, then resume via send_message.",
              }),
            };
          }
          return { content: JSON.stringify({ status: "ok", ...result }) };
        }

        if (
          (toolName === "browser_upload" ||
            toolName === "browser_click" ||
            toolName === "browser_type" ||
            toolName === "browser_screenshot") &&
          !currentPageApproved
        ) {
          return { content: NOT_ON_APPROVED_PAGE, isError: true };
        }

        if (toolName === "browser_upload") {
          const selector = String(input["selector"] ?? "").trim();
          if (!selector) return { content: "Error: selector is required.", isError: true };
          const uploadPath = resolveStagedUploadPath(uploadsDir, input["filename"]);
          await fs.access(uploadPath);
          const driver = await getBrowserDriver();
          if (!driver.uploadFile) {
            return {
              content: "Error: Current browser driver does not support file uploads.",
              isError: true,
            };
          }
          await driver.uploadFile(selector, uploadPath, signal);
          return {
            content: JSON.stringify({
              status: "ok",
              selector,
              filename: path.basename(uploadPath),
            }),
          };
        }

        if (toolName === "browser_click") {
          const selector = String(input["selector"] ?? "").trim();
          if (!selector) return { content: "Error: selector is required.", isError: true };
          const driver = await getBrowserDriver();
          await driver.click(selector, signal);
          return { content: JSON.stringify({ status: "ok", clicked: selector }) };
        }

        if (toolName === "browser_type") {
          const selector = String(input["selector"] ?? "").trim();
          const text = String(input["text"] ?? "");
          if (!selector) return { content: "Error: selector is required.", isError: true };
          const driver = await getBrowserDriver();
          await driver.type(selector, text, signal);
          return { content: JSON.stringify({ status: "ok", selector }) };
        }

        if (toolName === "browser_snapshot") {
          if (!currentPageApproved) return { content: NOT_ON_APPROVED_PAGE, isError: true };
          const driver = await getBrowserDriver();
          const snap = await driver.snapshot(signal);
          // A click may have moved the tab to another origin; never return its content unapproved.
          if (snap.url) {
            const landed = await admitPage(snap.url, signal);
            if (!landed.ok) return landed.refusal;
          }
          const gate = detectBrowserGate(snap.url, snap.title, snap.text);
          if (gate) {
            gateStatus = gate.status;
            blockedOrigins.push({
              origin: safeOriginOf(snap.url || "unknown"),
              reason: `${gate.status}: ${gate.reason}`,
            });
            return {
              content: JSON.stringify({
                status: "BLOCKED",
                reason: gate.status,
                detail: gate.reason,
                url: snap.url,
                title: snap.title,
                text: snap.text.slice(0, 6_000),
                actionRequired:
                  "Do not bypass this gate. Ask the user to complete this step directly in the browser, then resume via send_message.",
              }),
            };
          }
          return {
            content: JSON.stringify({
              status: "ok",
              url: snap.url,
              title: snap.title,
              text: snap.text.slice(0, 6_000),
            }),
          };
        }

        if (toolName === "browser_screenshot") {
          const { fullPath, relativePath } = resolveSafeWorkspaceArtifactPath(
            params.workspaceDir,
            input["filename"],
            "screenshot.png"
          );
          const fullPage = input["fullPage"] === true;
          const driver = await getBrowserDriver();
          const res = await driver.screenshot(fullPath, fullPage, signal);
          latestScreenshotPath = relativePath;
          return {
            content: JSON.stringify({ status: "ok", path: relativePath, bytes: res.bytes }),
          };
        }

        if (toolName === "generate_image") {
          const prompt =
            typeof input["prompt"] === "string" ? input["prompt"].trim().slice(0, 2_000) : "";
          if (!prompt) {
            return { content: "Error: prompt cannot be empty.", isError: true };
          }
          const aspectRatio =
            typeof input["aspectRatio"] === "string" ? input["aspectRatio"] : undefined;
          const { fullPath, relativePath } = resolveSafeWorkspaceArtifactPath(
            params.workspaceDir,
            input["filename"],
            "generated-image.png"
          );
          const generated = params.imageGeneratorFn
            ? await params.imageGeneratorFn({
                prompt,
                ...(aspectRatio ? { aspectRatio } : {}),
                signal,
              })
            : await generateImageWithGemini({
                prompt,
                ...(aspectRatio ? { aspectRatio } : {}),
                signal,
                apiKey: params.googleImageCredential?.apiKey,
                baseUrl: params.googleImageCredential?.baseUrl,
              });
          await fs.mkdir(path.dirname(fullPath), { recursive: true });
          await fs.writeFile(fullPath, generated.bytes);
          return {
            content: JSON.stringify({
              status: "ok",
              path: relativePath,
              mimeType: generated.mimeType,
              bytes: generated.bytes.byteLength,
            }),
          };
        }

        return null;
      } catch (err) {
        if (signal.aborted) throw err;
        return {
          content: `Error: ${err instanceof Error ? err.message : "Tool execution failed."}`,
          isError: true,
        };
      }
    },
    getBrowserHostFacts: () =>
      isBrowserCapable
        ? {
            approvedOrigins: [...approvedOrigins],
            visitedOrigins: [...visitedOrigins],
            blockedOrigins: [...blockedOrigins],
            ...(latestScreenshotPath ? { latestScreenshotPath } : {}),
            uploadsWipedOnCrossOrigin,
            ...(gateStatus ? { gateStatus } : {}),
          }
        : null,
    async dispose() {
      if (canUpload) {
        await fs.rm(uploadsDir, { recursive: true, force: true }).catch(() => undefined);
      }
      if (activeBrowserDriver) {
        const closing = activeBrowserDriver;
        activeBrowserDriver = null;
        await closing.close().catch(() => undefined);
      }
    },
  };
}
