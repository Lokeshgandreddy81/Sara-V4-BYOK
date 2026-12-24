/**
 * Server sync for catalog roadmap progress (specs/roadmaps-fsrs-sync, T4).
 *
 * localStorage stays the instant, offline copy; the server is the source of truth for status.
 * - Every status change becomes one per-node PUT. Until the server acknowledges it, the change
 *   waits in a per-user outbox, so an offline edit survives reloads and is not overwritten when
 *   the roadmap next hydrates.
 * - Hydration flushes that roadmap's outbox, runs the one-time import, then merges server status
 *   (and the server-only /diagnose record) into the local copy. Notes and proof links stay local.
 * - Writes to one node go out one at a time, and each send carries that node's latest change, so
 *   the server sees a node's changes in click order even across server instances.
 * - The one-time import uploads only this signed-in user's catalog roadmaps. Chapter-PDF roadmaps
 *   and guest ("anonymous") progress are never sent; chapter roadmaps are only counted (I5). A
 *   rejected request is final; a server or network failure is retried once per page load.
 * Guests are untouched: every entry point returns early without a user id.
 */
import {
  ImportRoadmapProgressRequestSchema,
  type ImportRoadmapProgressRequest,
  type ImportRoadmapProgressResponse,
  type RoadmapNodeProgress,
  type RoadmapProgressResponse,
  type SetRoadmapNodeStatusResponse,
} from "@charan-interiors/contracts";
import { ROADMAP_CATALOG } from "../data/roadmapCatalog";
import {
  listStoredRoadmapKeys,
  loadCatalogRoadmapProgress,
  resolveRoadmapNodeAlias,
  saveCatalogRoadmapProgress,
  type RoadmapProgressMap,
  type RoadmapTopicStatus,
} from "./roadmapProgressStore";

export type RoadmapProgressFetcher = (
  path: string,
  init: RequestInit,
  userId: string
) => Promise<Response>;

const defaultFetcher: RoadmapProgressFetcher = async (path, init, userId) => {
  const { authenticatedChatFetch } = await import("../../../app/api/chatApi");
  return authenticatedChatFetch(path, init, userId);
};

const OUTBOX_KEY_PREFIX = "roadmap_progress_outbox_v1:";
const IMPORT_MARKER_PREFIX = "roadmap_progress_import_v1:";
const IMPORT_BATCH_SIZE = 5_000;
const CATALOG_ROADMAP_IDS = new Set(ROADMAP_CATALOG.map((entry) => entry.id));
const ImportEntrySchema = ImportRoadmapProgressRequestSchema.shape.entries.element;

type SendOutcome = "applied" | "stale" | "rejected" | "retry";

/** Per-node send chains: a node's next PUT starts only after its previous one has finished. */
const nodeSendChains = new Map<string, Promise<SendOutcome>>();
/**
 * Ordinal of the latest local status change per node (keyed like the send chains). Hydration
 * uses it to spot changes made while its GET was in flight: that response predates them.
 */
const localChangeOrdinals = new Map<string, number>();
let localChangeCounter = 0;
/** Users whose import was already tried in this page load, so a failing import is not resent on every roadmap open. */
const importAttemptedThisPageLoad = new Set<string>();

/** Clears the page-load state above. Tests only. */
export function resetRoadmapProgressSyncStateForTests(): void {
  nodeSendChains.clear();
  localChangeOrdinals.clear();
  localChangeCounter = 0;
  importAttemptedThisPageLoad.clear();
}

interface OutboxEntry {
  status: RoadmapTopicStatus;
  clientUpdatedAt: number;
}
type Outbox = Record<string, OutboxEntry>;

export interface RoadmapProgressImportResult {
  imported: number;
  skipped: number;
  rejected: number;
  localOnlyRoadmaps: number;
}

/** Only catalog roadmaps sync; chapter-PDF roadmaps are keyed by title and stay local (F5). */
export function isServerSyncedRoadmap(roadmapKey: string): boolean {
  return CATALOG_ROADMAP_IDS.has(roadmapKey);
}

/** Checkpoints are progress keys but not catalog nodes, so they stay local. */
export function isServerSyncedNode(nodeId: string): boolean {
  return Boolean(nodeId) && !nodeId.startsWith("checkpoint:");
}

function storage(): Storage | null {
  return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
}

function outboxKey(userId: string): string {
  return `${OUTBOX_KEY_PREFIX}${encodeURIComponent(userId)}`;
}

function outboxEntryKey(roadmapKey: string, nodeId: string): string {
  return `${roadmapKey}\n${nodeId}`;
}

function readOutbox(userId: string): Outbox {
  try {
    const raw = storage()?.getItem(outboxKey(userId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Outbox) : {};
  } catch {
    return {};
  }
}

function writeOutbox(userId: string, outbox: Outbox): void {
  try {
    if (Object.keys(outbox).length === 0) storage()?.removeItem(outboxKey(userId));
    else storage()?.setItem(outboxKey(userId), JSON.stringify(outbox));
  } catch {
    // A full quota only costs the retry; the local copy already holds the change.
  }
}

function updateOutbox(userId: string, change: (outbox: Outbox) => void): void {
  const outbox = readOutbox(userId);
  change(outbox);
  writeOutbox(userId, outbox);
}

function pendingNodeIds(userId: string, roadmapKey: string): Set<string> {
  const prefix = `${roadmapKey}\n`;
  return new Set(
    Object.keys(readOutbox(userId))
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length))
  );
}

/**
 * Server status wins for every node except ones with an unacknowledged local change. The server's
 * provisional /diagnose record is mirrored as-is. Local notes, proof links and local-only nodes
 * (checkpoints, nodes the server never saw) are kept.
 */
export function mergeServerRoadmapProgress(
  local: RoadmapProgressMap,
  serverNodes: readonly RoadmapNodeProgress[],
  pending: ReadonlySet<string> = new Set()
): RoadmapProgressMap {
  const merged: RoadmapProgressMap = { ...local };
  for (const node of serverNodes) {
    const existing = local[node.nodeId];
    const status = pending.has(node.nodeId) && existing ? existing.status : node.status;
    const entry = {
      status,
      ...(existing?.note ? { note: existing.note } : {}),
      ...(existing?.proofUrl ? { proofUrl: existing.proofUrl } : {}),
      updatedAt: existing ? Math.max(existing.updatedAt, node.updatedAt) : node.updatedAt,
      ...(node.diagnosedAt !== undefined ? { diagnosedAt: node.diagnosedAt } : {}),
      ...(node.diagnosisGap ? { diagnosisGap: node.diagnosisGap } : {}),
      ...(node.diagnosisNextStep ? { diagnosisNextStep: node.diagnosisNextStep } : {}),
    };
    // A bare `todo` (no note, link or diagnosis) means "no entry", exactly as the store saves it.
    const isBareTodo =
      entry.status === "todo" && !entry.note && !entry.proofUrl && entry.diagnosedAt === undefined;
    if (isBareTodo) delete merged[node.nodeId];
    else merged[node.nodeId] = entry;
  }
  return merged;
}

/** Same nodes with the same fields and values, whatever order the keys were written in. */
function sameRoadmapProgress(a: RoadmapProgressMap, b: RoadmapProgressMap): boolean {
  const canonical = (map: RoadmapProgressMap) =>
    JSON.stringify(
      Object.keys(map)
        .sort()
        .map((nodeId) => {
          const entry = map[nodeId] as unknown as Record<string, unknown>;
          return [
            nodeId,
            Object.keys(entry)
              .sort()
              .map((field) => [field, entry[field]]),
          ];
        })
    );
  return canonical(a) === canonical(b);
}

function applyServerNode(roadmapKey: string, userId: string, node: RoadmapNodeProgress): void {
  const local = loadCatalogRoadmapProgress(roadmapKey, userId);
  saveCatalogRoadmapProgress(
    roadmapKey,
    mergeServerRoadmapProgress(local, [node], pendingNodeIds(userId, roadmapKey)),
    userId
  );
}

async function sendNodeStatus(
  roadmapKey: string,
  nodeId: string,
  entry: OutboxEntry,
  userId: string,
  fetcher: RoadmapProgressFetcher
): Promise<SendOutcome> {
  let response: Response;
  try {
    response = await fetcher(
      `/api/chat/roadmaps/${encodeURIComponent(roadmapKey)}/nodes/${encodeURIComponent(nodeId)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: entry.status, clientUpdatedAt: entry.clientUpdatedAt }),
      },
      userId
    );
  } catch {
    return "retry";
  }
  const key = outboxEntryKey(roadmapKey, nodeId);
  const dropIfUnchanged = () =>
    updateOutbox(userId, (outbox) => {
      if (outbox[key]?.clientUpdatedAt === entry.clientUpdatedAt) delete outbox[key];
    });
  if (response.status === 400 || response.status === 404) {
    dropIfUnchanged(); // Not a catalog node: retrying can never succeed.
    return "rejected";
  }
  if (!response.ok) return "retry";
  dropIfUnchanged();
  try {
    const body = (await response.json()) as SetRoadmapNodeStatusResponse;
    if (body.result === "stale") applyServerNode(roadmapKey, userId, body.node);
    return body.result;
  } catch {
    return "applied";
  }
}

/**
 * Sends this node's latest queued change once any earlier send for the node has finished. When
 * the turn comes and the outbox has nothing for the node, a previous send already delivered the
 * newest change.
 */
function sendLatestNodeStatus(
  roadmapKey: string,
  nodeId: string,
  userId: string,
  fetcher: RoadmapProgressFetcher
): Promise<SendOutcome> {
  const chainKey = `${userId}\n${outboxEntryKey(roadmapKey, nodeId)}`;
  const previous = nodeSendChains.get(chainKey) ?? Promise.resolve<SendOutcome>("applied");
  const next = previous
    .catch(() => "retry" as const)
    .then(() => {
      const latest = readOutbox(userId)[outboxEntryKey(roadmapKey, nodeId)];
      return latest
        ? sendNodeStatus(roadmapKey, nodeId, latest, userId, fetcher)
        : ("applied" as const);
    });
  nodeSendChains.set(chainKey, next);
  void next.finally(() => {
    if (nodeSendChains.get(chainKey) === next) nodeSendChains.delete(chainKey);
  });
  return next;
}

/** Queues one learner status change for the server and tries to send it now. */
export async function pushRoadmapNodeStatus(
  roadmapKey: string,
  nodeId: string,
  status: RoadmapTopicStatus,
  userId: string | null | undefined,
  fetcher: RoadmapProgressFetcher = defaultFetcher
): Promise<"applied" | "stale" | "rejected" | "retry" | "skipped"> {
  if (!userId || !isServerSyncedRoadmap(roadmapKey) || !isServerSyncedNode(nodeId)) {
    return "skipped";
  }
  const entry: OutboxEntry = { status, clientUpdatedAt: Date.now() };
  localChangeCounter += 1;
  localChangeOrdinals.set(`${userId}\n${outboxEntryKey(roadmapKey, nodeId)}`, localChangeCounter);
  updateOutbox(userId, (outbox) => {
    outbox[outboxEntryKey(roadmapKey, nodeId)] = entry;
  });
  return sendLatestNodeStatus(roadmapKey, nodeId, userId, fetcher);
}

async function flushOutbox(
  roadmapKey: string,
  userId: string,
  fetcher: RoadmapProgressFetcher
): Promise<void> {
  const prefix = `${roadmapKey}\n`;
  for (const key of Object.keys(readOutbox(userId))) {
    if (!key.startsWith(prefix)) continue;
    const outcome = await sendLatestNodeStatus(
      roadmapKey,
      key.slice(prefix.length),
      userId,
      fetcher
    );
    if (outcome === "retry") return; // Offline: keep the rest queued.
  }
}

/** A 4xx that resending cannot fix (bad or oversized payload), unlike auth, timeout or rate limits. */
function isFinalImportRefusal(status: number): boolean {
  return status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status);
}

/** Uploads this browser's saved catalog progress once per user. Server rows always win. */
export async function importLocalRoadmapProgressOnce(
  userId: string | null | undefined,
  fetcher: RoadmapProgressFetcher = defaultFetcher
): Promise<RoadmapProgressImportResult | null> {
  const store = storage();
  if (!userId || !store) return null;
  const markerKey = `${IMPORT_MARKER_PREFIX}${encodeURIComponent(userId)}`;
  if (store.getItem(markerKey) || importAttemptedThisPageLoad.has(userId)) return null;
  importAttemptedThisPageLoad.add(userId);

  const entries: ImportRoadmapProgressRequest["entries"] = [];
  let localOnlyRoadmaps = 0;
  let invalidLocally = 0;
  for (const roadmapKey of listStoredRoadmapKeys(userId)) {
    if (!isServerSyncedRoadmap(roadmapKey)) {
      localOnlyRoadmaps += 1;
      continue;
    }
    for (const [nodeId, entry] of Object.entries(loadCatalogRoadmapProgress(roadmapKey, userId))) {
      const liveId = resolveRoadmapNodeAlias(roadmapKey, nodeId);
      if (!liveId || !isServerSyncedNode(liveId) || entry.status === "todo") continue;
      // A corrupt local entry must not sink the whole import: drop it here, count it as rejected.
      const parsed = ImportEntrySchema.safeParse({
        roadmapId: roadmapKey,
        nodeId: liveId,
        status: entry.status,
        ...(entry.updatedAt > 0 ? { clientUpdatedAt: Math.floor(entry.updatedAt) } : {}),
      });
      if (parsed.success) entries.push(parsed.data);
      else invalidLocally += 1;
    }
  }

  const result: RoadmapProgressImportResult = {
    imported: 0,
    skipped: 0,
    rejected: invalidLocally,
    localOnlyRoadmaps,
  };
  let refusedByServer = false;
  if (entries.length > 0 || localOnlyRoadmaps > 0) {
    for (let start = 0; start === 0 || start < entries.length; start += IMPORT_BATCH_SIZE) {
      const body: ImportRoadmapProgressRequest = {
        entries: entries.slice(start, start + IMPORT_BATCH_SIZE),
        ...(start === 0 ? { localOnlyRoadmapCount: localOnlyRoadmaps } : {}),
      };
      let response: Response;
      try {
        response = await fetcher(
          "/api/chat/roadmaps/progress/import",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          },
          userId
        );
      } catch {
        return null; // Network failure: try again on the next page load (idempotent on the server).
      }
      if (isFinalImportRefusal(response.status)) {
        // Resending the same entries can never succeed: count them and close the import.
        result.rejected += body.entries.length;
        refusedByServer = true;
        continue;
      }
      if (!response.ok) return null; // Server or auth failure: try again on the next page load.
      const counts = (await response.json()) as ImportRoadmapProgressResponse;
      result.imported += counts.imported;
      result.skipped += counts.skipped;
      result.rejected += counts.rejected;
    }
  }

  try {
    store.setItem(
      markerKey,
      JSON.stringify({ ...result, ...(refusedByServer ? { refusedByServer } : {}), at: Date.now() })
    );
  } catch {
    // Without the marker the next import is a server-side no-op, so nothing is lost.
  }
  return result;
}

/**
 * Brings one catalog roadmap's local copy in line with the server. Returns false when the server
 * could not be reached, in which case the local copy is left as the offline fallback.
 */
export async function hydrateRoadmapProgress(
  roadmapKey: string,
  userId: string | null | undefined,
  fetcher: RoadmapProgressFetcher = defaultFetcher
): Promise<boolean> {
  if (!userId || !isServerSyncedRoadmap(roadmapKey)) return false;
  await flushOutbox(roadmapKey, userId, fetcher);
  await importLocalRoadmapProgressOnce(userId, fetcher);

  // Anything the learner changes from here on is newer than the response this GET returns.
  const requestedAfterChange = localChangeCounter;
  let response: Response;
  try {
    response = await fetcher(
      `/api/chat/roadmaps/${encodeURIComponent(roadmapKey)}/progress`,
      { method: "GET" },
      userId
    );
  } catch {
    return false;
  }
  if (!response.ok) return false;
  let body: RoadmapProgressResponse;
  try {
    body = (await response.json()) as RoadmapProgressResponse;
  } catch {
    return false;
  }
  const local = loadCatalogRoadmapProgress(roadmapKey, userId);
  const keepLocal = pendingNodeIds(userId, roadmapKey);
  const chainPrefix = `${userId}\n${roadmapKey}\n`;
  for (const [key, ordinal] of localChangeOrdinals) {
    if (ordinal > requestedAfterChange && key.startsWith(chainPrefix)) {
      keepLocal.add(key.slice(chainPrefix.length)); // Changed after the GET left: keep the click.
    }
  }
  const merged = mergeServerRoadmapProgress(local, body.nodes ?? [], keepLocal);
  // Saving notifies this tab's listeners and every other open tab, so only save a real change.
  if (!sameRoadmapProgress(merged, local)) {
    saveCatalogRoadmapProgress(roadmapKey, merged, userId);
  }
  return true;
}
