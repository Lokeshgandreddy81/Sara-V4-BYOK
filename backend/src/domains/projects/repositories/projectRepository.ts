import type {
  ImportProjectsRequest,
  ProjectSnapshot,
  ReplaceProjectsRequest,
} from "@charan-interiors/contracts";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";
import {
  chunkDocumentContent,
  DocumentChunkRepository,
} from "../../../platform/rag/documentChunkRepository.js";
import { logEvent } from "../../../platform/observability/logger.js";

export type ProjectChunkEmbedder = (
  userId: string,
  texts: readonly string[]
) => Promise<{ model: string; vectors: number[][] } | null>;

type ProjectFile = NonNullable<ProjectSnapshot["files"]>[number];

/** What the search index needs of a file whose text is in the project itself. */
function indexEntry(project: ProjectSnapshot, file: ProjectFile) {
  return {
    documentId: `project:${project.id}:file:${file.id}`,
    documentTitle: `${project.name} / ${file.name}`,
    content: file.content?.trim() ?? "",
  };
}

/** The files of projects and of the messages in them whose text is in the document store. */
export function storedDocumentsOf(projects: readonly ProjectSnapshot[]): Set<string> {
  return new Set(
    projects
      .flatMap(({ files = [], sessions = [] }) => [
        ...files,
        ...sessions.flatMap(({ messages }) =>
          messages.flatMap(({ attachments = [] }) => attachments)
        ),
      ])
      .flatMap(({ documentHash }) => (documentHash ? [documentHash] : []))
  );
}

export class ProjectRepository {
  private readonly db: DatabaseClient;
  private readonly chunks: DocumentChunkRepository;

  constructor(
    db?: DatabaseClient | BetterSqliteDatabase,
    private readonly skillAssignments?: ProjectSkillAssignmentPruner,
    private readonly embedder?: ProjectChunkEmbedder
  ) {
    this.db = asDatabaseClient(db);
    this.chunks = new DocumentChunkRepository(this.db);
  }

  private async syncProjectChunks(
    userId: string,
    projects: readonly ProjectSnapshot[],
    replaced?: readonly ProjectSnapshot[]
  ): Promise<void> {
    try {
      const indexed = new Map(
        (replaced ?? []).flatMap((project) =>
          (project.files ?? []).map((file) => {
            const entry = indexEntry(project, file);
            return [entry.documentId, entry] as const;
          })
        )
      );
      const retainedDocIds: string[] = [];
      for (const project of projects) {
        const files = project.files ?? [];
        for (const file of files) {
          const { documentId, documentTitle, content } = indexEntry(project, file);
          if (!content) continue;
          retainedDocIds.push(documentId);
          // Projects are saved with every message, and embeddings cost the user money.
          const known = indexed.get(documentId);
          if (known?.content === content && known.documentTitle === documentTitle) continue;
          const rawChunks = chunkDocumentContent(content);
          let embedded: { model: string; vectors: number[][] } | null = null;
          if (this.embedder && rawChunks.length > 0) {
            try {
              embedded = await this.embedder(
                userId,
                rawChunks.map((c) => `${documentTitle}\n${c.headingPath ?? ""}\n${c.content}`)
              );
            } catch {
              embedded = null;
            }
          }
          const enrichedChunks = rawChunks.map((chunk, idx) => {
            const vector = embedded?.vectors[idx];
            return {
              ...chunk,
              ...(vector && embedded ? { embedding: vector, embeddingModel: embedded.model } : {}),
            };
          });
          await this.chunks.upsertDocumentChunks(userId, {
            documentId,
            documentTitle,
            projectId: project.id,
            chunks: enrichedChunks,
          });
        }
      }
      if (replaced) {
        await this.chunks.pruneProjectDocuments(userId, retainedDocIds);
      }
    } catch (error) {
      logEvent("WARN project chunk indexing failed", {
        error: error instanceof Error ? error.message : "UnknownError",
      });
    }
  }

  async list(userId: string): Promise<ProjectSnapshot[]> {
    const rows = await this.db.all<{ payload_json: string }>(
      "SELECT payload_json FROM project_snapshots WHERE user_id = ? ORDER BY updated_at DESC",
      [userId]
    );
    return rows.map(({ payload_json }) => JSON.parse(payload_json) as ProjectSnapshot);
  }

  /** Whether one of the user's projects has a file, in its knowledge or in a message. */
  async usesDocument(userId: string, documentId: string): Promise<boolean> {
    const row = await this.db.get(
      "SELECT 1 AS found FROM project_snapshots WHERE user_id = ? AND payload_json LIKE ? LIMIT 1",
      [userId, `%${JSON.stringify(documentId)}%`]
    );
    return Boolean(row);
  }

  /** Also returns the stored documents that no project uses any more. */
  async replace(
    userId: string,
    request: ReplaceProjectsRequest
  ): Promise<{ projects: ProjectSnapshot[]; unusedDocuments: Set<string> }> {
    const skillAssignments = this.skillAssignments;
    if (!skillAssignments) {
      throw new Error(
        "Project skill assignment cleanup is not configured for project replacement."
      );
    }

    const replaced = await this.list(userId);
    await this.db.transaction(async (tx) => {
      const retainedProjectIds = request.projects.map((project) => project.id);
      await skillAssignments.removeAssignmentsOutsideProjects(tx, userId, retainedProjectIds);
      await tx.run("DELETE FROM project_snapshots WHERE user_id = ?", [userId]);
      for (const project of request.projects) {
        await tx.run(
          `INSERT INTO project_snapshots(user_id, project_id, payload_json, updated_at)
           VALUES (?, ?, ?, ?)`,
          [userId, project.id, JSON.stringify(project), project.updatedAt]
        );
      }
    })();

    await this.syncProjectChunks(userId, request.projects, replaced);
    const projects = await this.list(userId);
    const used = storedDocumentsOf(projects);
    return {
      projects,
      unusedDocuments: new Set([...storedDocumentsOf(replaced)].filter((id) => !used.has(id))),
    };
  }

  async import(
    userId: string,
    request: ImportProjectsRequest
  ): Promise<{ imported: number; skipped: number }> {
    const newlyImported: ProjectSnapshot[] = [];
    await this.db.transaction(async (tx) => {
      for (const project of request.projects) {
        const result = await tx.run(
          `INSERT INTO project_snapshots(user_id, project_id, payload_json, updated_at)
           VALUES (?, ?, ?, ?) ON CONFLICT(user_id, project_id) DO NOTHING`,
          [userId, project.id, JSON.stringify(project), project.updatedAt]
        );
        if (result.changes > 0) {
          newlyImported.push(project);
        }
      }
    })();

    if (newlyImported.length > 0) {
      await this.syncProjectChunks(userId, newlyImported);
    }
    return {
      imported: newlyImported.length,
      skipped: request.projects.length - newlyImported.length,
    };
  }
}

export interface ProjectSkillAssignmentPruner {
  removeAssignmentsOutsideProjects(
    transaction: DatabaseClient,
    userId: string,
    retainedProjectIds: readonly string[]
  ): Promise<void>;
}
