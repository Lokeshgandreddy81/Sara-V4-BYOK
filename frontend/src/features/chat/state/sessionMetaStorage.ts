import type { ChatMessage, SwarmMode } from "../components/chatTypes";
import type { SandboxPolicyMode } from "./permissionGate";

export interface ForkLineageEntry {
  parentId: string;
  parentTitle: string;
}

export interface RevertSnapshot {
  messages: ChatMessage[];
  prompt: string;
  revertedMessageId?: string;
}

export interface SessionRevertStack {
  undo: RevertSnapshot[];
  redo: RevertSnapshot[];
}

export interface PersistedSessionMeta {
  forkLineageById: Record<string, ForkLineageEntry>;
  sharedConversationIds: Record<string, boolean>;
  revertStackBySession: Record<string, SessionRevertStack>;
  sandboxPolicyBySession: Record<string, SandboxPolicyMode>;
  swarmModeBySession: Record<string, SwarmMode>;
  defaultSandboxPolicy: SandboxPolicyMode;
  defaultSwarmMode: SwarmMode;
}

const STORAGE_PREFIX = "sara.chat.sessionMeta.v1";

const VALID_SANDBOX_POLICIES = new Set<SandboxPolicyMode>(["ask", "auto"]);
const VALID_SWARM_MODES = new Set<SwarmMode>(["auto", "swarm", "off", "plan"]);

function isSandboxPolicyMode(value: unknown): value is SandboxPolicyMode {
  return typeof value === "string" && VALID_SANDBOX_POLICIES.has(value as SandboxPolicyMode);
}

function isSwarmMode(value: unknown): value is SwarmMode {
  return typeof value === "string" && VALID_SWARM_MODES.has(value as SwarmMode);
}

function sanitizeSandboxPolicyMap(value: unknown): Record<string, SandboxPolicyMode> {
  if (!value || typeof value !== "object") return {};
  const result: Record<string, SandboxPolicyMode> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (isSandboxPolicyMode(entry)) {
      result[key] = entry;
    }
  }
  return result;
}

function sanitizeSwarmModeMap(value: unknown): Record<string, SwarmMode> {
  if (!value || typeof value !== "object") return {};
  const result: Record<string, SwarmMode> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (isSwarmMode(entry)) {
      result[key] = entry;
    }
  }
  return result;
}

function getStorageKey(userId?: string | null): string {
  return `${STORAGE_PREFIX}:${userId?.trim() || "guest"}`;
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function createEmptySessionMeta(): PersistedSessionMeta {
  return {
    forkLineageById: {},
    sharedConversationIds: {},
    revertStackBySession: {},
    sandboxPolicyBySession: {},
    swarmModeBySession: {},
    defaultSandboxPolicy: "ask",
    defaultSwarmMode: "auto",
  };
}

export function resolveSessionSandboxPolicy(
  meta: Pick<PersistedSessionMeta, "sandboxPolicyBySession" | "defaultSandboxPolicy">,
  sessionKey: string
): SandboxPolicyMode {
  const fromSession = meta.sandboxPolicyBySession[sessionKey];
  if (isSandboxPolicyMode(fromSession)) return fromSession;
  return isSandboxPolicyMode(meta.defaultSandboxPolicy) ? meta.defaultSandboxPolicy : "ask";
}

export function resolveSessionSwarmMode(
  meta: Pick<PersistedSessionMeta, "swarmModeBySession" | "defaultSwarmMode">,
  sessionKey: string
): SwarmMode {
  const fromSession = meta.swarmModeBySession[sessionKey];
  if (isSwarmMode(fromSession)) return fromSession;
  return isSwarmMode(meta.defaultSwarmMode) ? meta.defaultSwarmMode : "auto";
}

export function loadPersistedSessionMeta(userId?: string | null): PersistedSessionMeta {
  const storage = getSafeLocalStorage();
  if (!storage) return createEmptySessionMeta();
  try {
    const raw = storage.getItem(getStorageKey(userId));
    if (!raw) return createEmptySessionMeta();
    const parsed = JSON.parse(raw) as Partial<PersistedSessionMeta>;
    return {
      forkLineageById:
        parsed && typeof parsed.forkLineageById === "object" && parsed.forkLineageById !== null
          ? parsed.forkLineageById
          : {},
      sharedConversationIds:
        parsed &&
        typeof parsed.sharedConversationIds === "object" &&
        parsed.sharedConversationIds !== null
          ? parsed.sharedConversationIds
          : {},
      revertStackBySession:
        parsed &&
        typeof parsed.revertStackBySession === "object" &&
        parsed.revertStackBySession !== null
          ? parsed.revertStackBySession
          : {},
      sandboxPolicyBySession: sanitizeSandboxPolicyMap(parsed?.sandboxPolicyBySession),
      swarmModeBySession: sanitizeSwarmModeMap(parsed?.swarmModeBySession),
      defaultSandboxPolicy: isSandboxPolicyMode(parsed?.defaultSandboxPolicy)
        ? parsed.defaultSandboxPolicy
        : "ask",
      defaultSwarmMode: isSwarmMode(parsed?.defaultSwarmMode) ? parsed.defaultSwarmMode : "auto",
    };
  } catch {
    return createEmptySessionMeta();
  }
}

export function savePersistedSessionMeta(
  userId: string | null | undefined,
  meta: PersistedSessionMeta
): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;
  try {
    storage.setItem(getStorageKey(userId), JSON.stringify(meta));
  } catch {
    /* ignore storage quota or private-mode errors */
  }
}
