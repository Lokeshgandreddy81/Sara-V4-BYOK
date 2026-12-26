import { randomUUID } from "node:crypto";
import type { ConversationSearchHit } from "@charan-interiors/contracts";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";

export interface ProjectSkillInheritancePort {
  inheritProjectSkills(
    transaction: DatabaseClient,
    input: {
      conversationId: string;
      projectId: string;
      userId: string;
      orgId?: string | null | undefined;
    }
  ): Promise<void>;
}

export interface StoredMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: "complete" | "interrupted";
  metadata: Record<string, unknown>;
  createdAt: number;
  sequence: number;
}

export interface StoredConversation {
  id: string;
  title: string;
  model: string;
  projectId: string | null;
  isPinned: boolean;
  isArchived: boolean;
  createdAt: number;
  updatedAt: number;
  messages: StoredMessage[];
  checkpoint: ConversationCheckpoint | null;
}

export interface ConversationCheckpoint {
  summary: string;
  coveredThroughSequence: number;
  createdAt: number;
}

const FORK_TITLE_SUFFIX = " (Fork)";
const MAX_FORK_TITLE_LENGTH = 120;

export function buildForkTitle(sourceTitle: string, customTitle?: string): string {
  const trimmedCustom = customTitle?.trim();
  if (trimmedCustom) {
    return trimmedCustom.slice(0, MAX_FORK_TITLE_LENGTH);
  }
  const base = sourceTitle.trim() || "New chat";
  if (base.endsWith(FORK_TITLE_SUFFIX)) {
    return base.length <= MAX_FORK_TITLE_LENGTH
      ? base
      : `${base.slice(0, MAX_FORK_TITLE_LENGTH - FORK_TITLE_SUFFIX.length)}${FORK_TITLE_SUFFIX}`;
  }
  return `${base.slice(0, MAX_FORK_TITLE_LENGTH - FORK_TITLE_SUFFIX.length)}${FORK_TITLE_SUFFIX}`;
}

export function escapeLikePattern(input: string): string {
  return input.replace(/[!%_]/g, (char) => `!${char}`);
}

export function extractSearchSnippet(text: string, query: string, maxLength = 120): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return "";

  const effectiveMaxLength = Math.max(1, Math.trunc(maxLength));
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return normalized.length <= effectiveMaxLength
      ? normalized
      : `${normalized.slice(0, effectiveMaxLength).trimEnd()}…`;
  }

  const matchIndex = normalized.toLowerCase().indexOf(needle);
  if (matchIndex === -1) {
    return normalized.length <= effectiveMaxLength
      ? normalized
      : `${normalized.slice(0, effectiveMaxLength).trimEnd()}…`;
  }

  if (normalized.length <= effectiveMaxLength) {
    return normalized;
  }

  const halfContext = Math.max(0, Math.floor((effectiveMaxLength - needle.length) / 2));
  let start = Math.max(0, matchIndex - halfContext);
  let end = start + effectiveMaxLength;
  if (end > normalized.length) {
    end = normalized.length;
    start = Math.max(0, end - effectiveMaxLength);
  }

  const prefix = start > 0 ? "…" : "";
  const suffix = end < normalized.length ? "…" : "";
  return `${prefix}${normalized.slice(start, end).trim()}${suffix}`;
}

export interface AttachedFiles {
  /** Where the files themselves are. */
  storagePaths: Set<string>;
  /** What their text is stored under: a hash of the file. */
  documentIds: Set<string>;
}

export function attachedFilesOf(
  messages: ReadonlyArray<{ metadata: Record<string, unknown> }>
): AttachedFiles {
  const files: AttachedFiles = { storagePaths: new Set(), documentIds: new Set() };
  for (const { metadata } of messages) {
    const attachments: unknown = metadata["attachments"];
    if (!Array.isArray(attachments)) continue;
    for (const attachment of attachments as Array<Record<string, unknown> | null>) {
      const { storagePath, documentHash } = attachment ?? {};
      if (typeof storagePath === "string") files.storagePaths.add(storagePath);
      if (typeof documentHash === "string") files.documentIds.add(documentHash);
    }
  }
  return files;
}

export class ConversationRepository {
  private readonly db: DatabaseClient;

  constructor(
    db?: DatabaseClient | BetterSqliteDatabase,
    private readonly projectSkillInheritance?: ProjectSkillInheritancePort
  ) {
    this.db = asDatabaseClient(db);
  }

  async list(userId: string): Promise<StoredConversation[]> {
    const rows = await this.db.all(
      `SELECT id, title, model, project_id, is_pinned, is_archived, created_at, updated_at
       FROM conversations WHERE user_id = ? ORDER BY is_pinned DESC, updated_at DESC`,
      [userId]
    );
    return rows.map((row) => this.mapConversation(row));
  }

  async search(
    userId: string,
    query: string,
    options?: { limit?: number | undefined; includeArchived?: boolean | undefined }
  ): Promise<ConversationSearchHit[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const rawLimit =
      typeof options?.limit === "number" && Number.isFinite(options.limit)
        ? Math.trunc(options.limit)
        : 20;
    const limit = Math.min(50, Math.max(1, rawLimit));

    const escaped = escapeLikePattern(trimmed.toLowerCase());
    const pattern = `%${escaped}%`;
    const archiveFilter = options?.includeArchived ? "" : "AND c.is_archived = 0";
    const titleArchiveFilter = options?.includeArchived ? "" : "AND is_archived = 0";

    const [messageRows, titleRows] = await Promise.all([
      this.db.all(
        `SELECT c.id AS conversation_id, c.title, c.is_pinned, c.is_archived, c.updated_at,
                m.id AS message_id, m.role AS message_role, m.content AS message_content
         FROM chat_messages m
         INNER JOIN conversations c ON c.id = m.conversation_id AND c.user_id = m.user_id
         WHERE m.user_id = ? AND c.user_id = ? ${archiveFilter} AND LOWER(m.content) LIKE ? ESCAPE '!'
         ORDER BY c.is_pinned DESC, c.updated_at DESC, m.sequence DESC
         LIMIT ?`,
        [userId, userId, pattern, limit * 3]
      ),
      this.db.all(
        `SELECT id AS conversation_id, title, is_pinned, is_archived, updated_at
         FROM conversations
         WHERE user_id = ? ${titleArchiveFilter} AND LOWER(title) LIKE ? ESCAPE '!'
         ORDER BY is_pinned DESC, updated_at DESC
         LIMIT ?`,
        [userId, pattern, limit]
      ),
    ]);

    const hitsByConversation = new Map<string, ConversationSearchHit>();

    for (const row of messageRows) {
      const conversationId = String(row["conversation_id"]);
      if (hitsByConversation.has(conversationId)) continue;
      hitsByConversation.set(conversationId, {
        conversationId,
        title: String(row["title"]),
        isPinned: Boolean(row["is_pinned"]),
        isArchived: Boolean(row["is_archived"]),
        updatedAt: Number(row["updated_at"]),
        matchType: "message",
        messageId: String(row["message_id"]),
        messageRole: row["message_role"] as "user" | "assistant",
        snippet: extractSearchSnippet(String(row["message_content"]), trimmed),
      });
    }

    for (const row of titleRows) {
      const conversationId = String(row["conversation_id"]);
      if (hitsByConversation.has(conversationId)) continue;
      hitsByConversation.set(conversationId, {
        conversationId,
        title: String(row["title"]),
        isPinned: Boolean(row["is_pinned"]),
        isArchived: Boolean(row["is_archived"]),
        updatedAt: Number(row["updated_at"]),
        matchType: "title",
        snippet: extractSearchSnippet(String(row["title"]), trimmed),
      });
    }

    return Array.from(hitsByConversation.values())
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.updatedAt - a.updatedAt)
      .slice(0, limit);
  }

  async get(userId: string, id: string): Promise<StoredConversation | null> {
    const row = await this.db.get(
      `SELECT id, title, model, project_id, is_pinned, is_archived, created_at, updated_at
       FROM conversations WHERE user_id = ? AND id = ?`,
      [userId, id]
    );
    if (!row) return null;
    const messageRows = await this.db.all(
      `SELECT id, role, content, status, metadata_json, created_at, sequence
       FROM chat_messages WHERE user_id = ? AND conversation_id = ? ORDER BY sequence ASC`,
      [userId, id]
    );
    const checkpoint = await this.getCheckpoint(userId, id);
    return {
      ...this.mapConversation(row),
      checkpoint,
      messages: messageRows.map((message) => ({
        id: String(message["id"]),
        role: message["role"] as StoredMessage["role"],
        content: String(message["content"]),
        status: message["status"] as StoredMessage["status"],
        metadata: JSON.parse(String(message["metadata_json"])) as Record<string, unknown>,
        createdAt: Number(message["created_at"]),
        sequence: Number(message["sequence"]),
      })),
    };
  }

  async getCheckpoint(
    userId: string,
    conversationId: string
  ): Promise<ConversationCheckpoint | null> {
    const row = await this.db.get(
      `SELECT summary, covered_through_sequence, created_at
       FROM conversation_checkpoints WHERE user_id = ? AND conversation_id = ?`,
      [userId, conversationId]
    );
    return row
      ? {
          summary: String(row["summary"]),
          coveredThroughSequence: Number(row["covered_through_sequence"]),
          createdAt: Number(row["created_at"]),
        }
      : null;
  }

  async saveCheckpoint(
    userId: string,
    conversationId: string,
    summary: string,
    coveredThroughSequence: number
  ): Promise<boolean> {
    const result = await this.db.run(
      `INSERT INTO conversation_checkpoints(user_id, conversation_id, summary, covered_through_sequence, created_at)
       SELECT ?, ?, ?, ?, ? WHERE EXISTS (
         SELECT 1 FROM conversations WHERE user_id = ? AND id = ?
       )
       ON CONFLICT(user_id, conversation_id) DO UPDATE SET
         summary = excluded.summary,
         covered_through_sequence = excluded.covered_through_sequence,
         created_at = excluded.created_at
       WHERE excluded.covered_through_sequence > conversation_checkpoints.covered_through_sequence`,
      [userId, conversationId, summary, coveredThroughSequence, Date.now(), userId, conversationId]
    );
    return result.changes > 0;
  }

  async create(
    userId: string,
    title: string,
    model: string,
    projectId?: string,
    orgId?: string | null
  ): Promise<StoredConversation> {
    const projectSkillInheritance = this.projectSkillInheritance;
    if (projectId && !projectSkillInheritance) {
      throw new Error("Project skill inheritance is not configured for conversation creation.");
    }

    const now = Date.now();
    const id = randomUUID();
    await this.db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO conversations(id, user_id, title, model, project_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, userId, title, model, projectId ?? null, now, now]
      );
      if (projectId && projectSkillInheritance) {
        await projectSkillInheritance.inheritProjectSkills(tx, {
          conversationId: id,
          projectId,
          userId,
          orgId,
        });
      }
    })();

    return {
      id,
      title,
      model,
      projectId: projectId ?? null,
      isPinned: false,
      isArchived: false,
      createdAt: now,
      updatedAt: now,
      messages: [],
      checkpoint: null,
    };
  }

  async update(
    userId: string,
    id: string,
    patch: {
      title?: string | undefined;
      model?: string | undefined;
      isPinned?: boolean | undefined;
      isArchived?: boolean | undefined;
      projectId?: string | null | undefined;
    }
  ): Promise<boolean> {
    const updateProject = patch.projectId !== undefined ? 1 : 0;
    const normalizedProjectId =
      typeof patch.projectId === "string" ? patch.projectId.trim() || null : null;
    const result = await this.db.run(
      `UPDATE conversations SET
        title = COALESCE(?, title),
        model = COALESCE(?, model),
        project_id = CASE WHEN ? = 1 THEN ? ELSE project_id END,
        is_pinned = COALESCE(?, is_pinned),
        is_archived = COALESCE(?, is_archived),
        updated_at = ?
       WHERE user_id = ? AND id = ?`,
      [
        patch.title ?? null,
        patch.model ?? null,
        updateProject,
        normalizedProjectId,
        patch.isPinned === undefined ? null : Number(patch.isPinned),
        patch.isArchived === undefined ? null : Number(patch.isArchived),
        Date.now(),
        userId,
        id,
      ]
    );
    return result.changes > 0;
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const result = await this.db.run("DELETE FROM conversations WHERE user_id = ? AND id = ?", [
      userId,
      id,
    ]);
    return result.changes > 0;
  }

  async deleteMessagesFrom(
    userId: string,
    conversationId: string,
    messageId: string
  ): Promise<boolean> {
    const deletedSequence = await this.db.get<{ sequence: number }>(
      `SELECT sequence FROM chat_messages WHERE user_id = ? AND conversation_id = ? AND id = ?`,
      [userId, conversationId, messageId]
    );
    if (deletedSequence) {
      await this.db.run(
        `DELETE FROM conversation_checkpoints
         WHERE user_id = ? AND conversation_id = ? AND covered_through_sequence >= ?`,
        [userId, conversationId, Number(deletedSequence.sequence)]
      );
    }
    const result = await this.db.run(
      `DELETE FROM chat_messages
       WHERE user_id = ? AND conversation_id = ? AND sequence >= (
         SELECT sequence FROM chat_messages
         WHERE user_id = ? AND conversation_id = ? AND id = ?
       )`,
      [userId, conversationId, userId, conversationId, messageId]
    );
    if (result.changes > 0) {
      await this.db.run(`UPDATE conversations SET updated_at = ? WHERE user_id = ? AND id = ?`, [
        Date.now(),
        userId,
        conversationId,
      ]);
    }
    return result.changes > 0;
  }

  async updateMessageAttachments(
    userId: string,
    conversationId: string,
    messageId: string,
    attachments: Array<{
      id?: string | undefined;
      name: string;
      size: number;
      type?: string | undefined;
      mimeType?: string | undefined;
      storagePath?: string | undefined;
    }>
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const row = await tx.get<{ metadata_json: string }>(
        `SELECT metadata_json FROM chat_messages
         WHERE user_id = ? AND conversation_id = ? AND id = ? AND role = 'user'`,
        [userId, conversationId, messageId]
      );
      if (!row) return false;
      const metadata = JSON.parse(row.metadata_json) as Record<string, unknown>;
      metadata["attachments"] = attachments;
      await tx.run(
        `UPDATE chat_messages SET metadata_json = ?
         WHERE user_id = ? AND conversation_id = ? AND id = ? AND role = 'user'`,
        [JSON.stringify(metadata), userId, conversationId, messageId]
      );
      return true;
    })();
  }

  /** What is attached to the messages of a user, in all chats together. */
  async getAttachedFiles(userId: string): Promise<AttachedFiles> {
    return this.readAttachedFiles("user_id = ? AND", [userId]);
  }

  async getReferencedUploadPaths(): Promise<Set<string>> {
    return (await this.readAttachedFiles("", [])).storagePaths;
  }

  private async readAttachedFiles(owner: string, params: string[]): Promise<AttachedFiles> {
    const rows = await this.db.all<{ metadata_json: string }>(
      `SELECT metadata_json FROM chat_messages
       WHERE ${owner} role = 'user' AND metadata_json LIKE '%"attachments"%'`,
      params
    );
    return attachedFilesOf(
      rows.map((row) => ({ metadata: JSON.parse(row.metadata_json) as Record<string, unknown> }))
    );
  }

  async appendMessage(
    userId: string,
    conversationId: string,
    message: Omit<StoredMessage, "id" | "createdAt" | "sequence"> & { id?: string | undefined }
  ): Promise<StoredMessage | null> {
    return this.db.transaction(async (tx) => {
      const conversation = await tx.get<{ id: string; title: string }>(
        "SELECT id, title FROM conversations WHERE user_id = ? AND id = ?",
        [userId, conversationId]
      );
      if (!conversation) return null;
      if (message.id) {
        const existing = await tx.get(
          `SELECT id, role, content, status, metadata_json, created_at, sequence
           FROM chat_messages
           WHERE id = ? AND user_id = ? AND conversation_id = ?`,
          [message.id, userId, conversationId]
        );
        if (existing) {
          return {
            id: String(existing["id"]),
            role: existing["role"] as StoredMessage["role"],
            content: String(existing["content"]),
            status: existing["status"] as StoredMessage["status"],
            metadata: JSON.parse(String(existing["metadata_json"])) as Record<string, unknown>,
            createdAt: Number(existing["created_at"]),
            sequence: Number(existing["sequence"]),
          };
        }
      }
      const sequenceRow = await tx.get<{ next_sequence: number }>(
        `SELECT COALESCE(MAX(sequence), -1) + 1 AS next_sequence
         FROM chat_messages WHERE user_id = ? AND conversation_id = ?`,
        [userId, conversationId]
      );
      const nextSequence = Number(sequenceRow?.next_sequence ?? 0);
      const now = Date.now();
      const id = message.id || randomUUID();
      await tx.run(
        `INSERT INTO chat_messages(id, conversation_id, user_id, role, content, status, metadata_json, sequence, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          conversationId,
          userId,
          message.role,
          message.content,
          message.status,
          JSON.stringify(message.metadata),
          nextSequence,
          now,
        ]
      );
      const title =
        message.role === "user" && nextSequence === 0
          ? message.content.slice(0, 24) + (message.content.length > 24 ? "..." : "")
          : conversation.title;
      await tx.run(
        "UPDATE conversations SET title = ?, updated_at = ? WHERE user_id = ? AND id = ?",
        [title, now, userId, conversationId]
      );
      return {
        id,
        role: message.role,
        content: message.content,
        status: message.status,
        metadata: message.metadata,
        createdAt: now,
        sequence: nextSequence,
      };
    })();
  }

  async fork(
    userId: string,
    sourceConversationId: string,
    throughMessageId: string,
    customTitle?: string
  ): Promise<StoredConversation | null> {
    return this.db.transaction(async (tx) => {
      const sourceRow = await tx.get(
        `SELECT id, title, model, project_id FROM conversations WHERE user_id = ? AND id = ?`,
        [userId, sourceConversationId]
      );
      if (!sourceRow) return null;

      const targetRow = await tx.get(
        `SELECT sequence FROM chat_messages WHERE user_id = ? AND conversation_id = ? AND id = ?`,
        [userId, sourceConversationId, throughMessageId]
      );
      if (!targetRow) return null;

      const targetSequence = Number(targetRow["sequence"]);

      const messageRows = await tx.all(
        `SELECT role, content, status, metadata_json, created_at, sequence
         FROM chat_messages
         WHERE user_id = ? AND conversation_id = ? AND sequence <= ?
         ORDER BY sequence ASC`,
        [userId, sourceConversationId, targetSequence]
      );

      const checkpointRow = await tx.get(
        `SELECT summary, covered_through_sequence, created_at
         FROM conversation_checkpoints
         WHERE user_id = ? AND conversation_id = ? AND covered_through_sequence <= ?`,
        [userId, sourceConversationId, targetSequence]
      );

      const newId = randomUUID();
      const now = Date.now();
      const forkTitle = buildForkTitle(String(sourceRow["title"]), customTitle);
      const model = String(sourceRow["model"]);
      const projectId =
        typeof sourceRow["project_id"] === "string" && sourceRow["project_id"].trim()
          ? sourceRow["project_id"]
          : null;

      await tx.run(
        `INSERT INTO conversations(id, user_id, title, model, project_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [newId, userId, forkTitle, model, projectId, now, now]
      );

      const messages: StoredMessage[] = [];
      for (const messageRow of messageRows) {
        const copiedId = randomUUID();
        const role = messageRow["role"] as StoredMessage["role"];
        const content = String(messageRow["content"]);
        const status = messageRow["status"] as StoredMessage["status"];
        const metadata = JSON.parse(String(messageRow["metadata_json"])) as Record<string, unknown>;
        const metadataJson = JSON.stringify(metadata);
        const sequence = Number(messageRow["sequence"]);
        const createdAt = Number(messageRow["created_at"]);

        await tx.run(
          `INSERT INTO chat_messages(id, conversation_id, user_id, role, content, status, metadata_json, sequence, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [copiedId, newId, userId, role, content, status, metadataJson, sequence, createdAt]
        );

        messages.push({
          id: copiedId,
          role,
          content,
          status,
          metadata,
          createdAt,
          sequence,
        });
      }

      let checkpoint: ConversationCheckpoint | null = null;
      if (checkpointRow) {
        const summary = String(checkpointRow["summary"]);
        const coveredThroughSequence = Number(checkpointRow["covered_through_sequence"]);
        const checkpointCreatedAt = Number(checkpointRow["created_at"]);

        await tx.run(
          `INSERT INTO conversation_checkpoints(user_id, conversation_id, summary, covered_through_sequence, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          [userId, newId, summary, coveredThroughSequence, checkpointCreatedAt]
        );

        checkpoint = {
          summary,
          coveredThroughSequence,
          createdAt: checkpointCreatedAt,
        };
      }

      await copyConversationSkills(tx, sourceConversationId, newId);

      return {
        id: newId,
        title: forkTitle,
        model,
        projectId,
        isPinned: false,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
        messages,
        checkpoint,
      };
    })();
  }

  /**
   * Starts a new conversation from an owned source, keeping its model, project
   * and enabled skills, seeded with the given messages. The source is unchanged.
   */
  async createBranch(
    userId: string,
    sourceConversationId: string,
    input: {
      title: string;
      messages: Array<Pick<StoredMessage, "role" | "content" | "metadata">>;
    }
  ): Promise<StoredConversation | null> {
    return this.db.transaction(async (tx) => {
      const sourceRow = await tx.get(
        `SELECT id, model, project_id FROM conversations WHERE user_id = ? AND id = ?`,
        [userId, sourceConversationId]
      );
      if (!sourceRow) return null;

      const newId = randomUUID();
      const now = Date.now();
      const title = input.title.trim().slice(0, MAX_FORK_TITLE_LENGTH) || "New chat";
      const model = String(sourceRow["model"]);
      const projectId =
        typeof sourceRow["project_id"] === "string" && sourceRow["project_id"].trim()
          ? sourceRow["project_id"]
          : null;
      await tx.run(
        `INSERT INTO conversations(id, user_id, title, model, project_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [newId, userId, title, model, projectId, now, now]
      );
      await copyConversationSkills(tx, sourceConversationId, newId);

      const messages: StoredMessage[] = [];
      for (const [index, message] of input.messages.entries()) {
        const stored: StoredMessage = {
          id: randomUUID(),
          role: message.role,
          content: message.content,
          status: "complete",
          metadata: message.metadata,
          createdAt: now + index,
          sequence: index + 1,
        };
        await tx.run(
          `INSERT INTO chat_messages(id, conversation_id, user_id, role, content, status, metadata_json, sequence, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            stored.id,
            newId,
            userId,
            stored.role,
            stored.content,
            stored.status,
            JSON.stringify(stored.metadata),
            stored.sequence,
            stored.createdAt,
          ]
        );
        messages.push(stored);
      }

      return {
        id: newId,
        title,
        model,
        projectId,
        isPinned: false,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
        messages,
        checkpoint: null,
      };
    })();
  }

  private mapConversation(row: Record<string, unknown>): StoredConversation {
    return {
      id: String(row["id"]),
      title: String(row["title"]),
      model: String(row["model"]),
      projectId:
        typeof row["project_id"] === "string" && row["project_id"].trim()
          ? row["project_id"]
          : null,
      isPinned: Boolean(row["is_pinned"]),
      isArchived: Boolean(row["is_archived"]),
      createdAt: Number(row["created_at"]),
      updatedAt: Number(row["updated_at"]),
      messages: [],
      checkpoint: null,
    };
  }
}

async function copyConversationSkills(
  tx: DatabaseClient,
  sourceConversationId: string,
  targetConversationId: string
): Promise<void> {
  const skillRows = await tx.all(
    `SELECT skill_id, enabled_at, enabled_by, explicitly_selected, preloaded_at, source
     FROM conversation_skills
     WHERE conversation_id = ?`,
    [sourceConversationId]
  );
  for (const skillRow of skillRows) {
    const preloadedAt =
      skillRow["preloaded_at"] === null || skillRow["preloaded_at"] === undefined
        ? null
        : Number(skillRow["preloaded_at"]);
    await tx.run(
      `INSERT INTO conversation_skills(conversation_id, skill_id, enabled_at, enabled_by, explicitly_selected, preloaded_at, source)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        targetConversationId,
        String(skillRow["skill_id"]),
        Number(skillRow["enabled_at"]),
        String(skillRow["enabled_by"]),
        Number(skillRow["explicitly_selected"]),
        preloadedAt,
        String(skillRow["source"]),
      ]
    );
  }
}
