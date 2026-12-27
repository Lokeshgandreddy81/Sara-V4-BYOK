import { getSupabaseAccessToken } from "../../../app/integrations/supabaseAuth";
import { uploadBlobForProcessing } from "../../../app/files/storageUploads";

export type SkillScope = "builtin" | "org" | "user" | "directory";

export interface SkillItem {
  id: string;
  name: string;
  description: string;
  scope: SkillScope;
  version: number;
  ownerId?: string | null;
  orgId?: string | null;
  icon?: string | null;
  author?: string | null;
  sourceLabel?: string | null;
  changelog?: string | null;
  toolsRequired?: string[] | null;
  categories?: string[] | null;
  approvalStatus?: string;
  source?: "direct" | "project";
  explicitlySelected?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface SkillDetail extends SkillItem {
  files: Array<{
    id: string;
    relativePath: string;
    sizeBytes: number;
    sha256: string;
  }>;
}

export interface SkillVersion {
  id: string;
  version: number;
  changelog: string | null;
  fileManifest: unknown[];
  createdAt: number;
}

export interface SkillContents extends SkillItem {
  categories: string[];
  agents: Array<{
    id: string;
    name: string;
    description: string;
    tools: string[];
    systemPrompt: string;
  }>;
  files: Array<{
    relativePath: string;
    sizeBytes: number;
    sha256: string;
    isText: boolean;
    /** The text, with codes in the place of characters that nobody would see. */
    content: string | null;
    /** Whether only the beginning is shown. */
    isCut: boolean;
  }>;
  /** Stands for exactly these files. Whoever trusts the skill sends it back. */
  digest: string;
  /** What stands out in the files. None of it proves that a skill is safe. */
  findings: SkillFinding[];
}

export interface SkillFinding {
  title: string;
  path: string;
  line?: number;
  excerpt?: string;
  count?: number;
  /** False when it only explains something. */
  isWarning: boolean;
}

export interface SkillAnalytics {
  topSkills: Array<{ skill: string; callCount: number; failureCount: number }>;
  callsPerDay: Array<{ date: string; calls: number }>;
  failureRate: number;
  totalCalls: number;
  totalToolLoops: number;
  averageIterations: number;
}

const LOCAL_SKILLS_PREFIX = "openedup_skills_";

/** Chats the server doesn't know: their skills are kept in the browser until they are saved. */
function isLocalConversation(conversationId: string): boolean {
  return (
    conversationId === "default" ||
    conversationId === "guest-chat" ||
    conversationId.startsWith("draft:") ||
    conversationId.startsWith("chat-")
  );
}

function localConversationSkillsKey(conversationId: string, userId?: string | null): string {
  const ownerScope = userId ? `${encodeURIComponent(userId)}_` : "";
  return `${LOCAL_SKILLS_PREFIX}${ownerScope}${conversationId}`;
}

/**
 * Independent safe fetch: attaches a Supabase access token if available,
 * but never throws or requires authentication so features can be tested freely.
 */
async function safeFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  expectedUserId?: string | null
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (expectedUserId) headers.set("X-Expected-User-Id", expectedUserId);
  try {
    const token = await getSupabaseAccessToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
  } catch {
    // Auth optional for independent feature testing
  }
  return fetch(input, { ...init, headers });
}

async function errorOf(res: Response, fallback: string): Promise<Error> {
  const { error } = (await res.json().catch(() => ({}))) as { error?: string };
  return new Error(error || fallback);
}

export async function getSkills(
  params?: { scope?: string; q?: string },
  userId?: string | null
): Promise<SkillItem[]> {
  const query = new URLSearchParams();
  if (params?.scope) query.set("scope", params.scope);
  if (params?.q) query.set("q", params.q);

  const url = `/api/skills${query.toString() ? `?${query.toString()}` : ""}`;
  const res = await safeFetch(url, {}, userId);
  if (!res.ok) throw new Error(`Failed to load skills (${res.status})`);
  const data = await res.json();
  return data.skills || [];
}

export async function getDirectorySkills(
  params?: {
    category?: string;
    q?: string;
  },
  userId?: string | null
): Promise<SkillItem[]> {
  const query = new URLSearchParams();
  if (params?.category) query.set("category", params.category);
  if (params?.q) query.set("q", params.q);

  const url = `/api/directory/skills${query.toString() ? `?${query.toString()}` : ""}`;
  const res = await safeFetch(url, {}, userId);
  if (!res.ok) throw new Error(`Failed to load directory skills (${res.status})`);
  const data = await res.json();
  return data.skills || [];
}

export async function getDirectoryCategories(
  userId?: string | null
): Promise<Array<{ id: string; name: string; description: string }>> {
  const res = await safeFetch("/api/directory/categories", {}, userId);
  if (!res.ok) return [];
  const data = await res.json();
  return data.categories || [];
}

export async function addDirectorySkillToLibrary(
  id: string,
  userId?: string | null
): Promise<SkillItem> {
  const res = await safeFetch(
    `/api/directory/skills/${encodeURIComponent(id)}/add-to-library`,
    {
      method: "POST",
    },
    userId
  );
  if (!res.ok) throw new Error("Failed to add skill to library");
  const data = await res.json();
  return data.skill;
}

export async function getSkillVersions(
  id: string,
  userId?: string | null
): Promise<SkillVersion[]> {
  const res = await safeFetch(`/api/skills/${encodeURIComponent(id)}/versions`, {}, userId);
  if (!res.ok) return [];
  const data = await res.json();
  return data.versions || [];
}

export async function getSkillContents(id: string, userId?: string | null): Promise<SkillContents> {
  const res = await safeFetch(`/api/skills/${encodeURIComponent(id)}/contents`, {}, userId);
  if (!res.ok) throw await errorOf(res, "Failed to load skill contents");
  const data = await res.json();
  return data.skill;
}

export async function getSkill(id: string, userId?: string | null): Promise<SkillDetail> {
  const res = await safeFetch(`/api/skills/${encodeURIComponent(id)}`, {}, userId);
  if (!res.ok) throw new Error(`Failed to load skill (${res.status})`);
  const data = await res.json();
  return data.skill;
}

export async function uploadSkill(
  file: File,
  scope: SkillScope = "user",
  userId?: string | null,
  uploadBlob: typeof uploadBlobForProcessing = uploadBlobForProcessing
): Promise<SkillItem> {
  const storagePath = await uploadBlob(file, file.name, "skill-package", userId ?? undefined);

  const res = await safeFetch(
    "/api/skills",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storagePath, fileName: file.name, scope }),
    },
    userId
  );

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `Upload failed with status ${res.status}`);
  }

  const data = await res.json();
  return data.skill;
}

export async function submitSkillForReview(
  id: string,
  targetScope?: string,
  userId?: string | null
): Promise<SkillItem> {
  const res = await safeFetch(
    `/api/skills/${encodeURIComponent(id)}/submit-review`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetScope }),
    },
    userId
  );
  if (!res.ok) throw await errorOf(res, "Failed to submit skill for review");
  const data = await res.json();
  return data.skill;
}

/** Turns on exactly what the person has seen. The server refuses if the skill has changed since. */
async function approveVersion(
  action: "trust" | "approve",
  { id, version, digest }: SkillContents,
  userId?: string | null
): Promise<SkillItem> {
  const res = await safeFetch(
    `/api/skills/${encodeURIComponent(id)}/${action}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version, digest }),
    },
    userId
  );
  if (!res.ok) throw await errorOf(res, "The skill could not be turned on.");
  return (await res.json()).skill;
}

/** For a skill of one's own that came from outside. */
export const trustSkill = (skill: SkillContents, userId?: string | null) =>
  approveVersion("trust", skill, userId);

/** For a skill that someone has submitted to an admin. */
export const approveSkill = (skill: SkillContents, userId?: string | null) =>
  approveVersion("approve", skill, userId);

export async function rejectSkill(
  id: string,
  reason: string,
  userId?: string | null
): Promise<SkillItem> {
  const res = await safeFetch(
    `/api/skills/${encodeURIComponent(id)}/reject`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    },
    userId
  );
  if (!res.ok) throw new Error("Failed to reject skill");
  const data = await res.json();
  return data.skill;
}

export async function getAdminQueue(userId?: string | null): Promise<SkillItem[]> {
  const res = await safeFetch("/api/admin/skills/queue", {}, userId);
  if (!res.ok) return [];
  const data = await res.json();
  return data.queue || [];
}

export async function validateSkillDraft(
  draft: {
    name: string;
    description: string;
    skillMd: string;
    files?: Array<{ relativePath: string; content: string }>;
  },
  userId?: string | null
): Promise<{
  valid: boolean;
  errors: string[];
  quality: { score: "poor" | "fair" | "good"; hint: string; suggestions: string[] };
}> {
  const res = await safeFetch(
    "/api/skills/validate",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    },
    userId
  );
  if (!res.ok) {
    return {
      valid: false,
      errors: ["Validation request failed"],
      quality: { score: "poor", hint: "Unable to evaluate quality", suggestions: [] },
    };
  }
  return res.json();
}

export async function createSkillFromJson(
  payload: {
    name: string;
    description: string;
    skillMd: string;
    files?: Array<{ relativePath: string; content: string }>;
    scope?: SkillScope;
    approvalStatus?: "draft" | "pending_review" | "approved";
  },
  userId?: string | null
): Promise<SkillItem> {
  const res = await safeFetch(
    "/api/skills",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    userId
  );
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `Creation failed with status ${res.status}`);
  }
  const data = await res.json();
  return data.skill;
}

export async function testScratchSkill(
  draft: {
    name: string;
    description: string;
    skillMd: string;
    files?: Array<{ relativePath: string; content: string }>;
  },
  prompt: string,
  userId?: string | null
): Promise<{
  success: boolean;
  scratchConversationId: string;
  toolTraces: Array<{
    toolName: string;
    input: Record<string, unknown>;
    output: string;
    isError: boolean;
  }>;
  finalText: string;
  iterations: number;
}> {
  const res = await safeFetch(
    "/api/skills/test-scratch",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draft, prompt }),
    },
    userId
  );
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `Scratch test failed with status ${res.status}`);
  }
  return res.json();
}

export async function getSkillsAnalytics(
  days = 30,
  userId?: string | null
): Promise<SkillAnalytics | null> {
  const res = await safeFetch(`/api/skills/analytics?days=${days}`, {}, userId);
  if (!res.ok) return null;
  const data = await res.json();
  return data.analytics;
}

export async function deleteSkill(id: string, userId?: string | null): Promise<void> {
  const res = await safeFetch(
    `/api/skills/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
    },
    userId
  );
  if (!res.ok) throw new Error(`Delete failed (${res.status})`);
}

export async function getConversationSkills(
  conversationId: string | undefined,
  userId?: string | null
): Promise<SkillItem[]> {
  const targetId = conversationId || "default";
  try {
    if (isLocalConversation(targetId)) {
      const saved = localStorage.getItem(localConversationSkillsKey(targetId, userId));
      return saved ? JSON.parse(saved) : [];
    }
    const res = await safeFetch(
      `/api/conversations/${encodeURIComponent(targetId)}/skills`,
      {},
      userId
    );
    if (!res.ok) return [];
    const data = await res.json();
    return data.skills || [];
  } catch {
    return [];
  }
}

export async function setConversationSkills(
  conversationId: string | undefined,
  skillIds: string[],
  options: { userId?: string | null; localSkills?: SkillItem[] } = {}
): Promise<SkillItem[]> {
  const targetId = conversationId || "default";
  if (isLocalConversation(targetId)) {
    const known = options.localSkills ?? (await getConversationSkills(targetId, options.userId));
    const selected = skillIds.flatMap((id) => known.find((skill) => skill.id === id) ?? []);
    localStorage.setItem(
      localConversationSkillsKey(targetId, options.userId),
      JSON.stringify(selected)
    );
    return selected;
  }

  const res = await safeFetch(
    `/api/conversations/${encodeURIComponent(targetId)}/skills`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ skill_ids: skillIds }),
    },
    options.userId
  );
  if (!res.ok) throw new Error(`Failed to save conversation skills (${res.status}).`);
  const data = await res.json();
  return data.skills || [];
}

/** Moves the skills chosen in a new chat to the chat the server created for it. */
export async function keepSkillsForSavedConversation(
  localConversationId: string,
  savedConversationId: string,
  skills: SkillItem[],
  userId?: string | null
): Promise<void> {
  if (skills.length > 0) {
    // A chat in a project already has the project's skills.
    const inherited = await getConversationSkills(savedConversationId, userId);
    const ids = new Set([...inherited, ...skills].map((skill) => skill.id));
    await setConversationSkills(savedConversationId, [...ids], { userId: userId ?? null });
  }
  localStorage.removeItem(localConversationSkillsKey(localConversationId, userId));
}

export async function getProjectSkills(
  projectId: string,
  userId?: string | null
): Promise<SkillItem[]> {
  const res = await safeFetch(`/api/projects/${encodeURIComponent(projectId)}/skills`, {}, userId);
  if (!res.ok) return [];
  const data = await res.json();
  return data.skills || [];
}

export async function syncConversationProjectSkills(
  conversationId: string,
  projectId: string,
  userId?: string | null
): Promise<{ skills: SkillItem[]; synced: boolean }> {
  const res = await safeFetch(
    `/api/conversations/${encodeURIComponent(conversationId)}/skills/sync-project`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId }),
    },
    userId
  );
  if (!res.ok) throw new Error("Failed to sync project skills");
  return await res.json();
}

export async function setProjectSkills(
  projectId: string,
  skillIds: string[],
  userId?: string | null
): Promise<SkillItem[]> {
  const res = await safeFetch(
    `/api/projects/${encodeURIComponent(projectId)}/skills`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ skill_ids: skillIds }),
    },
    userId
  );
  if (!res.ok) throw new Error("Failed to set project skills");
  const data = await res.json();
  return data.skills || [];
}
