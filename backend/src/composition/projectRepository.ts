import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import type { DatabaseClient } from "../platform/database/databaseClient.js";
import {
  ProjectRepository,
  type ProjectChunkEmbedder,
} from "../domains/projects/repositories/projectRepository.js";
import { SkillRepository } from "../domains/skills/repositories/skillRepository.js";
import { embedTextsForUser } from "./embeddingProvider.js";

export function createProjectRepository(
  db?: DatabaseClient | BetterSqliteDatabase,
  options?: { embedder?: ProjectChunkEmbedder | null }
): ProjectRepository {
  // Default to live BYOK embeddings in production/app composition; when an explicit SQLite test
  // DB is passed without an embedder override, stay offline-safe unless an embedder is provided.
  const embedder =
    options?.embedder === null
      ? undefined
      : (options?.embedder ?? (db ? undefined : embedTextsForUser));

  return new ProjectRepository(
    db,
    {
      async removeAssignmentsOutsideProjects(transaction, userId, retainedProjectIds) {
        await new SkillRepository(transaction).removeProjectAssignmentsOutsideProjects(
          userId,
          retainedProjectIds
        );
      },
    },
    embedder
  );
}
