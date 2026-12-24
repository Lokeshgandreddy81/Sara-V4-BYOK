import roadmapNodeIdAliases from "../data/roadmapNodeIdAliases.json";

export type RoadmapTopicStatus = "todo" | "in_progress" | "completed" | "skipped";

export interface RoadmapTopicProgressEntry {
  status: RoadmapTopicStatus;
  note?: string;
  proofUrl?: string;
  updatedAt: number;
  /**
   * Provisional /diagnose record, written only by the server and mirrored here on hydration.
   * It is a routing hint, never mastery, and never changes `status` (specs/roadmaps-fsrs-sync, I6).
   */
  diagnosedAt?: number;
  diagnosisGap?: string;
  diagnosisNextStep?: string;
}

type DiagnosisFields = Pick<
  RoadmapTopicProgressEntry,
  "diagnosedAt" | "diagnosisGap" | "diagnosisNextStep"
>;

function diagnosisFieldsOf(entry: Partial<RoadmapTopicProgressEntry> | undefined): DiagnosisFields {
  if (!entry || typeof entry.diagnosedAt !== "number" || !Number.isFinite(entry.diagnosedAt)) {
    return {};
  }
  return {
    diagnosedAt: entry.diagnosedAt,
    ...(typeof entry.diagnosisGap === "string" && entry.diagnosisGap
      ? { diagnosisGap: entry.diagnosisGap.slice(0, 500) }
      : {}),
    ...(typeof entry.diagnosisNextStep === "string" && entry.diagnosisNextStep
      ? { diagnosisNextStep: entry.diagnosisNextStep.slice(0, 500) }
      : {}),
  };
}

const NODE_ID_ALIASES = roadmapNodeIdAliases as Record<string, Record<string, string | null>>;

/**
 * Follows a renamed node id to its current id (roadmapNodeIdAliases.json). Returns the id itself
 * when it was never renamed and null when the node was retired. Ids are frozen (I2).
 */
export function resolveRoadmapNodeAlias(
  roadmapKey: string,
  nodeId: string,
  aliasMap: Record<string, Record<string, string | null>> = NODE_ID_ALIASES
): string | null {
  const aliases = aliasMap[roadmapKey];
  let current: string | null = nodeId;
  for (let hop = 0; aliases && current !== null && hop < 10; hop += 1) {
    if (!Object.prototype.hasOwnProperty.call(aliases, current)) return current;
    current = aliases[current] ?? null;
  }
  return current;
}

export type RoadmapProgressMap = Record<string, RoadmapTopicProgressEntry>;

export interface RoadmapProgressSummary {
  total: number;
  completed: number;
  inProgress: number;
  skipped: number;
  todo: number;
  percent: number;
}

export interface RoadmapTopicDescriptor {
  id: string;
  title: string;
  sectionTitle?: string;
  stageTitle?: string;
  groupTitle?: string;
  kind: "stage" | "group" | "topic" | "chapter" | "checkpoint";
  importance?: "personal" | "alternative" | "optional";
  impact?: "critical" | "high" | "audit" | "recommended";
  linkedRoadmapId?: string;
  summary?: string;
  noteAfter?: string;
  projectIdea?: string;
  subTopics?: Array<{ id: string; text: string; completed?: boolean }>;
  estimatedMinutes?: number;
  chapterNumber?: number;
  startPage?: number;
  endPage?: number;
  difficulty?: string;
  row?: number;
}

const STORAGE_KEY_PREFIX = "roadmap_node_progress_v1:";
const PROGRESS_UPDATE_EVENT = "sara-roadmap-progress-update";

type ProgressListener = (progress: RoadmapProgressMap) => void;
const listenersByStorageKey = new Map<string, Set<ProgressListener>>();

const VALID_STATUSES = new Set<RoadmapTopicStatus>(["todo", "in_progress", "completed", "skipped"]);

/**
 * Normalizes a roadmap ID or display title into a stable storage key segment.
 */
export function deriveRoadmapProgressKey(
  roadmapId?: string | null,
  fallbackTitle?: string | null
): string {
  const rawId = roadmapId?.trim();
  if (rawId) return rawId;

  const normalizedTitle = (fallbackTitle ?? "roadmap")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normalizedTitle || "roadmap";
}

function getStorageKey(roadmapKey: string, userId?: string | null): string {
  const scope = userId?.trim() ? userId.trim() : "anonymous";
  return `${STORAGE_KEY_PREFIX}${encodeURIComponent(scope)}:${encodeURIComponent(roadmapKey)}`;
}

/** Roadmap keys this browser has saved progress for under one signed-in user (never "anonymous"). */
export function listStoredRoadmapKeys(userId: string): string[] {
  if (typeof window === "undefined" || !window.localStorage || !userId.trim()) return [];
  const prefix = `${STORAGE_KEY_PREFIX}${encodeURIComponent(userId.trim())}:`;
  const keys: string[] = [];
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith(prefix)) keys.push(decodeURIComponent(key.slice(prefix.length)));
    }
  } catch {
    return [];
  }
  return keys;
}

function sanitizeProgressMap(raw: unknown): RoadmapProgressMap {
  if (!raw || typeof raw !== "object") return {};
  const result: RoadmapProgressMap = {};
  for (const [nodeId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!nodeId || !value || typeof value !== "object") continue;
    const candidate = value as Partial<RoadmapTopicProgressEntry>;
    const status = candidate.status;
    if (!status || !VALID_STATUSES.has(status)) continue;
    const note =
      typeof candidate.note === "string" && candidate.note.length > 0 ? candidate.note : undefined;
    const proofUrl =
      typeof candidate.proofUrl === "string" && candidate.proofUrl.trim().length > 0
        ? candidate.proofUrl.trim().slice(0, 500)
        : undefined;
    const updatedAt =
      typeof candidate.updatedAt === "number" && Number.isFinite(candidate.updatedAt)
        ? candidate.updatedAt
        : 0;
    const diagnosis = diagnosisFieldsOf(candidate);
    if (status === "todo" && !note && !proofUrl && diagnosis.diagnosedAt === undefined) continue;
    result[nodeId] = {
      status,
      ...(note ? { note } : {}),
      ...(proofUrl ? { proofUrl } : {}),
      updatedAt,
      ...diagnosis,
    };
  }
  return result;
}

export function loadCatalogRoadmapProgress(
  roadmapKey: string,
  userId?: string | null
): RoadmapProgressMap {
  if (typeof window === "undefined" || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(getStorageKey(roadmapKey, userId));
    if (!raw) return {};
    const stored = sanitizeProgressMap(JSON.parse(raw));
    const progress: RoadmapProgressMap = {};
    for (const [nodeId, entry] of Object.entries(stored)) {
      const liveId = resolveRoadmapNodeAlias(roadmapKey, nodeId);
      if (!liveId) continue;
      const existing = progress[liveId];
      if (!existing || entry.updatedAt > existing.updatedAt) progress[liveId] = entry;
    }
    return progress;
  } catch {
    return {};
  }
}

export function saveCatalogRoadmapProgress(
  roadmapKey: string,
  progress: RoadmapProgressMap,
  userId?: string | null
): boolean {
  if (typeof window === "undefined" || !window.localStorage) return false;
  const storageKey = getStorageKey(roadmapKey, userId);
  const sanitized = sanitizeProgressMap(progress);
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(sanitized));
    listenersByStorageKey.get(storageKey)?.forEach((callback) => {
      try {
        callback(sanitized);
      } catch {
        // Ignore subscriber errors so persistence keeps working.
      }
    });
    window.dispatchEvent(
      new CustomEvent(PROGRESS_UPDATE_EVENT, {
        detail: { storageKey, progress: sanitized },
      })
    );
    return true;
  } catch {
    return false;
  }
}

export function setCatalogTopicStatus(
  roadmapKey: string,
  topicId: string,
  status: RoadmapTopicStatus,
  userId?: string | null
): RoadmapProgressMap {
  const current = loadCatalogRoadmapProgress(roadmapKey, userId);
  const existing = current[topicId];
  const next: RoadmapProgressMap = { ...current };
  const diagnosis = diagnosisFieldsOf(existing);
  if (
    status === "todo" &&
    !existing?.note &&
    !existing?.proofUrl &&
    diagnosis.diagnosedAt === undefined
  ) {
    delete next[topicId];
  } else {
    next[topicId] = {
      ...(existing?.note ? { note: existing.note } : {}),
      ...(existing?.proofUrl ? { proofUrl: existing.proofUrl } : {}),
      status,
      updatedAt: Date.now(),
      ...diagnosis,
    };
  }
  saveCatalogRoadmapProgress(roadmapKey, next, userId);
  return next;
}

export function setCatalogTopicNote(
  roadmapKey: string,
  topicId: string,
  note: string,
  userId?: string | null
): RoadmapProgressMap {
  const current = loadCatalogRoadmapProgress(roadmapKey, userId);
  const existing = current[topicId];
  const trimmed = note.trimEnd();
  const next: RoadmapProgressMap = { ...current };
  const status = existing?.status ?? "todo";
  const diagnosis = diagnosisFieldsOf(existing);
  if (!trimmed && !existing?.proofUrl && status === "todo" && !diagnosis.diagnosedAt) {
    delete next[topicId];
  } else {
    next[topicId] = {
      status,
      ...(trimmed ? { note: trimmed } : {}),
      ...(existing?.proofUrl ? { proofUrl: existing.proofUrl } : {}),
      updatedAt: Date.now(),
      ...diagnosis,
    };
  }
  saveCatalogRoadmapProgress(roadmapKey, next, userId);
  return next;
}

export function setCatalogTopicProofUrl(
  roadmapKey: string,
  topicId: string,
  proofUrl: string,
  userId?: string | null
): RoadmapProgressMap {
  const current = loadCatalogRoadmapProgress(roadmapKey, userId);
  const existing = current[topicId];
  const trimmed = proofUrl.trim().slice(0, 500);
  const next: RoadmapProgressMap = { ...current };
  const status = existing?.status ?? "todo";
  const diagnosis = diagnosisFieldsOf(existing);
  if (!trimmed && !existing?.note && status === "todo" && !diagnosis.diagnosedAt) {
    delete next[topicId];
  } else {
    next[topicId] = {
      status,
      ...(existing?.note ? { note: existing.note } : {}),
      ...(trimmed ? { proofUrl: trimmed } : {}),
      updatedAt: Date.now(),
      ...diagnosis,
    };
  }
  saveCatalogRoadmapProgress(roadmapKey, next, userId);
  return next;
}

/**
 * The learner-facing line for a node's provisional /diagnose record, e.g.
 * "Checked 24 Dec 2026 · gap: effect dependency arrays". Only this server-held record may be
 * called "checked"; `status` is always the learner's own claim (I9). Null when never diagnosed.
 */
export function describeNodeDiagnosis(
  entry: Pick<RoadmapTopicProgressEntry, "diagnosedAt" | "diagnosisGap"> | undefined,
  locale?: string
): string | null {
  if (!entry || typeof entry.diagnosedAt !== "number" || !Number.isFinite(entry.diagnosedAt)) {
    return null;
  }
  const date = new Date(entry.diagnosedAt).toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return entry.diagnosisGap ? `Checked ${date} · gap: ${entry.diagnosisGap}` : `Checked ${date}`;
}

export function cycleRoadmapTopicStatus(current?: RoadmapTopicStatus): RoadmapTopicStatus {
  if (current === "in_progress") return "completed";
  if (current === "completed") return "todo";
  if (current === "skipped") return "todo";
  return "in_progress";
}

export function subscribeToCatalogRoadmapProgress(
  roadmapKey: string,
  callback: (progress: RoadmapProgressMap) => void,
  userId?: string | null
): () => void {
  const storageKey = getStorageKey(roadmapKey, userId);
  if (!listenersByStorageKey.has(storageKey)) {
    listenersByStorageKey.set(storageKey, new Set());
  }
  listenersByStorageKey.get(storageKey)!.add(callback);

  const handleCustomEvent = (event: Event) => {
    const customEvent = event as CustomEvent<{
      storageKey?: string;
      progress?: RoadmapProgressMap;
    }>;
    if (customEvent.detail?.storageKey === storageKey && customEvent.detail.progress) {
      callback(customEvent.detail.progress);
    }
  };

  // Another tab wrote this roadmap (for example after its own server sync): reload from storage.
  const handleStorageEvent = (event: Event) => {
    if ((event as StorageEvent).key === storageKey) {
      callback(loadCatalogRoadmapProgress(roadmapKey, userId));
    }
  };

  if (typeof window !== "undefined") {
    window.addEventListener(PROGRESS_UPDATE_EVENT, handleCustomEvent);
    window.addEventListener("storage", handleStorageEvent);
  }

  return () => {
    listenersByStorageKey.get(storageKey)?.delete(callback);
    if (typeof window !== "undefined") {
      window.removeEventListener(PROGRESS_UPDATE_EVENT, handleCustomEvent);
      window.removeEventListener("storage", handleStorageEvent);
    }
  };
}

export function summarizeRoadmapProgress(
  nodeIds: readonly string[],
  progress: RoadmapProgressMap
): RoadmapProgressSummary {
  const uniqueIds = Array.from(new Set(nodeIds.filter(Boolean)));
  const total = uniqueIds.length;
  let completed = 0;
  let inProgress = 0;
  let skipped = 0;

  for (const id of uniqueIds) {
    const status = progress[id]?.status;
    if (status === "completed") completed += 1;
    else if (status === "in_progress") inProgress += 1;
    else if (status === "skipped") skipped += 1;
  }

  const todo = Math.max(0, total - completed - inProgress - skipped);
  const effectiveTotal = Math.max(0, total - skipped);
  const percent = effectiveTotal > 0 ? Math.round((completed / effectiveTotal) * 100) : 0;
  return { total, completed, inProgress, skipped, todo, percent };
}

export interface RoadmapTreeNode {
  id: string;
  title: string;
  status?: "personal" | "alternative" | "optional";
  roadmapId?: string;
  impact?: "critical" | "high" | "audit" | "recommended";
}

export interface RoadmapTreeGroup {
  id: string;
  parent?: RoadmapTreeNode;
  items: readonly RoadmapTreeNode[];
}

export interface RoadmapTreeStage {
  id: string;
  node: RoadmapTreeNode;
  left?: readonly RoadmapTreeGroup[];
  right?: readonly RoadmapTreeGroup[];
  noteAfter?: string;
  projectIdea?: string;
}

export interface RoadmapTreeSection {
  id: string;
  title?: string;
  stages: readonly RoadmapTreeStage[];
}

export function checkpointTopicId(stageId: string): string {
  return `checkpoint:${stageId}`;
}

/**
 * Flattens role, skill, and best-practice tree sections into deterministic top-to-bottom order
 * so progress counters and Previous/Next inspector navigation work uniformly across templates.
 */
export function flattenTreeSectionsToTopics(
  sections: readonly RoadmapTreeSection[]
): RoadmapTopicDescriptor[] {
  const topics: RoadmapTopicDescriptor[] = [];
  const seen = new Set<string>();

  const pushTopic = (descriptor: RoadmapTopicDescriptor) => {
    if (!descriptor.id || seen.has(descriptor.id)) return;
    seen.add(descriptor.id);
    topics.push(descriptor);
  };

  for (const section of sections) {
    for (const stage of section.stages) {
      pushTopic({
        id: stage.node.id,
        title: stage.node.title,
        sectionTitle: section.title,
        stageTitle: stage.node.title,
        kind: "stage",
        importance: stage.node.status,
        impact: stage.node.impact,
        linkedRoadmapId: stage.node.roadmapId,
        noteAfter: stage.noteAfter,
        projectIdea: stage.projectIdea,
      });

      for (const side of ["left", "right"] as const) {
        for (const group of stage[side] ?? []) {
          if (group.parent) {
            pushTopic({
              id: group.parent.id,
              title: group.parent.title,
              sectionTitle: section.title,
              stageTitle: stage.node.title,
              groupTitle: group.parent.title,
              kind: "group",
              importance: group.parent.status,
              impact: group.parent.impact,
              linkedRoadmapId: group.parent.roadmapId,
            });
          }
          for (const item of group.items) {
            pushTopic({
              id: item.id,
              title: item.title,
              sectionTitle: section.title,
              stageTitle: stage.node.title,
              groupTitle: group.parent?.title,
              kind: "topic",
              importance: item.status,
              impact: item.impact,
              linkedRoadmapId: item.roadmapId,
            });
          }
        }
      }

      if (stage.projectIdea) {
        pushTopic({
          id: checkpointTopicId(stage.id),
          title: stage.projectIdea,
          sectionTitle: section.title,
          stageTitle: stage.node.title,
          kind: "checkpoint",
          projectIdea: stage.projectIdea,
        });
      }
    }
  }

  return topics;
}
