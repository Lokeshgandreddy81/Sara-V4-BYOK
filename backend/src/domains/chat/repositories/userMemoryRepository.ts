import { randomUUID } from "node:crypto";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";
import { DocumentChunkRepository } from "../../../platform/rag/documentChunkRepository.js";
import { rerankHybridHits } from "../../../platform/rag/hybridReranker.js";

export const MEMORY_CATEGORIES = ["preference", "fact", "project", "workflow", "general"] as const;

export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

export type MemorySource = "manual" | "auto" | "tool" | "import";

export interface UserMemoryRecord {
  id: string;
  userId: string;
  category: MemoryCategory;
  content: string;
  tags: string[];
  isPinned: boolean;
  source: MemorySource;
  sourceConversationId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface UserMemorySettings {
  userId: string;
  autoCaptureEnabled: boolean;
  updatedAt: number;
}

export interface SaveMemoryInput {
  id?: string;
  category?: MemoryCategory;
  content: string;
  tags?: string[];
  isPinned?: boolean;
  source?: MemorySource;
  sourceConversationId?: string;
}

export interface KnowledgeSearchHit {
  sourceType: "memory" | "project_file" | "project_meta" | "past_chat";
  sourceId: string;
  title: string;
  snippet: string;
  score: number;
  bm25Score?: number;
  semanticScore?: number;
  updatedAt: number;
  projectId?: string;
  conversationId?: string;
  category?: MemoryCategory;
}

interface RawMemoryRow {
  id: string;
  user_id: string;
  category: string;
  content: string;
  tags_json: string;
  is_pinned?: number | string;
  source?: string;
  source_conversation_id: string | null;
  created_at: number | string;
  updated_at: number | string;
}

const MAX_MEMORY_CONTENT_CHARS = 1_500;
const MAX_MEMORIES_PER_USER = 200;
const MAX_TAGS = 10;

const STOPWORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "has",
  "have",
  "in",
  "is",
  "it",
  "of",
  "on",
  "or",
  "that",
  "the",
  "to",
  "was",
  "were",
  "will",
  "with",
]);

/** Tokenizes text into normalized lowercase terms suitable for BM25 scoring. */
export function tokenizeForBm25(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_+#.-]+/g, " ")
    .split(/\s+/)
    .map((token) => token.replace(/^[.-]+|[.-]+$/g, ""))
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token));
}

const SEMANTIC_VECTOR_DIM = 128;

/**
 * Built-in concept clusters so dense vector embeddings capture conceptual paraphrases
 * even when exact surface keywords do not overlap (e.g., "spending cap" <-> "monthly budget").
 */
const SEMANTIC_CONCEPT_CLUSTERS: readonly (readonly string[])[] = [
  ["auth", "login", "signin", "oauth", "sso", "token", "session", "credential", "jwt", "callback"],
  [
    "cost",
    "spend",
    "spending",
    "budget",
    "billing",
    "price",
    "pricing",
    "dollar",
    "usd",
    "quota",
    "limit",
    "cap",
  ],
  [
    "latency",
    "slow",
    "speed",
    "fast",
    "perf",
    "performance",
    "throughput",
    "p99",
    "timeout",
    "spike",
  ],
  [
    "database",
    "db",
    "sqlite",
    "postgres",
    "postgresql",
    "sql",
    "schema",
    "table",
    "migration",
    "wal",
  ],
  [
    "memory",
    "memories",
    "remember",
    "recall",
    "rag",
    "retrieval",
    "search",
    "bm25",
    "vector",
    "semantic",
    "embedding",
  ],
  [
    "schedule",
    "scheduled",
    "cron",
    "recurring",
    "background",
    "autonomous",
    "briefing",
    "daily",
    "digest",
  ],
  [
    "plugin",
    "plugins",
    "workflow",
    "workflows",
    "connector",
    "connectors",
    "mcp",
    "extension",
    "automation",
  ],
  [
    "deploy",
    "deployment",
    "ci",
    "pipeline",
    "build",
    "release",
    "github",
    "action",
    "lint",
    "typecheck",
  ],
  [
    "bug",
    "error",
    "crash",
    "failure",
    "exception",
    "fix",
    "incident",
    "runbook",
    "outage",
    "debug",
  ],
  [
    "security",
    "encrypt",
    "encryption",
    "vault",
    "secret",
    "idor",
    "tenant",
    "isolation",
    "permission",
    "rbac",
  ],
  [
    "ui",
    "frontend",
    "component",
    "screen",
    "layout",
    "theme",
    "mobile",
    "responsive",
    "modal",
    "panel",
  ],
  [
    "summary",
    "summarize",
    "concise",
    "bullet",
    "brief",
    "short",
    "tldr",
    "format",
    "style",
    "preference",
  ],
];

const TERM_TO_CLUSTER_IDS = new Map<string, number[]>();
SEMANTIC_CONCEPT_CLUSTERS.forEach((cluster, idx) => {
  for (const word of cluster) {
    const list = TERM_TO_CLUSTER_IDS.get(word) ?? [];
    list.push(idx);
    TERM_TO_CLUSTER_IDS.set(word, list);
  }
});

function fnv1aHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Builds a deterministic L2-normalized 128-dim semantic vector combining token hashes,
 * character 3/4-gram morphology features, and concept-cluster projections.
 */
export function embedTextToVector(text: string): Float32Array {
  const vec = new Float32Array(SEMANTIC_VECTOR_DIM);
  const tokens = tokenizeForBm25(text);
  if (tokens.length === 0) return vec;

  for (const token of tokens) {
    const h = fnv1aHash(`tok:${token}`);
    const idx = h % SEMANTIC_VECTOR_DIM;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] = (vec[idx] ?? 0) + sign * 1.4;

    const padded = `^${token}$`;
    for (let n = 3; n <= 4; n += 1) {
      for (let i = 0; i <= padded.length - n; i += 1) {
        const gram = padded.slice(i, i + n);
        const gh = fnv1aHash(`ng:${gram}`);
        const gIdx = gh % SEMANTIC_VECTOR_DIM;
        const gSign = (gh & 1) === 0 ? 1 : -1;
        vec[gIdx] = (vec[gIdx] ?? 0) + gSign * 0.45;
      }
    }

    const clusters = TERM_TO_CLUSTER_IDS.get(token);
    if (clusters) {
      for (const clusterId of clusters) {
        const c1 = fnv1aHash(`concept:${clusterId}:a`) % SEMANTIC_VECTOR_DIM;
        const c2 = fnv1aHash(`concept:${clusterId}:b`) % SEMANTIC_VECTOR_DIM;
        vec[c1] = (vec[c1] ?? 0) + 2.2;
        vec[c2] = (vec[c2] ?? 0) + 1.6;
      }
    }
  }

  let normSq = 0;
  for (let i = 0; i < SEMANTIC_VECTOR_DIM; i += 1) {
    const v = vec[i] ?? 0;
    normSq += v * v;
  }
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < SEMANTIC_VECTOR_DIM; i += 1) {
      vec[i] = (vec[i] ?? 0) / norm;
    }
  }
  return vec;
}

/** Cosine similarity between two L2-normalized Float32Array vectors. */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += (a[i] ?? 0) * (b[i] ?? 0);
  }
  return dot;
}

interface Bm25Candidate<T> {
  item: T;
  tokens: string[];
  text?: string;
  recency: number;
}

/**
 * Okapi BM25 ranking over a collection of tokenized documents.
 * Uses k1 = 1.5, b = 0.75 with deterministic recency tie-breaking.
 */
export function rankByBm25<T>(
  query: string,
  candidates: readonly Bm25Candidate<T>[],
  limit = 8
): Array<{ item: T; score: number }> {
  const queryTerms = [...new Set(tokenizeForBm25(query))];
  if (queryTerms.length === 0 || candidates.length === 0) return [];

  const N = candidates.length;
  const avgDocLen =
    candidates.reduce((sum, candidate) => sum + candidate.tokens.length, 0) / Math.max(1, N);
  const k1 = 1.5;
  const b = 0.75;

  const docFreq = new Map<string, number>();
  for (const term of queryTerms) {
    let df = 0;
    for (const candidate of candidates) {
      if (candidate.tokens.includes(term)) df += 1;
    }
    docFreq.set(term, df);
  }

  const scored: Array<{ item: T; score: number; recency: number }> = [];
  for (const candidate of candidates) {
    if (candidate.tokens.length === 0) continue;
    const tfMap = new Map<string, number>();
    for (const token of candidate.tokens) {
      tfMap.set(token, (tfMap.get(token) ?? 0) + 1);
    }

    let score = 0;
    const dl = candidate.tokens.length;
    for (const term of queryTerms) {
      const tf = tfMap.get(term) ?? 0;
      if (tf === 0) continue;
      const df = docFreq.get(term) ?? 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const numerator = tf * (k1 + 1);
      const denominator = tf + k1 * (1 - b + (b * dl) / Math.max(1, avgDocLen));
      score += idf * (numerator / denominator);
    }

    if (score > 0) {
      scored.push({
        item: candidate.item,
        score: Math.round(score * 10_000) / 10_000,
        recency: candidate.recency,
      });
    }
  }

  scored.sort((a, bItem) => bItem.score - a.score || bItem.recency - a.recency);
  return scored.slice(0, Math.max(1, limit)).map(({ item, score }) => ({ item, score }));
}

/**
 * Hybrid Reciprocal Rank Fusion (RRF) combining lexical Okapi BM25 with 128-dim
 * semantic vector cosine similarity so both exact terms and conceptual paraphrases rank.
 */
export function rankHybridRrf<T>(
  query: string,
  candidates: readonly Bm25Candidate<T>[],
  limit = 8,
  options: { rrfK?: number; minSemanticScore?: number } = {}
): Array<{ item: T; score: number; bm25Score: number; semanticScore: number }> {
  if (!query.trim() || candidates.length === 0) return [];
  const rrfK = options.rrfK ?? 60;
  const minSemanticScore = options.minSemanticScore ?? 0.22;

  const bm25Ranked = rankByBm25(query, candidates, candidates.length);
  const bm25Map = new Map<T, { rank: number; score: number }>();
  bm25Ranked.forEach((entry, idx) => {
    bm25Map.set(entry.item, { rank: idx + 1, score: entry.score });
  });

  const queryVec = embedTextToVector(query);
  const semanticScored: Array<{ item: T; score: number; recency: number }> = [];
  for (const candidate of candidates) {
    const docText = candidate.text ?? candidate.tokens.join(" ");
    const sim = cosineSimilarity(queryVec, embedTextToVector(docText));
    if (sim >= minSemanticScore) {
      semanticScored.push({
        item: candidate.item,
        score: Math.round(sim * 10_000) / 10_000,
        recency: candidate.recency,
      });
    }
  }
  semanticScored.sort((a, b) => b.score - a.score || b.recency - a.recency);
  const semanticMap = new Map<T, { rank: number; score: number }>();
  semanticScored.forEach((entry, idx) => {
    semanticMap.set(entry.item, { rank: idx + 1, score: entry.score });
  });

  const fused: Array<{
    item: T;
    score: number;
    bm25Score: number;
    semanticScore: number;
    recency: number;
  }> = [];
  for (const candidate of candidates) {
    const bm = bm25Map.get(candidate.item);
    const sem = semanticMap.get(candidate.item);
    if (!bm && !sem) continue;
    const rrfScore = (bm ? 1 / (rrfK + bm.rank) : 0) + (sem ? 1 / (rrfK + sem.rank) : 0);
    fused.push({
      item: candidate.item,
      score: Math.round(rrfScore * 100_000) / 100_000,
      bm25Score: bm?.score ?? 0,
      semanticScore: sem?.score ?? 0,
      recency: candidate.recency,
    });
  }

  fused.sort(
    (a, b) =>
      b.score - a.score ||
      b.bm25Score - a.bm25Score ||
      b.semanticScore - a.semanticScore ||
      b.recency - a.recency
  );
  return fused.slice(0, Math.max(1, limit)).map(({ item, score, bm25Score, semanticScore }) => ({
    item,
    score,
    bm25Score,
    semanticScore,
  }));
}

function chunkText(text: string, chunkSize = 600, overlap = 100): string[] {
  const normalized = text.trim();
  if (!normalized) return [];
  if (normalized.length <= chunkSize) return [normalized];
  const chunks: string[] = [];
  let start = 0;
  while (start < normalized.length && chunks.length < 30) {
    const end = Math.min(normalized.length, start + chunkSize);
    chunks.push(normalized.slice(start, end).trim());
    if (end >= normalized.length) break;
    start = Math.max(0, end - overlap);
  }
  return chunks.filter(Boolean);
}

function parseCategory(value: unknown): MemoryCategory {
  return (MEMORY_CATEGORIES as readonly unknown[]).includes(value)
    ? (value as MemoryCategory)
    : "general";
}

function parseTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((tag): tag is string => typeof tag === "string" && tag.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

function parseSource(value: unknown): MemorySource {
  if (value === "manual" || value === "auto" || value === "tool" || value === "import") {
    return value;
  }
  return "manual";
}

function toRecord(row: RawMemoryRow): UserMemoryRecord {
  return {
    id: row.id,
    userId: row.user_id,
    category: parseCategory(row.category),
    content: row.content,
    tags: parseTags(row.tags_json),
    isPinned: Boolean(Number(row.is_pinned ?? 0)),
    source: parseSource(row.source),
    ...(row.source_conversation_id ? { sourceConversationId: row.source_conversation_id } : {}),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

const MAX_TRASH_MEMORIES_PER_USER = 20;

/** The files of a saved project whose text is in the document store. */
function storedFileIdsOf(payloadJson: string): string[] {
  try {
    const { files } = JSON.parse(payloadJson) as {
      files?: Array<{ documentHash?: unknown } | null>;
    };
    return (files ?? []).flatMap((file) =>
      typeof file?.documentHash === "string" ? [file.documentHash] : []
    );
  } catch {
    return [];
  }
}

export class UserMemoryRepository {
  private readonly db: DatabaseClient;
  private tableReady: Promise<void> | null = null;

  constructor(db?: DatabaseClient | BetterSqliteDatabase) {
    this.db = asDatabaseClient(db);
  }

  private ensureTables(): Promise<void> {
    if (!this.tableReady) {
      this.tableReady = (async () => {
        await this.db.run(
          `CREATE TABLE IF NOT EXISTS user_memories (
             id TEXT PRIMARY KEY,
             user_id TEXT NOT NULL,
             category TEXT NOT NULL DEFAULT 'general' CHECK(category IN ('preference', 'fact', 'project', 'workflow', 'general')),
             content TEXT NOT NULL,
             tags_json TEXT NOT NULL DEFAULT '[]',
             source_conversation_id TEXT,
             is_pinned INTEGER NOT NULL DEFAULT 0,
             source TEXT NOT NULL DEFAULT 'manual',
             created_at BIGINT NOT NULL,
             updated_at BIGINT NOT NULL
           )`
        );
        await this.db.run(
          `CREATE INDEX IF NOT EXISTS idx_user_memories_user_updated
             ON user_memories (user_id, updated_at DESC)`
        );
        await this.db.run(
          `CREATE TABLE IF NOT EXISTS user_memory_settings (
             user_id TEXT PRIMARY KEY,
             auto_capture_enabled INTEGER NOT NULL DEFAULT 1,
             updated_at BIGINT NOT NULL
           )`
        );
        await this.db.run(
          `CREATE TABLE IF NOT EXISTS user_memory_trash (
             id TEXT PRIMARY KEY,
             user_id TEXT NOT NULL,
             category TEXT NOT NULL,
             content TEXT NOT NULL,
             tags_json TEXT NOT NULL DEFAULT '[]',
             is_pinned INTEGER NOT NULL DEFAULT 0,
             source TEXT NOT NULL DEFAULT 'manual',
             source_conversation_id TEXT,
             created_at BIGINT NOT NULL,
             updated_at BIGINT NOT NULL,
             deleted_at BIGINT NOT NULL
           )`
        );
        await this.db.run(
          `CREATE INDEX IF NOT EXISTS idx_user_memory_trash_user_deleted
             ON user_memory_trash (user_id, deleted_at DESC)`
        );
      })().catch((err) => {
        this.tableReady = null;
        throw err;
      });
    }
    return this.tableReady;
  }

  private async archiveRowToTrash(
    tx: DatabaseClient,
    existing: RawMemoryRow,
    deletedAt: number
  ): Promise<void> {
    await tx.run(
      `INSERT INTO user_memory_trash (
         id, user_id, category, content, tags_json, is_pinned, source,
         source_conversation_id, created_at, updated_at, deleted_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         user_id = excluded.user_id,
         category = excluded.category,
         content = excluded.content,
         tags_json = excluded.tags_json,
         is_pinned = excluded.is_pinned,
         source = excluded.source,
         source_conversation_id = excluded.source_conversation_id,
         created_at = excluded.created_at,
         updated_at = excluded.updated_at,
         deleted_at = excluded.deleted_at`,
      [
        existing.id,
        existing.user_id,
        existing.category,
        existing.content,
        existing.tags_json,
        Number(existing.is_pinned ?? 0) ? 1 : 0,
        existing.source ?? "manual",
        existing.source_conversation_id ?? null,
        Number(existing.created_at),
        Number(existing.updated_at),
        deletedAt,
      ]
    );
  }

  private async trimTrash(tx: DatabaseClient, userId: string): Promise<void> {
    await tx.run(
      `DELETE FROM user_memory_trash
       WHERE user_id = ? AND id NOT IN (
         SELECT id FROM user_memory_trash WHERE user_id = ? ORDER BY deleted_at DESC LIMIT ?
       )`,
      [userId, userId, MAX_TRASH_MEMORIES_PER_USER]
    );
  }

  async getSettings(userId: string): Promise<UserMemorySettings> {
    await this.ensureTables();
    const row = await this.db.get<{
      user_id: string;
      auto_capture_enabled: number | string;
      updated_at: number | string;
    }>(
      "SELECT user_id, auto_capture_enabled, updated_at FROM user_memory_settings WHERE user_id = ?",
      [userId]
    );
    if (!row) {
      return {
        userId,
        autoCaptureEnabled: true,
        updatedAt: 0,
      };
    }
    return {
      userId: row.user_id,
      autoCaptureEnabled: Boolean(Number(row.auto_capture_enabled)),
      updatedAt: Number(row.updated_at),
    };
  }

  async setSettings(
    userId: string,
    input: { autoCaptureEnabled: boolean }
  ): Promise<UserMemorySettings> {
    await this.ensureTables();
    const now = Date.now();
    await this.db.run(
      `INSERT INTO user_memory_settings (user_id, auto_capture_enabled, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         auto_capture_enabled = excluded.auto_capture_enabled,
         updated_at = excluded.updated_at`,
      [userId, input.autoCaptureEnabled ? 1 : 0, now]
    );
    return {
      userId,
      autoCaptureEnabled: Boolean(input.autoCaptureEnabled),
      updatedAt: now,
    };
  }

  async togglePin(
    userId: string,
    memoryId: string,
    isPinned: boolean
  ): Promise<UserMemoryRecord | null> {
    await this.ensureTables();
    const existing = await this.db.get<RawMemoryRow>(
      "SELECT * FROM user_memories WHERE id = ? AND user_id = ?",
      [memoryId, userId]
    );
    if (!existing) return null;
    const now = Date.now();
    await this.db.run(
      "UPDATE user_memories SET is_pinned = ?, updated_at = ? WHERE id = ? AND user_id = ?",
      [isPinned ? 1 : 0, now, memoryId, userId]
    );
    return {
      ...toRecord(existing),
      isPinned: Boolean(isPinned),
      updatedAt: now,
    };
  }

  async save(userId: string, input: SaveMemoryInput): Promise<UserMemoryRecord> {
    await this.ensureTables();
    const content = input.content.trim().slice(0, MAX_MEMORY_CONTENT_CHARS);
    if (!content) {
      throw new Error("Memory content cannot be empty.");
    }
    const category = parseCategory(input.category);
    const tags = [
      ...new Set(
        (input.tags ?? []).map((tag) => tag.trim().toLowerCase().slice(0, 40)).filter(Boolean)
      ),
    ].slice(0, MAX_TAGS);
    const now = Date.now();

    if (input.id) {
      const existing = await this.db.get<RawMemoryRow>(
        "SELECT * FROM user_memories WHERE id = ? AND user_id = ?",
        [input.id, userId]
      );
      if (existing) {
        const nextPinned =
          typeof input.isPinned === "boolean"
            ? input.isPinned
            : Boolean(Number(existing.is_pinned ?? 0));
        const nextSource = input.source ? parseSource(input.source) : parseSource(existing.source);
        await this.db.run(
          `UPDATE user_memories
           SET category = ?, content = ?, tags_json = ?, is_pinned = ?, source = ?, source_conversation_id = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`,
          [
            category,
            content,
            JSON.stringify(tags),
            nextPinned ? 1 : 0,
            nextSource,
            input.sourceConversationId ?? existing.source_conversation_id,
            now,
            existing.id,
            userId,
          ]
        );
        const sourceConversationId =
          input.sourceConversationId ?? existing.source_conversation_id ?? undefined;
        return {
          id: existing.id,
          userId,
          category,
          content,
          tags,
          isPinned: nextPinned,
          source: nextSource,
          ...(sourceConversationId ? { sourceConversationId } : {}),
          createdAt: Number(existing.created_at),
          updatedAt: now,
        };
      }
    }

    const duplicate = await this.db.get<RawMemoryRow>(
      "SELECT * FROM user_memories WHERE user_id = ? AND lower(content) = lower(?)",
      [userId, content]
    );
    if (duplicate) {
      const mergedTags = [...new Set([...parseTags(duplicate.tags_json), ...tags])].slice(
        0,
        MAX_TAGS
      );
      const nextPinned =
        typeof input.isPinned === "boolean"
          ? input.isPinned
          : Boolean(Number(duplicate.is_pinned ?? 0));
      await this.db.run(
        `UPDATE user_memories
         SET category = ?, tags_json = ?, is_pinned = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [category, JSON.stringify(mergedTags), nextPinned ? 1 : 0, now, duplicate.id, userId]
      );
      return {
        ...toRecord(duplicate),
        category,
        tags: mergedTags,
        isPinned: nextPinned,
        updatedAt: now,
      };
    }

    const id = `mem_${randomUUID().slice(0, 12)}`;
    const isPinned = Boolean(input.isPinned);
    const source = parseSource(input.source);
    await this.db.run(
      `INSERT INTO user_memories (id, user_id, category, content, tags_json, is_pinned, source, source_conversation_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        userId,
        category,
        content,
        JSON.stringify(tags),
        isPinned ? 1 : 0,
        source,
        input.sourceConversationId ?? null,
        now,
        now,
      ]
    );

    // Enforce bounded per-user memory table size, always preserving pinned memories first.
    await this.db.run(
      `DELETE FROM user_memories
       WHERE user_id = ? AND id NOT IN (
         SELECT id FROM user_memories WHERE user_id = ? ORDER BY is_pinned DESC, updated_at DESC LIMIT ?
       )`,
      [userId, userId, MAX_MEMORIES_PER_USER]
    );

    return {
      id,
      userId,
      category,
      content,
      tags,
      isPinned,
      source,
      ...(input.sourceConversationId ? { sourceConversationId: input.sourceConversationId } : {}),
      createdAt: now,
      updatedAt: now,
    };
  }

  async list(userId: string, limit = 50): Promise<UserMemoryRecord[]> {
    await this.ensureTables();
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const rows = await this.db.all<RawMemoryRow>(
      `SELECT * FROM user_memories
       WHERE user_id = ?
       ORDER BY is_pinned DESC, updated_at DESC
       LIMIT ?`,
      [userId, safeLimit]
    );
    return rows.map(toRecord);
  }

  async delete(userId: string, memoryId: string): Promise<boolean> {
    await this.ensureTables();
    const existing = await this.db.get<RawMemoryRow>(
      "SELECT * FROM user_memories WHERE id = ? AND user_id = ?",
      [memoryId, userId]
    );
    if (!existing) return false;
    const deletedAt = Date.now();
    return this.db.transaction(async (tx) => {
      await this.archiveRowToTrash(tx, existing, deletedAt);
      await this.trimTrash(tx, userId);
      const result = await tx.run("DELETE FROM user_memories WHERE id = ? AND user_id = ?", [
        memoryId,
        userId,
      ]);
      return result.changes > 0;
    })();
  }

  async restore(userId: string, memoryId: string): Promise<UserMemoryRecord | null> {
    await this.ensureTables();
    const trashed = await this.db.get<RawMemoryRow & { deleted_at: number | string }>(
      "SELECT * FROM user_memory_trash WHERE id = ? AND user_id = ?",
      [memoryId, userId]
    );
    if (!trashed) return null;
    const now = Date.now();
    await this.db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO user_memories (
           id, user_id, category, content, tags_json, is_pinned, source,
           source_conversation_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           category = excluded.category,
           content = excluded.content,
           tags_json = excluded.tags_json,
           is_pinned = excluded.is_pinned,
           source = excluded.source,
           source_conversation_id = excluded.source_conversation_id,
           updated_at = excluded.updated_at`,
        [
          trashed.id,
          trashed.user_id,
          trashed.category,
          trashed.content,
          trashed.tags_json,
          Number(trashed.is_pinned ?? 0) ? 1 : 0,
          trashed.source ?? "manual",
          trashed.source_conversation_id ?? null,
          Number(trashed.created_at),
          now,
        ]
      );
      await tx.run("DELETE FROM user_memory_trash WHERE id = ? AND user_id = ?", [
        memoryId,
        userId,
      ]);
    })();
    return { ...toRecord(trashed), updatedAt: now };
  }

  async listTrash(
    userId: string,
    limit = 20
  ): Promise<Array<UserMemoryRecord & { deletedAt: number }>> {
    await this.ensureTables();
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
    const rows = await this.db.all<RawMemoryRow & { deleted_at: number | string }>(
      `SELECT * FROM user_memory_trash
       WHERE user_id = ?
       ORDER BY deleted_at DESC
       LIMIT ?`,
      [userId, safeLimit]
    );
    return rows.map((row) => ({ ...toRecord(row), deletedAt: Number(row.deleted_at) }));
  }

  async emptyTrash(userId: string): Promise<number> {
    await this.ensureTables();
    const res = await this.db.run("DELETE FROM user_memory_trash WHERE user_id = ?", [userId]);
    return Number(res.changes ?? 0);
  }

  async bulkAction(
    userId: string,
    memoryIds: readonly string[],
    action: "delete" | "pin" | "unpin" | "recategorize",
    category?: MemoryCategory
  ): Promise<{ affected: number }> {
    const uniqueIds = Array.from(
      new Set(memoryIds.map((id) => id.trim()).filter((id) => id.length > 0))
    ).slice(0, 100);
    if (uniqueIds.length === 0) return { affected: 0 };

    const now = Date.now();
    if (action === "delete") {
      return this.db.transaction(async (tx) => {
        let affected = 0;
        for (const id of uniqueIds) {
          const existing = await tx.get<RawMemoryRow>(
            "SELECT * FROM user_memories WHERE id = ? AND user_id = ?",
            [id, userId]
          );
          if (!existing) continue;
          await this.archiveRowToTrash(tx, existing, now);
          const res = await tx.run("DELETE FROM user_memories WHERE id = ? AND user_id = ?", [
            id,
            userId,
          ]);
          if (res.changes > 0) affected += 1;
        }
        if (affected > 0) {
          await this.trimTrash(tx, userId);
        }
        return { affected };
      })();
    }

    let affected = 0;
    if (action === "pin" || action === "unpin") {
      const pinVal = action === "pin" ? 1 : 0;
      for (const id of uniqueIds) {
        const res = await this.db.run(
          "UPDATE user_memories SET is_pinned = ?, updated_at = ? WHERE id = ? AND user_id = ?",
          [pinVal, now, id, userId]
        );
        if (res.changes > 0) affected += 1;
      }
      return { affected };
    }

    const safeCat =
      category && (MEMORY_CATEGORIES as readonly string[]).includes(category)
        ? category
        : "general";
    for (const id of uniqueIds) {
      const res = await this.db.run(
        "UPDATE user_memories SET category = ?, updated_at = ? WHERE id = ? AND user_id = ?",
        [safeCat, now, id, userId]
      );
      if (res.changes > 0) affected += 1;
    }
    return { affected };
  }

  async search(
    userId: string,
    query: string,
    limit = 8
  ): Promise<
    Array<UserMemoryRecord & { score: number; bm25Score: number; semanticScore: number }>
  > {
    const all = await this.list(userId, MAX_MEMORIES_PER_USER);
    const candidates: Bm25Candidate<UserMemoryRecord>[] = all.map((memory) => {
      const text = `${memory.category} ${memory.tags.join(" ")} ${memory.content}`;
      return {
        item: memory,
        text,
        tokens: tokenizeForBm25(text),
        recency: memory.updatedAt,
      };
    });
    const ranked = rankHybridRrf(query, candidates, Math.max(limit * 2, 16)).map(
      ({ item, score, bm25Score, semanticScore }) => ({
        ...item,
        score: item.isPinned ? Math.round(score * 1.15 * 100_000) / 100_000 : score,
        bm25Score,
        semanticScore,
      })
    );
    ranked.sort(
      (a, b) =>
        b.score - a.score || Number(b.isPinned) - Number(a.isPinned) || b.updatedAt - a.updatedAt
    );
    return ranked.slice(0, Math.max(1, limit));
  }

  /**
   * Cross-store BM25 retrieval across the user's persistent memories, Project snapshots
   * (metadata + uploaded files), and past conversation turns. Strictly scoped to `userId`.
   */
  async searchProjectAndChatKnowledge(
    userId: string,
    query: string,
    options: {
      projectId?: string;
      excludeConversationId?: string;
      queryEmbedding?: readonly number[];
      limit?: number;
    } = {}
  ): Promise<KnowledgeSearchHit[]> {
    const limit = Math.max(1, Math.min(20, options.limit ?? 8));
    const candidates: Bm25Candidate<Omit<KnowledgeSearchHit, "score">>[] = [];

    const projectRows = options.projectId
      ? await this.db.all<{
          project_id: string;
          payload_json: string;
          updated_at: number | string;
        }>(
          "SELECT project_id, payload_json, updated_at FROM project_snapshots WHERE user_id = ? AND project_id = ?",
          [userId, options.projectId]
        )
      : await this.db.all<{
          project_id: string;
          payload_json: string;
          updated_at: number | string;
        }>(
          "SELECT project_id, payload_json, updated_at FROM project_snapshots WHERE user_id = ? ORDER BY updated_at DESC LIMIT 50",
          [userId]
        );
    const storedFileIds = projectRows.flatMap((row) => storedFileIdsOf(row.payload_json));

    // 0. Pre-indexed pgvector / hybrid document chunks (avoids scanning raw project JSON blobs)
    let indexedProjectIds = new Set<string>();
    let indexedChunkHits: KnowledgeSearchHit[] = [];
    try {
      const chunkRepo = new DocumentChunkRepository(this.db);
      indexedProjectIds = await chunkRepo.listIndexedProjectIds(userId);
      if (indexedProjectIds.size + storedFileIds.length > 0) {
        const stage1Limit = Math.min(40, Math.max(limit * 3, 20));
        const scopes = options.projectId
          ? [
              { projectId: options.projectId },
              ...(storedFileIds.length ? [{ documentId: storedFileIds }] : []),
            ]
          : [{}];
        const stage1Hits = await Promise.all(
          scopes.map((scope) =>
            chunkRepo.searchHybrid(userId, query, {
              ...scope,
              ...(options.queryEmbedding ? { queryEmbedding: options.queryEmbedding } : {}),
              limit: stage1Limit,
            })
          )
        );
        const rerankedHits = await rerankHybridHits(query, stage1Hits.flat(), { topN: limit });
        indexedChunkHits = rerankedHits.map((hit) => ({
          sourceType: "project_file" as const,
          sourceId: `${hit.documentId}#${hit.chunkIndex + 1}`,
          title: hit.headingPath
            ? `${hit.documentTitle} · ${hit.headingPath}`
            : hit.citation.citationLabel,
          snippet: hit.citation.excerpt,
          score: hit.rerankScore,
          bm25Score: hit.lexicalScore,
          semanticScore: hit.semanticScore,
          updatedAt: hit.updatedAt,
          ...(hit.projectId ? { projectId: hit.projectId } : {}),
        }));
      }
    } catch {
      // Graceful fallback to raw project_snapshots scan if document_chunks is not yet migrated.
    }

    // 1. Persistent memories
    const memories = await this.list(userId, MAX_MEMORIES_PER_USER);
    for (const mem of memories) {
      candidates.push({
        item: {
          sourceType: "memory",
          sourceId: mem.id,
          title: `Memory (${mem.category})`,
          snippet: mem.content.slice(0, 400),
          updatedAt: mem.updatedAt,
          category: mem.category,
          ...(mem.sourceConversationId ? { conversationId: mem.sourceConversationId } : {}),
        },
        tokens: tokenizeForBm25(`${mem.category} ${mem.tags.join(" ")} ${mem.content}`),
        recency: mem.updatedAt,
      });
    }

    // 2. Project snapshots & project files
    for (const row of projectRows) {
      const updatedAt = Number(row.updated_at);
      try {
        const parsed = JSON.parse(row.payload_json) as {
          name?: unknown;
          description?: unknown;
          instructions?: unknown;
          files?: Array<{ id?: unknown; name?: unknown; content?: unknown }>;
        };
        const projectName = typeof parsed.name === "string" ? parsed.name : row.project_id;
        const metaParts = [
          projectName,
          typeof parsed.description === "string" ? parsed.description : "",
          typeof parsed.instructions === "string" ? parsed.instructions : "",
        ].filter(Boolean);
        if (metaParts.length > 0) {
          const metaText = metaParts.join(" — ");
          candidates.push({
            item: {
              sourceType: "project_meta",
              sourceId: `project:${row.project_id}`,
              title: `Project: ${projectName}`,
              snippet: metaText.slice(0, 400),
              updatedAt,
              projectId: row.project_id,
            },
            tokens: tokenizeForBm25(metaText),
            recency: updatedAt,
          });
        }
        if (!indexedProjectIds.has(row.project_id) && Array.isArray(parsed.files)) {
          for (const file of parsed.files) {
            const fileName = typeof file?.name === "string" ? file.name : "untitled";
            const fileContent = typeof file?.content === "string" ? file.content : "";
            if (!fileContent.trim()) continue;
            const chunks = chunkText(fileContent, 600, 100);
            chunks.forEach((chunk, index) => {
              candidates.push({
                item: {
                  sourceType: "project_file",
                  sourceId: `project:${row.project_id}:file:${fileName}#${index + 1}`,
                  title: `${projectName} / ${fileName}`,
                  snippet: chunk.slice(0, 450),
                  updatedAt,
                  projectId: row.project_id,
                },
                tokens: tokenizeForBm25(`${projectName} ${fileName} ${chunk}`),
                recency: updatedAt,
              });
            });
          }
        }
      } catch {
        // Ignore malformed snapshot JSON
      }
    }

    // 3. Past conversations owned by the same user
    const chatRows = options.excludeConversationId
      ? await this.db.all<{
          id: string;
          conversation_id: string;
          role: string;
          content: string;
          created_at: number | string;
          title: string;
        }>(
          `SELECT m.id, m.conversation_id, m.role, m.content, m.created_at, c.title
           FROM chat_messages m
           JOIN conversations c ON c.id = m.conversation_id AND c.user_id = m.user_id
           WHERE m.user_id = ? AND m.conversation_id <> ? AND c.is_archived = 0
           ORDER BY m.created_at DESC
           LIMIT 400`,
          [userId, options.excludeConversationId]
        )
      : await this.db.all<{
          id: string;
          conversation_id: string;
          role: string;
          content: string;
          created_at: number | string;
          title: string;
        }>(
          `SELECT m.id, m.conversation_id, m.role, m.content, m.created_at, c.title
           FROM chat_messages m
           JOIN conversations c ON c.id = m.conversation_id AND c.user_id = m.user_id
           WHERE m.user_id = ? AND c.is_archived = 0
           ORDER BY m.created_at DESC
           LIMIT 400`,
          [userId]
        );

    for (const msg of chatRows) {
      const text = msg.content.trim();
      if (text.length < 12) continue;
      const createdAt = Number(msg.created_at);
      candidates.push({
        item: {
          sourceType: "past_chat",
          sourceId: `chat:${msg.conversation_id}:${msg.id}`,
          title: `Chat: ${msg.title} (${msg.role})`,
          snippet: text.slice(0, 400),
          updatedAt: createdAt,
          conversationId: msg.conversation_id,
        },
        tokens: tokenizeForBm25(`${msg.title} ${text}`),
        recency: createdAt,
      });
    }

    const inMemoryHits = rankHybridRrf(query, candidates, limit).map(
      ({ item, score, bm25Score, semanticScore }) => ({
        ...item,
        score,
        bm25Score,
        semanticScore,
      })
    );
    if (indexedChunkHits.length === 0) return inMemoryHits;
    const merged = [...indexedChunkHits, ...inMemoryHits];
    merged.sort(
      (a, b) =>
        b.score - a.score ||
        (b.semanticScore ?? 0) - (a.semanticScore ?? 0) ||
        (b.bm25Score ?? 0) - (a.bm25Score ?? 0) ||
        b.updatedAt - a.updatedAt
    );
    return merged.slice(0, limit);
  }

  async findConflicts(userId: string): Promise<MemoryConflictPair[]> {
    return detectMemoryConflicts(await this.list(userId, MAX_MEMORIES_PER_USER));
  }

  async findDuplicates(userId: string): Promise<MemoryDuplicatePair[]> {
    return detectMemoryDuplicates(await this.list(userId, MAX_MEMORIES_PER_USER));
  }

  async mergeDuplicate(
    userId: string,
    keepId: string,
    dropId: string,
    pinKept?: boolean
  ): Promise<{ kept: UserMemoryRecord; droppedId: string } | null> {
    if (!keepId || !dropId || keepId === dropId) return null;
    const keptRow = await this.db.get<RawMemoryRow>(
      "SELECT * FROM user_memories WHERE id = ? AND user_id = ?",
      [keepId, userId]
    );
    const dropRow = await this.db.get<RawMemoryRow>(
      "SELECT * FROM user_memories WHERE id = ? AND user_id = ?",
      [dropId, userId]
    );
    if (!keptRow || !dropRow) return null;

    const mergedTags = [
      ...new Set([...parseTags(keptRow.tags_json), ...parseTags(dropRow.tags_json)]),
    ].slice(0, MAX_TAGS);
    const nextPinned =
      Boolean(Number(keptRow.is_pinned ?? 0)) ||
      Boolean(Number(dropRow.is_pinned ?? 0)) ||
      Boolean(pinKept);
    const now = Date.now();

    await this.db.run(
      "UPDATE user_memories SET tags_json = ?, is_pinned = ?, updated_at = ? WHERE id = ? AND user_id = ?",
      [JSON.stringify(mergedTags), nextPinned ? 1 : 0, now, keepId, userId]
    );
    await this.db.run("DELETE FROM user_memories WHERE id = ? AND user_id = ?", [dropId, userId]);

    return {
      kept: {
        ...toRecord(keptRow),
        tags: mergedTags,
        isPinned: nextPinned,
        updatedAt: now,
      },
      droppedId: dropId,
    };
  }

  async clearAutoCapturedUnpinned(userId: string): Promise<number> {
    await this.ensureTables();
    const res = await this.db.run(
      `DELETE FROM user_memories
       WHERE user_id = ? AND source = 'auto' AND is_pinned = 0`,
      [userId]
    );
    return Number(res.changes ?? 0);
  }
}

export interface MemoryConflictPair {
  memoryAId: string;
  memoryBId: string;
  category: MemoryCategory;
  reason: string;
  overlapTokens: string[];
}

export interface MemoryDuplicatePair {
  memoryAId: string;
  memoryBId: string;
  category: MemoryCategory;
  similarity: number;
  reason: string;
}

const POSITIVE_POLARITY_RE = /\b(always|prefer|use|enable|want|like|default to)\b/i;
const NEGATIVE_POLARITY_RE = /\b(never|avoid|don'?t|do not|disable|stop|dislike|no longer)\b/i;

export function detectMemoryConflicts(memories: readonly UserMemoryRecord[]): MemoryConflictPair[] {
  const conflicts: MemoryConflictPair[] = [];
  const tokenized = memories.map((m) => ({
    mem: m,
    tokens: new Set(tokenizeForBm25(m.content).filter((t) => t.length >= 3)),
    hasPos: POSITIVE_POLARITY_RE.test(m.content),
    hasNeg: NEGATIVE_POLARITY_RE.test(m.content),
  }));

  for (let i = 0; i < tokenized.length; i += 1) {
    for (let j = i + 1; j < tokenized.length; j += 1) {
      const a = tokenized[i]!;
      const b = tokenized[j]!;
      if (a.mem.category !== b.mem.category) continue;
      const overlap = [...a.tokens].filter((t) => b.tokens.has(t));
      if (overlap.length < 2) continue;

      const opposingPolarity = (a.hasPos && b.hasNeg) || (a.hasNeg && b.hasPos);
      const unionSize = new Set([...a.tokens, ...b.tokens]).size;
      const jaccard = unionSize > 0 ? overlap.length / unionSize : 0;

      if (opposingPolarity) {
        conflicts.push({
          memoryAId: a.mem.id,
          memoryBId: b.mem.id,
          category: a.mem.category,
          reason: `Opposing guidance on ${overlap.slice(0, 3).join(", ")}`,
          overlapTokens: overlap.slice(0, 5),
        });
      } else if (
        (a.mem.category === "preference" || a.mem.category === "workflow") &&
        jaccard >= 0.4 &&
        a.mem.content.trim().toLowerCase() !== b.mem.content.trim().toLowerCase()
      ) {
        conflicts.push({
          memoryAId: a.mem.id,
          memoryBId: b.mem.id,
          category: a.mem.category,
          reason: `Potentially conflicting ${a.mem.category} rules on ${overlap.slice(0, 3).join(", ")}`,
          overlapTokens: overlap.slice(0, 5),
        });
      }
    }
  }
  return conflicts.slice(0, 25);
}

export function detectMemoryDuplicates(
  memories: readonly UserMemoryRecord[]
): MemoryDuplicatePair[] {
  const duplicates: MemoryDuplicatePair[] = [];
  const tokenized = memories.map((m) => ({
    mem: m,
    normalized: m.content.trim().toLowerCase(),
    tokens: new Set(tokenizeForBm25(m.content).filter((t) => t.length >= 3)),
    hasPos: POSITIVE_POLARITY_RE.test(m.content),
    hasNeg: NEGATIVE_POLARITY_RE.test(m.content),
  }));

  for (let i = 0; i < tokenized.length; i += 1) {
    for (let j = i + 1; j < tokenized.length; j += 1) {
      const a = tokenized[i]!;
      const b = tokenized[j]!;
      if (a.mem.category !== b.mem.category) continue;
      if (a.normalized === b.normalized) continue;
      const opposingPolarity = (a.hasPos && b.hasNeg) || (a.hasNeg && b.hasPos);
      if (opposingPolarity) continue;
      const overlap = [...a.tokens].filter((t) => b.tokens.has(t));
      if (overlap.length < 2) continue;
      const unionSize = new Set([...a.tokens, ...b.tokens]).size;
      const jaccard = unionSize > 0 ? overlap.length / unionSize : 0;
      if (jaccard >= 0.55) {
        duplicates.push({
          memoryAId: a.mem.id,
          memoryBId: b.mem.id,
          category: a.mem.category,
          similarity: Math.round(jaccard * 100) / 100,
          reason: `${Math.round(jaccard * 100)}% keyword overlap on ${overlap.slice(0, 3).join(", ")}`,
        });
      }
    }
  }
  return duplicates.sort((a, b) => b.similarity - a.similarity).slice(0, 25);
}
