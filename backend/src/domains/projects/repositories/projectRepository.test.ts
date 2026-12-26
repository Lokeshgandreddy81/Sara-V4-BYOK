import assert from "node:assert/strict";
import test from "node:test";
import type { ProjectSnapshot } from "@charan-interiors/contracts";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { SkillRepository } from "../../skills/repositories/skillRepository.js";
import { createProjectRepository } from "../../../composition/projectRepository.js";
import { UserMemoryRepository } from "../../chat/repositories/userMemoryRepository.js";
import { DocumentChunkRepository } from "../../../platform/rag/documentChunkRepository.js";

function createProject(id: string, overrides: Partial<ProjectSnapshot> = {}): ProjectSnapshot {
  return {
    id,
    name: id,
    colorTag: "stone",
    createdAt: 1,
    updatedAt: 1,
    sessionCount: 0,
    ...overrides,
  };
}

test("replacing a user's projects prunes only that user's stale skill associations", async () => {
  const db = openChatDatabase(":memory:");
  const projects = createProjectRepository(db);
  const skills = new SkillRepository(db);
  const skill = await skills.create({
    name: "project-skill",
    description: "A project scoped skill.",
    scope: "builtin",
    storagePath: "/skills/project-skill",
  });

  await projects.replace("owner-a", { projects: [createProject("shared-project-id")] });
  await projects.replace("owner-b", { projects: [createProject("shared-project-id")] });
  await skills.setProjectSkills("owner-a", "shared-project-id", [skill.id]);
  await skills.setProjectSkills("owner-b", "shared-project-id", [skill.id]);

  await projects.replace("owner-a", { projects: [] });
  await projects.replace("owner-a", { projects: [createProject("shared-project-id")] });

  assert.deepEqual(await skills.getProjectSkills("owner-a", "shared-project-id"), []);
  assert.deepEqual(
    (await skills.getProjectSkills("owner-b", "shared-project-id")).map(({ id }) => id),
    [skill.id]
  );
});

test("ProjectRepository auto-indexes project files into document_chunks for hybrid knowledge retrieval and prunes removed projects", async () => {
  const db = openChatDatabase(":memory:");
  const projects = createProjectRepository(db);
  const memoryRepo = new UserMemoryRepository(db);
  const chunkRepo = new DocumentChunkRepository(db);

  await projects.replace("owner-a", {
    projects: [
      createProject("proj-rag", {
        name: "Architecture Notes",
        files: [
          {
            id: "file-1",
            name: "retrieval.md",
            size: 180,
            uploadedAt: 100,
            content:
              "# Hybrid Retrieval\n\n## pgvector HNSW\n\nWe combine HNSW cosine similarity with Postgres tsvector GIN full-text search via Reciprocal Rank Fusion.",
          },
        ],
      }),
    ],
  });

  await projects.replace("owner-b", {
    projects: [
      createProject("proj-rag", {
        name: "Owner B Private Notes",
        files: [
          {
            id: "file-b",
            name: "secret.md",
            size: 120,
            uploadedAt: 100,
            content: "# Secret\n\nOwner B pgvector HNSW Reciprocal Rank Fusion private spec.",
          },
        ],
      }),
    ],
  });

  const indexedA = await chunkRepo.listIndexedProjectIds("owner-a");
  assert.equal(indexedA.has("proj-rag"), true);

  const hits = await memoryRepo.searchProjectAndChatKnowledge(
    "owner-a",
    "pgvector HNSW Reciprocal Rank Fusion",
    { projectId: "proj-rag", limit: 5 }
  );
  assert.ok(hits.length >= 1);
  assert.equal(hits[0]!.sourceType, "project_file");
  assert.ok(hits[0]!.title.includes("Architecture Notes / retrieval.md"));
  assert.ok(hits[0]!.title.includes("Hybrid Retrieval > pgvector HNSW"));
  assert.ok(hits.every((h) => !h.snippet.includes("Owner B")));

  // Removing owner-a's project prunes owner-a's chunks without touching owner-b's chunks.
  await projects.replace("owner-a", { projects: [] });
  assert.equal((await chunkRepo.listIndexedProjectIds("owner-a")).size, 0);
  assert.equal((await chunkRepo.listIndexedProjectIds("owner-b")).has("proj-rag"), true);
});

test("ProjectRepository persists dense BYOK embeddings on save so semantic-only queries retrieve project files", async () => {
  const db = openChatDatabase(":memory:");
  const projects = createProjectRepository(db, {
    embedder: async (_userId, texts) => ({
      model: "text-embedding-3-small",
      vectors: texts.map(() => [0.99, 0.14, 0, 0]),
    }),
  });
  const memoryRepo = new UserMemoryRepository(db);

  await projects.replace("owner-a", {
    projects: [
      createProject("proj-semantic", {
        name: "Finance Notes",
        files: [
          {
            id: "f-sem",
            name: "runway.md",
            size: 90,
            uploadedAt: 100,
            content: "Monthly cloud burn rate and runway projections for Q4.",
          },
        ],
      }),
    ],
  });

  // Query has zero lexical overlap with the document text, relying purely on the persisted dense vector.
  const hits = await memoryRepo.searchProjectAndChatKnowledge(
    "owner-a",
    "completely unrelated words",
    {
      projectId: "proj-semantic",
      queryEmbedding: [1, 0, 0, 0],
      limit: 5,
    }
  );

  assert.equal(hits.length, 1);
  assert.equal(hits[0]!.sourceType, "project_file");
  assert.ok((hits[0]!.semanticScore ?? 0) > 0.95);
});

test("saving projects again embeds only the files that changed", async () => {
  const embedded: string[] = [];
  const projects = createProjectRepository(openChatDatabase(":memory:"), {
    embedder: async (_userId, texts) => {
      embedded.push(...texts);
      return { model: "text-embedding-3-small", vectors: texts.map(() => [1, 0]) };
    },
  });
  const file = (id: string, content: string) => ({
    id,
    name: `${id}.md`,
    size: content.length,
    uploadedAt: 1,
    content,
  });
  const save = (...files: ReturnType<typeof file>[]) =>
    projects.replace("owner", { projects: [createProject("notes", { files })] });

  await save(file("a", "About rivers."), file("b", "About lakes."));
  assert.equal(embedded.length, 2);
  await save(file("a", "About rivers."), file("b", "About glaciers."));
  assert.equal(embedded.length, 3);
  assert.match(embedded[2]!, /glaciers/);
});

test("the knowledge search finds a project's files in the document store", async () => {
  const db = openChatDatabase(":memory:");
  const projects = createProjectRepository(db);
  const store = new DocumentChunkRepository(db);
  for (const [documentId, title, text] of [
    ["hash-rivers", "rivers.pdf", "The Danube passes four capital cities."],
    ["hash-other", "private.pdf", "The Danube is not part of this project."],
  ] as const) {
    await store.upsertDocumentChunks("owner", {
      documentId,
      documentTitle: title,
      chunks: [{ chunkIndex: 0, content: text, pageNumber: 7 }],
    });
  }
  await projects.replace("owner", {
    projects: [
      createProject("geography", {
        files: [
          { id: "f", name: "rivers.pdf", size: 10, uploadedAt: 1, documentHash: "hash-rivers" },
        ],
      }),
    ],
  });

  const hits = await new UserMemoryRepository(db).searchProjectAndChatKnowledge(
    "owner",
    "Danube capital cities",
    { projectId: "geography" }
  );
  const files = hits.filter(({ sourceType }) => sourceType === "project_file");
  assert.equal(files.length, 1);
  assert.match(files[0]!.snippet, /four capital cities/);
});
