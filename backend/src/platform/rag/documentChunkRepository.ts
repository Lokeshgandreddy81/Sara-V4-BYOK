import crypto from "node:crypto";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  getDatabaseDriverName,
  type DatabaseClient,
} from "../database/databaseClient.js";
import { joinChunks, type DocumentPage } from "./documentText.js";
import { denseCosineSimilarity, formatPgVectorLiteral } from "./embeddingClient.js";
import { rankByWords, searchWords, wordsOf } from "./wordSearch.js";

export interface DocumentChunkInput {
  chunkIndex: number;
  content: string;
  pageNumber?: number;
  headingPath?: string;
  embedding?: number[];
  embeddingModel?: string;
}

export interface UpsertDocumentChunksInput {
  documentId: string;
  documentTitle: string;
  projectId?: string;
  chunks: readonly DocumentChunkInput[];
}

export interface DocumentChunkHit {
  id: string;
  documentId: string;
  documentTitle: string;
  chunkIndex: number;
  content: string;
  snippet: string;
  score: number;
  lexicalScore: number;
  semanticScore: number;
  updatedAt: number;
  projectId?: string;
  pageNumber?: number;
  headingPath?: string;
}

export interface HybridChunkSearchOptions {
  projectId?: string;
  documentId?: string | readonly string[];
  startPage?: number;
  endPage?: number;
  queryEmbedding?: readonly number[];
  limit?: number;
  rrfK?: number;
  minSemanticScore?: number;
}

interface RawChunkRow {
  id: string;
  user_id: string;
  project_id: string | null;
  document_id: string;
  document_title: string;
  chunk_index: number | string;
  page_number: number | string | null;
  heading_path: string | null;
  content: string;
  content_hash: string;
  embedding_model: string | null;
  embedding_json?: string | null;
  updated_at: number | string;
}

interface PostgresHybridRow {
  id: string;
  project_id: string | null;
  document_id: string;
  document_title: string;
  chunk_index: number | string;
  page_number: number | string | null;
  heading_path: string | null;
  content: string;
  updated_at: number | string;
  lexical_score: number | string;
  semantic_score: number | string;
  rrf_score: number | string;
}

export interface StoredDocument {
  documentId: string;
  title: string;
  /** Slightly more than the text has, because its pieces overlap. */
  bytes: number;
  pages: number[];
  hasEmbeddings: boolean;
}

const MAX_CHUNK_CHARS = 4_000;
/** About 3 million characters, or 1,500 pages. */
const MAX_CHUNKS_PER_DOCUMENT = 2_500;
const ROWS_PER_INSERT = 100;

export function hashChunkContent(content: string): string {
  return crypto.createHash("sha256").update(content).digest("hex");
}

/**
 * Splits a document into heading-aware, paragraph-aligned chunks with controlled overlap
 * so both lexical FTS and dense embeddings preserve section context.
 */
export function chunkDocumentContent(
  rawText: string,
  options: { maxChars?: number; overlapChars?: number; maxChunks?: number } = {}
): Array<{ chunkIndex: number; content: string; headingPath?: string }> {
  const maxChars = Math.max(200, Math.min(MAX_CHUNK_CHARS, options.maxChars ?? 1_200));
  const overlapChars = Math.max(0, Math.min(Math.floor(maxChars / 2), options.overlapChars ?? 180));
  const maxChunks = Math.max(1, Math.min(MAX_CHUNKS_PER_DOCUMENT, options.maxChunks ?? 250));

  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const blocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const chunks: Array<{ chunkIndex: number; content: string; headingPath?: string }> = [];
  const headingStack: Array<{ level: number; text: string }> = [];
  let buffer = "";
  let bufferHeading: string | undefined;

  const currentHeadingPath = (): string | undefined =>
    headingStack.length > 0 ? headingStack.map((h) => h.text).join(" > ") : undefined;

  const flush = () => {
    const trimmed = buffer.trim();
    if (!trimmed || chunks.length >= maxChunks) return;
    chunks.push({
      chunkIndex: chunks.length,
      content: trimmed,
      ...(bufferHeading ? { headingPath: bufferHeading } : {}),
    });
    if (overlapChars > 0 && trimmed.length > overlapChars) {
      buffer = trimmed.slice(trimmed.length - overlapChars).trim();
    } else {
      buffer = "";
    }
    bufferHeading = currentHeadingPath();
  };

  for (const block of blocks) {
    if (chunks.length >= maxChunks) break;

    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(block);
    if (headingMatch && !block.includes("\n")) {
      if (buffer.trim()) flush();
      const level = headingMatch[1]!.length;
      const text = headingMatch[2]!.trim().slice(0, 120);
      while (headingStack.length > 0 && headingStack[headingStack.length - 1]!.level >= level) {
        headingStack.pop();
      }
      headingStack.push({ level, text });
      bufferHeading = currentHeadingPath();
      buffer = block;
      continue;
    }

    if (block.length > maxChars) {
      if (buffer.trim()) flush();
      let cursor = 0;
      while (cursor < block.length && chunks.length < maxChunks) {
        const end = Math.min(block.length, cursor + maxChars);
        const slice = block.slice(cursor, end).trim();
        if (slice) {
          const hp = currentHeadingPath();
          chunks.push({
            chunkIndex: chunks.length,
            content: slice,
            ...(hp ? { headingPath: hp } : {}),
          });
        }
        if (end >= block.length) break;
        cursor = Math.max(cursor + 1, end - overlapChars);
      }
      buffer = "";
      bufferHeading = currentHeadingPath();
      continue;
    }

    const candidate = buffer ? `${buffer}\n\n${block}` : block;
    if (candidate.length > maxChars && buffer.trim()) {
      flush();
      buffer = buffer ? `${buffer}\n\n${block}` : block;
    } else {
      buffer = candidate;
    }
    bufferHeading ??= currentHeadingPath();
  }

  if (buffer.trim() && chunks.length < maxChunks) {
    chunks.push({
      chunkIndex: chunks.length,
      content: buffer.trim(),
      ...(bufferHeading ? { headingPath: bufferHeading } : {}),
    });
  }

  return chunks;
}

function parseEmbeddingJson(raw: string | null | undefined): number[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === "number") {
      return parsed as number[];
    }
    return null;
  } catch {
    return null;
  }
}

export class DocumentChunkRepository {
  private readonly db: DatabaseClient;
  private readonly driver: "postgres" | "sqlite";
  private tableReady: Promise<void> | null = null;

  constructor(
    db?: DatabaseClient | BetterSqliteDatabase,
    options?: { driver?: "postgres" | "sqlite" }
  ) {
    this.db = asDatabaseClient(db);
    this.driver = options?.driver ?? (db && !("all" in db) ? "sqlite" : getDatabaseDriverName());
  }

  private ensureSqliteTable(): Promise<void> {
    if (this.driver === "postgres") return Promise.resolve();
    if (!this.tableReady) {
      this.tableReady = (async () => {
        await this.db.run(
          `CREATE TABLE IF NOT EXISTS document_chunks (
             id TEXT PRIMARY KEY,
             user_id TEXT NOT NULL,
             project_id TEXT,
             document_id TEXT NOT NULL,
             document_title TEXT NOT NULL,
             chunk_index INTEGER NOT NULL,
             page_number INTEGER,
             heading_path TEXT,
             content TEXT NOT NULL,
             content_hash TEXT NOT NULL,
             embedding_model TEXT,
             embedding_json TEXT,
             created_at BIGINT NOT NULL,
             updated_at BIGINT NOT NULL
           )`
        );
        await this.db.run(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_document_chunks_user_doc_chunk
             ON document_chunks (user_id, document_id, chunk_index)`
        );
        await this.db.run(
          `CREATE INDEX IF NOT EXISTS idx_document_chunks_user_project_updated
             ON document_chunks (user_id, project_id, updated_at DESC)`
        );
      })().catch((err) => {
        this.tableReady = null;
        throw err;
      });
    }
    return this.tableReady;
  }

  /**
   * Atomically replaces all indexed chunks for `(userId, documentId)`. With `keepExisting`, a
   * document that is stored already stays as it is, unless the new one has more pages.
   */
  async upsertDocumentChunks(
    userId: string,
    input: UpsertDocumentChunksInput,
    options: { keepExisting?: boolean } = {}
  ): Promise<{ indexedCount: number }> {
    await this.ensureSqliteTable();
    const bounded = input.chunks
      .map((chunk) => ({
        ...chunk,
        content: chunk.content.trim().slice(0, MAX_CHUNK_CHARS),
      }))
      .filter((chunk) => chunk.content.length > 0)
      .slice(0, MAX_CHUNKS_PER_DOCUMENT);

    const now = Date.now();
    const postgres = this.driver === "postgres";
    const rowPlaceholders = `(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${postgres ? "?::vector" : "?"}, ?, ?)`;
    const scope = [userId, input.documentId];
    const isKept = await this.db.transaction(async (tx) => {
      if (postgres) {
        // The app and the chat can store the same document at the same time.
        await tx.run("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [scope.join(":")]);
      }
      if (options.keepExisting) {
        const existing = await tx.get<{ last_page: number | string | null }>(
          `SELECT MAX(COALESCE(page_number, 1)) AS last_page
           FROM document_chunks WHERE user_id = ? AND document_id = ?`,
          scope
        );
        if (Number(existing?.last_page ?? 0) >= (bounded.at(-1)?.pageNumber ?? 1)) return true;
      }
      await tx.run("DELETE FROM document_chunks WHERE user_id = ? AND document_id = ?", scope);

      for (let start = 0; start < bounded.length; start += ROWS_PER_INSERT) {
        const rows = bounded
          .slice(start, start + ROWS_PER_INSERT)
          .map((chunk) => [
            `chk_${crypto.randomUUID()}`,
            userId,
            input.projectId ?? null,
            input.documentId,
            input.documentTitle,
            chunk.chunkIndex,
            chunk.pageNumber ?? null,
            chunk.headingPath ?? null,
            chunk.content,
            hashChunkContent(chunk.content),
            chunk.embeddingModel ?? null,
            chunk.embedding?.length
              ? postgres
                ? formatPgVectorLiteral(chunk.embedding)
                : JSON.stringify(chunk.embedding)
              : null,
            now,
            now,
          ]);
        await tx.run(
          `INSERT INTO document_chunks (
             id, user_id, project_id, document_id, document_title, chunk_index,
             page_number, heading_path, content, content_hash, embedding_model,
             ${postgres ? "embedding" : "embedding_json"}, created_at, updated_at
           ) VALUES ${rows.map(() => rowPlaceholders).join(", ")}`,
          rows.flat()
        );
      }
      return false;
    })();

    return { indexedCount: isKept ? 0 : bounded.length };
  }

  /** Those of the documents that are stored, in the order asked for. */
  async listStoredDocuments(
    userId: string,
    documentIds: readonly string[]
  ): Promise<StoredDocument[]> {
    if (documentIds.length === 0) return [];
    await this.ensureSqliteTable();
    const rows = await this.db.all<{
      document_id: string;
      title: string;
      page: number | string;
      bytes: number | string;
      embedded: number | string;
    }>(
      `SELECT document_id, MAX(document_title) AS title, COALESCE(page_number, 1) AS page,
         SUM(OCTET_LENGTH(content)) AS bytes,
         COUNT(${this.driver === "postgres" ? "embedding" : "embedding_json"}) AS embedded
       FROM document_chunks
       WHERE user_id = ? AND document_id IN (${documentIds.map(() => "?").join(", ")})
       GROUP BY document_id, COALESCE(page_number, 1)
       ORDER BY COALESCE(page_number, 1)`,
      [userId, ...documentIds]
    );
    const byId = new Map<string, StoredDocument>();
    for (const row of rows) {
      const document = byId.get(row.document_id) ?? {
        documentId: row.document_id,
        title: row.title,
        bytes: 0,
        pages: [],
        hasEmbeddings: false,
      };
      document.bytes += Number(row.bytes);
      document.pages.push(Number(row.page));
      document.hasEmbeddings ||= Number(row.embedded) > 0;
      byId.set(row.document_id, document);
    }
    return documentIds.flatMap((id) => byId.get(id) ?? []);
  }

  /** The text of a stored document, page by page. `maxChunks` reads only its beginning. */
  async readStoredPages(
    userId: string,
    documentId: string,
    { pages, maxChunks }: { pages?: { first: number; last: number }; maxChunks?: number } = {}
  ): Promise<DocumentPage[]> {
    await this.ensureSqliteTable();
    const rows = await this.db.all<{ page: number | string; content: string }>(
      `SELECT COALESCE(page_number, 1) AS page, content
       FROM document_chunks
       WHERE user_id = ? AND document_id = ?
         ${pages ? "AND COALESCE(page_number, 1) BETWEEN ? AND ?" : ""}
       ORDER BY chunk_index
       ${maxChunks ? "LIMIT ?" : ""}`,
      [
        userId,
        documentId,
        ...(pages ? [pages.first, pages.last] : []),
        ...(maxChunks ? [maxChunks] : []),
      ]
    );
    const byPage = new Map<number, string[]>();
    for (const row of rows) {
      const page = Number(row.page);
      byPage.set(page, [...(byPage.get(page) ?? []), row.content]);
    }
    return [...byPage].map(([pageNumber, chunks]) => ({ pageNumber, text: joinChunks(chunks) }));
  }

  async readStoredChunks(userId: string, documentId: string): Promise<DocumentChunkInput[]> {
    await this.ensureSqliteTable();
    const rows = await this.db.all<{ chunk_index: number | string; content: string }>(
      `SELECT chunk_index, content FROM document_chunks
       WHERE user_id = ? AND document_id = ? ORDER BY chunk_index`,
      [userId, documentId]
    );
    return rows.map(({ chunk_index, content }) => ({ chunkIndex: Number(chunk_index), content }));
  }

  /** Changes rows in place, so a document that was deleted in the meantime stays deleted. */
  async addEmbeddings(
    userId: string,
    documentId: string,
    chunks: readonly DocumentChunkInput[]
  ): Promise<void> {
    await this.ensureSqliteTable();
    const postgres = this.driver === "postgres";
    await this.db.transaction(async (tx) => {
      for (const { chunkIndex, embedding, embeddingModel } of chunks) {
        if (!embedding?.length) continue;
        await tx.run(
          `UPDATE document_chunks
           SET ${postgres ? "embedding = ?::vector" : "embedding_json = ?"}, embedding_model = ?
           WHERE user_id = ? AND document_id = ? AND chunk_index = ?`,
          [
            postgres ? formatPgVectorLiteral(embedding) : JSON.stringify(embedding),
            embeddingModel ?? null,
            userId,
            documentId,
            chunkIndex,
          ]
        );
      }
    })();
  }

  async deleteDocumentChunks(userId: string, documentId: string): Promise<number> {
    await this.ensureSqliteTable();
    const result = await this.db.run(
      "DELETE FROM document_chunks WHERE user_id = ? AND document_id = ?",
      [userId, documentId]
    );
    return Number(result.changes ?? 0);
  }

  /** Summarizes whether `(userId, documentId)` is indexed and whether dense embeddings exist. */
  async getDocumentIndexStatus(
    userId: string,
    documentId: string
  ): Promise<{
    documentId: string;
    indexed: boolean;
    chunkCount: number;
    hasEmbeddings: boolean;
    mode: "hybrid" | "lexical" | "none";
    updatedAt: number | null;
  }> {
    await this.ensureSqliteTable();
    const embeddingColumn = this.driver === "postgres" ? "embedding" : "embedding_json";
    const rows = await this.db.all<{
      chunk_count: number | string;
      embedded_count: number | string | null;
      latest_updated_at: number | string | null;
    }>(
      `SELECT
         COUNT(*) AS chunk_count,
         SUM(CASE WHEN ${embeddingColumn} IS NOT NULL THEN 1 ELSE 0 END) AS embedded_count,
         MAX(updated_at) AS latest_updated_at
       FROM document_chunks
       WHERE user_id = ? AND document_id = ?`,
      [userId, documentId]
    );
    const row = rows[0];
    const chunkCount = Number(row?.chunk_count ?? 0);
    const hasEmbeddings = Number(row?.embedded_count ?? 0) > 0;
    return {
      documentId,
      indexed: chunkCount > 0,
      chunkCount,
      hasEmbeddings,
      mode: chunkCount === 0 ? "none" : hasEmbeddings ? "hybrid" : "lexical",
      updatedAt:
        row?.latest_updated_at !== null && row?.latest_updated_at !== undefined
          ? Number(row.latest_updated_at)
          : null,
    };
  }

  /** Lists project IDs that already have pre-indexed chunks in `document_chunks` for `userId`. */
  async listIndexedProjectIds(userId: string): Promise<Set<string>> {
    await this.ensureSqliteTable();
    const rows = await this.db.all<{ project_id: string }>(
      `SELECT DISTINCT project_id
       FROM document_chunks
       WHERE user_id = ? AND project_id IS NOT NULL`,
      [userId]
    );
    return new Set(rows.map((row) => row.project_id));
  }

  /** Prunes stale `project:*` document chunks for `userId` not in `retainedDocumentIds`. */
  async pruneProjectDocuments(
    userId: string,
    retainedDocumentIds: readonly string[]
  ): Promise<number> {
    await this.ensureSqliteTable();
    if (retainedDocumentIds.length === 0) {
      const result = await this.db.run(
        "DELETE FROM document_chunks WHERE user_id = ? AND document_id LIKE 'project:%'",
        [userId]
      );
      return Number(result.changes ?? 0);
    }
    const placeholders = retainedDocumentIds.map(() => "?").join(", ");
    const result = await this.db.run(
      `DELETE FROM document_chunks
       WHERE user_id = ? AND document_id LIKE 'project:%' AND document_id NOT IN (${placeholders})`,
      [userId, ...retainedDocumentIds]
    );
    return Number(result.changes ?? 0);
  }

  /**
   * Hybrid Dense + Lexical search fused via Reciprocal Rank Fusion (RRF), strictly scoped to `userId`.
   */
  async searchHybrid(
    userId: string,
    queryText: string,
    options: HybridChunkSearchOptions = {}
  ): Promise<DocumentChunkHit[]> {
    await this.ensureSqliteTable();
    const limit = Math.max(1, Math.min(50, Math.floor(options.limit ?? 10)));
    const rrfK = Math.max(1, Math.floor(options.rrfK ?? 60));
    const trimmedQuery = queryText.trim();
    const hasEmbedding = Boolean(options.queryEmbedding && options.queryEmbedding.length > 0);
    if (!trimmedQuery && !hasEmbedding) return [];
    const documentIds = options.documentId === undefined ? [] : [options.documentId].flat();

    if (this.driver === "postgres") {
      const vectorLiteral = hasEmbedding ? formatPgVectorLiteral(options.queryEmbedding!) : null;
      let rows: PostgresHybridRow[];
      if (documentIds.length > 0) {
        const filters = ["dc.user_id = ?", "dc.document_id = ANY(?::text[])"];
        const scopeParams: Array<string | number | string[]> = [userId, documentIds];
        if (typeof options.startPage === "number") {
          filters.push("dc.page_number >= ?");
          scopeParams.push(options.startPage);
        }
        if (typeof options.endPage === "number") {
          filters.push("dc.page_number <= ?");
          scopeParams.push(options.endPage);
        }
        const candidateLimit = Math.max(limit * 4, 40);
        // A page needs only some of the words of a question, and a rare word says more than a
        // common one. Postgres itself wants every word and has no weights.
        rows = await this.db.all<PostgresHybridRow>(
          `WITH scoped AS (
             SELECT dc.id, dc.updated_at, dc.embedding, dc.fts
             FROM document_chunks dc
             WHERE ${filters.join(" AND ")}
           ),
           matches AS (
             SELECT s.id, words.word, ts_rank(s.fts, words.query) AS frequency
             FROM (
               SELECT word, plainto_tsquery('english', word) AS query
               FROM unnest(?::text[]) AS word
             ) words
             JOIN scoped s ON s.fts @@ words.query
           ),
           rarity AS (
             SELECT word, LN(1 + (SELECT COUNT(*) FROM scoped)::DOUBLE PRECISION / COUNT(*)) AS weight
             FROM matches
             GROUP BY word
           ),
           lexical AS (
             SELECT m.id, SUM(r.weight * m.frequency) AS lex_score,
               ROW_NUMBER() OVER (ORDER BY SUM(r.weight * m.frequency) DESC, m.id) AS lex_rank
             FROM matches m
             JOIN rarity r ON r.word = m.word
             GROUP BY m.id
             ORDER BY lex_rank
             LIMIT ?
           ),
           semantic AS (
             SELECT
               s.id,
               (1.0 - (s.embedding <=> ?::vector))::DOUBLE PRECISION AS sem_score,
               ROW_NUMBER() OVER (
                 ORDER BY s.embedding <=> ?::vector ASC, s.updated_at DESC
               ) AS sem_rank
             FROM scoped s
             WHERE ?::vector IS NOT NULL
               AND s.embedding IS NOT NULL
             ORDER BY sem_rank
             LIMIT ?
           ),
           fused AS (
             SELECT
               COALESCE(l.id, sem.id) AS id,
               COALESCE(l.lex_score, 0.0)::DOUBLE PRECISION AS lexical_score,
               COALESCE(sem.sem_score, 0.0)::DOUBLE PRECISION AS semantic_score,
               (
                 CASE WHEN l.lex_rank IS NOT NULL THEN 1.0 / (? + l.lex_rank) ELSE 0.0 END +
                 CASE WHEN sem.sem_rank IS NOT NULL THEN 1.0 / (? + sem.sem_rank) ELSE 0.0 END
               )::DOUBLE PRECISION AS rrf_score
             FROM lexical l
             FULL OUTER JOIN semantic sem ON l.id = sem.id
           )
           SELECT
             dc.id, dc.project_id, dc.document_id, dc.document_title,
             dc.chunk_index, dc.page_number, dc.heading_path, dc.content, dc.updated_at,
             f.lexical_score, f.semantic_score, f.rrf_score
           FROM fused f
           JOIN document_chunks dc ON dc.id = f.id
           ORDER BY f.rrf_score DESC, f.semantic_score DESC, f.lexical_score DESC, dc.updated_at DESC
           LIMIT ?`,
          [
            ...scopeParams,
            searchWords(trimmedQuery),
            candidateLimit,
            vectorLiteral,
            vectorLiteral,
            vectorLiteral,
            candidateLimit,
            rrfK,
            rrfK,
            limit,
          ]
        );
      } else {
        rows = await this.db.all<PostgresHybridRow>(
          `SELECT * FROM match_document_chunks_hybrid(?, ?, ?::vector, ?, ?, ?)`,
          [
            userId,
            searchWords(trimmedQuery).join(" or "),
            vectorLiteral,
            options.projectId ?? null,
            limit,
            rrfK,
          ]
        );
      }
      return rows.map((row) => ({
        id: row.id,
        documentId: row.document_id,
        documentTitle: row.document_title,
        chunkIndex: Number(row.chunk_index),
        content: row.content,
        snippet: row.content.slice(0, 450),
        score: Math.round(Number(row.rrf_score) * 100_000) / 100_000,
        lexicalScore: Math.round(Number(row.lexical_score) * 10_000) / 10_000,
        semanticScore: Math.round(Number(row.semantic_score) * 10_000) / 10_000,
        updatedAt: Number(row.updated_at),
        ...(row.project_id ? { projectId: row.project_id } : {}),
        ...(row.page_number !== null && row.page_number !== undefined
          ? { pageNumber: Number(row.page_number) }
          : {}),
        ...(row.heading_path ? { headingPath: row.heading_path } : {}),
      }));
    }

    let rows: RawChunkRow[];
    if (documentIds.length > 0) {
      const params: Array<string | number> = [userId, ...documentIds];
      const filters = ["user_id = ?", `document_id IN (${documentIds.map(() => "?").join(", ")})`];
      if (typeof options.startPage === "number") {
        filters.push("page_number >= ?");
        params.push(options.startPage);
      }
      if (typeof options.endPage === "number") {
        filters.push("page_number <= ?");
        params.push(options.endPage);
      }
      rows = await this.db.all<RawChunkRow>(
        `SELECT * FROM document_chunks
         WHERE ${filters.join(" AND ")}
         ORDER BY chunk_index ASC`,
        params
      );
    } else {
      rows = options.projectId
        ? await this.db.all<RawChunkRow>(
            `SELECT * FROM document_chunks
             WHERE user_id = ? AND project_id = ?
             ORDER BY updated_at DESC
             LIMIT 2000`,
            [userId, options.projectId]
          )
        : await this.db.all<RawChunkRow>(
            `SELECT * FROM document_chunks
             WHERE user_id = ?
             ORDER BY updated_at DESC
             LIMIT 2000`,
            [userId]
          );
    }

    if (rows.length === 0) return [];

    const bm25Map = new Map<string, { rank: number; score: number }>();
    if (trimmedQuery) {
      const bm25Ranked = rankByWords(
        trimmedQuery,
        rows.map((row) => ({
          item: row.id,
          tokens: wordsOf(`${row.document_title} ${row.heading_path ?? ""} ${row.content}`),
          recency: Number(row.updated_at),
        })),
        rows.length
      );
      bm25Ranked.forEach((entry, idx) => {
        bm25Map.set(entry.item, { rank: idx + 1, score: entry.score });
      });
    }

    const semanticMap = new Map<string, { rank: number; score: number }>();
    if (hasEmbedding) {
      const minSemanticScore = options.minSemanticScore ?? 0.15;
      const scored: Array<{ id: string; score: number; updatedAt: number }> = [];
      for (const row of rows) {
        const vec = parseEmbeddingJson(row.embedding_json);
        if (!vec || vec.length !== options.queryEmbedding!.length) continue;
        const sim = denseCosineSimilarity(options.queryEmbedding!, vec);
        if (sim >= minSemanticScore) {
          scored.push({
            id: row.id,
            score: Math.round(sim * 10_000) / 10_000,
            updatedAt: Number(row.updated_at),
          });
        }
      }
      scored.sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt);
      scored.forEach((entry, idx) => {
        semanticMap.set(entry.id, { rank: idx + 1, score: entry.score });
      });
    }

    const hits: DocumentChunkHit[] = [];
    for (const row of rows) {
      const lex = bm25Map.get(row.id);
      const sem = semanticMap.get(row.id);
      if (!lex && !sem) continue;
      const rrf = (lex ? 1 / (rrfK + lex.rank) : 0) + (sem ? 1 / (rrfK + sem.rank) : 0);
      hits.push({
        id: row.id,
        documentId: row.document_id,
        documentTitle: row.document_title,
        chunkIndex: Number(row.chunk_index),
        content: row.content,
        snippet: row.content.slice(0, 450),
        score: Math.round(rrf * 100_000) / 100_000,
        lexicalScore: lex?.score ?? 0,
        semanticScore: sem?.score ?? 0,
        updatedAt: Number(row.updated_at),
        ...(row.project_id ? { projectId: row.project_id } : {}),
        ...(row.page_number !== null && row.page_number !== undefined
          ? { pageNumber: Number(row.page_number) }
          : {}),
        ...(row.heading_path ? { headingPath: row.heading_path } : {}),
      });
    }

    hits.sort(
      (a, b) =>
        b.score - a.score ||
        b.semanticScore - a.semanticScore ||
        b.lexicalScore - a.lexicalScore ||
        b.updatedAt - a.updatedAt
    );
    return hits.slice(0, limit);
  }
}
