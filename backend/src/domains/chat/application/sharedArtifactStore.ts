import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { redactSecretsString } from "../../../platform/observability/logger.js";
import type { SwarmSessionExtraTool } from "./swarmToolSession.js";

export type SharedArtifactKind = "markdown" | "json" | "table" | "diff" | "finding";

export interface SharedArtifact {
  key: string;
  title: string;
  kind: SharedArtifactKind;
  version: number;
  author: string;
  content: string;
  updatedAt: number;
}

export interface SharedArtifactStoreOptions {
  /** Legacy JSON location. New revisions live in a SQLite file alongside it. */
  persistPath?: string | undefined;
}

export type PublishArtifactResult =
  | { status: "published"; key: string; version: number; kind: SharedArtifactKind }
  | {
      status: "version_conflict";
      key: string;
      expectedVersion: number;
      currentVersion: number;
      currentAuthor: string;
    }
  | { status: "rejected"; reason: string };

const MAX_ARTIFACTS_PER_RUN = 32;
const MAX_ARTIFACT_CONTENT_CHARS = 16_000;
const SAFE_ARTIFACT_KEY_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,79}$/;
const VALID_ARTIFACT_KINDS = new Set<SharedArtifactKind>([
  "markdown",
  "json",
  "table",
  "diff",
  "finding",
]);

function importLegacySnapshot(db: Database.Database, filename: string): void {
  let raw: string;
  try {
    raw = fs.readFileSync(filename, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
    throw err;
  }
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("Invalid artifact snapshot");
  const artifacts = new Map<string, SharedArtifact>();
  for (const item of parsed) {
    if (artifacts.size >= MAX_ARTIFACTS_PER_RUN) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const key = typeof rec["key"] === "string" ? rec["key"].trim() : "";
    const kind = rec["kind"] as SharedArtifactKind;
    const content = typeof rec["content"] === "string" ? rec["content"] : "";
    const version =
      typeof rec["version"] === "number" &&
      Number.isSafeInteger(rec["version"]) &&
      rec["version"] > 0
        ? rec["version"]
        : 0;
    if (
      !SAFE_ARTIFACT_KEY_RE.test(key) ||
      !VALID_ARTIFACT_KINDS.has(kind) ||
      !content ||
      !version
    ) {
      continue;
    }
    artifacts.set(key, {
      key,
      title:
        typeof rec["title"] === "string" && rec["title"].trim() ? rec["title"].slice(0, 120) : key,
      kind,
      version,
      author:
        typeof rec["author"] === "string" && rec["author"].trim()
          ? rec["author"].slice(0, 80)
          : "specialist",
      content: redactSecretsString(content).slice(0, MAX_ARTIFACT_CONTENT_CHARS),
      updatedAt:
        typeof rec["updatedAt"] === "number" && Number.isFinite(rec["updatedAt"])
          ? rec["updatedAt"]
          : Date.now(),
    });
  }

  for (const artifact of artifacts.values()) insertRevision(db, artifact);
}

function insertRevision(db: Database.Database, artifact: SharedArtifact) {
  db.prepare("INSERT INTO revisions (key, version, payload) VALUES (?, ?, ?)").run(
    artifact.key,
    artifact.version,
    JSON.stringify(artifact)
  );
}

export class SharedArtifactStore {
  private readonly history = new Map<string, SharedArtifact[]>();
  private readonly persistPath: string | undefined;

  constructor(options?: SharedArtifactStoreOptions) {
    this.persistPath = options?.persistPath?.trim() || undefined;
  }

  // Each operation uses a fresh connection. BEGIN IMMEDIATE serializes the
  // version check, key limit and insert across independent processes.
  private access<T>(operation: (db?: Database.Database) => T): T {
    const file = this.persistPath;
    if (!file) return operation();
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const db = new Database(file + ".sqlite", { timeout: 2000 });
      try {
        return db
          .transaction(() => {
            if (db.pragma("user_version", { simple: true }) === 0) {
              db.exec(
                "CREATE TABLE revisions (key TEXT NOT NULL, version INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(key, version))"
              );
              importLegacySnapshot(db, file);
              db.pragma("user_version = 1");
            }
            return operation(db);
          })
          .immediate();
      } finally {
        db.close();
      }
    } catch {
      throw new Error("Shared artifact storage is unavailable.");
    }
  }

  private lookup(
    db: Database.Database | undefined,
    key: string,
    version?: number
  ): SharedArtifact | null {
    if (!db) {
      const revisions = this.history.get(key);
      const artifact = version === undefined ? revisions?.at(-1) : revisions?.[version - 1];
      return artifact ? { ...artifact } : null;
    }
    const result =
      version === undefined
        ? db
            .prepare<[string], string>(
              "SELECT payload FROM revisions WHERE key = ? ORDER BY version DESC LIMIT 1"
            )
            .pluck()
            .get(key)
        : db
            .prepare<[string, number], string>(
              "SELECT payload FROM revisions WHERE key = ? AND version = ?"
            )
            .pluck()
            .get(key, version);
    return result ? (JSON.parse(result) as SharedArtifact) : null;
  }

  publish(params: {
    key: string;
    title: string;
    kind: SharedArtifactKind;
    content: string;
    author: string;
    expectedVersion?: number | undefined;
  }): PublishArtifactResult {
    const key = params.key.trim();
    if (!SAFE_ARTIFACT_KEY_RE.test(key)) {
      return { status: "rejected", reason: "invalid_key" };
    }
    const content = redactSecretsString(params.content).trim().slice(0, MAX_ARTIFACT_CONTENT_CHARS);
    if (!content) {
      return { status: "rejected", reason: "empty_content" };
    }
    try {
      return this.access<PublishArtifactResult>((db) => {
        const existing = this.lookup(db, key);
        if (!existing) {
          const count = db
            ? db.prepare<[], number>("SELECT COUNT(DISTINCT key) FROM revisions").pluck().get()!
            : this.history.size;
          if (count >= MAX_ARTIFACTS_PER_RUN) {
            return { status: "rejected", reason: "artifact_limit" };
          }
        }
        const currentVersion = existing?.version ?? 0;
        if (params.expectedVersion !== undefined && params.expectedVersion !== currentVersion) {
          return {
            status: "version_conflict",
            key,
            expectedVersion: params.expectedVersion,
            currentVersion,
            currentAuthor: existing?.author ?? "none",
          };
        }
        const nextVersion = currentVersion + 1;
        const artifact: SharedArtifact = {
          key,
          title: params.title.trim().slice(0, 120) || key,
          kind: params.kind,
          version: nextVersion,
          author: params.author.trim().slice(0, 80) || "specialist",
          content,
          updatedAt: Date.now(),
        };

        if (db) insertRevision(db, artifact);
        else {
          const revisions = this.history.get(key) ?? [];
          revisions.push(artifact);
          this.history.set(key, revisions);
        }
        return { status: "published", key, version: nextVersion, kind: artifact.kind };
      });
    } catch {
      return { status: "rejected", reason: "persistence_failed" };
    }
  }

  read(key: string, version?: number): SharedArtifact | null {
    return this.access((db) => this.lookup(db, key.trim(), version));
  }

  list(): Array<Omit<SharedArtifact, "content"> & { contentLength: number }> {
    return this.access((db) => {
      const latest = db
        ? db
            .prepare<[], string>(
              `SELECT payload FROM revisions
          JOIN (SELECT key, MAX(version) AS version, MIN(rowid) AS first_id FROM revisions GROUP BY key)
          USING (key, version) ORDER BY first_id`
            )
            .pluck()
            .all()
            .map((payload) => JSON.parse(payload) as SharedArtifact)
        : [...this.history.values()].map((revisions) => revisions.at(-1)!);
      return latest.map(({ content, ...meta }) => ({
        ...meta,
        contentLength: content.length,
      }));
    });
  }
}

export function createSharedArtifactTools(params: {
  store: SharedArtifactStore;
  author: string;
}): SwarmSessionExtraTool[] {
  const { store, author } = params;
  return [
    {
      name: "publish_artifact",
      description:
        "Publish or update a typed, versioned shared artifact (markdown, json, table, diff, or finding) for peer specialists and Sara. Pass expectedVersion for optimistic conflict detection.",
      inputSchema: {
        type: "object",
        properties: {
          key: {
            type: "string",
            description: "Stable artifact identifier, e.g. 'audit/api-streaming'.",
          },
          title: { type: "string", description: "Short human-readable title." },
          kind: { type: "string", enum: ["markdown", "json", "table", "diff", "finding"] },
          content: { type: "string", description: "Artifact body (up to 16,000 chars)." },
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "Optional version expected before updating (0 for new artifacts).",
          },
        },
        required: ["key", "kind", "content"],
      },
      execute: (input) => {
        const key = typeof input["key"] === "string" ? input["key"] : "";
        const title = typeof input["title"] === "string" ? input["title"] : key;
        const rawKind = input["kind"];
        const kind: SharedArtifactKind =
          rawKind === "json" || rawKind === "table" || rawKind === "diff" || rawKind === "finding"
            ? rawKind
            : "markdown";
        const content = typeof input["content"] === "string" ? input["content"] : "";
        const expectedVersion = input["expectedVersion"];
        if (
          expectedVersion !== undefined &&
          (typeof expectedVersion !== "number" ||
            !Number.isSafeInteger(expectedVersion) ||
            expectedVersion < 0)
        ) {
          return { status: "rejected", reason: "invalid_version" };
        }
        return store.publish({ key, title, kind, content, author, expectedVersion });
      },
    },
    {
      name: "read_artifact",
      description:
        "Read a shared artifact by key and optional revision number, or omit key to list the latest versions.",
      inputSchema: {
        type: "object",
        properties: {
          key: { type: "string" },
          version: { type: "integer", minimum: 1 },
        },
      },
      execute: (input) => {
        const key = typeof input["key"] === "string" ? input["key"].trim() : "";
        try {
          if (!key) return { artifacts: store.list() };
          const version = input["version"];
          if (
            version !== undefined &&
            (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1)
          ) {
            return { status: "rejected", reason: "invalid_version" };
          }
          const artifact = store.read(key, version);
          if (!artifact) return { status: "not_found", key };
          return { status: "ok", artifact };
        } catch {
          return { status: "rejected", reason: "persistence_failed" };
        }
      },
    },
  ];
}
