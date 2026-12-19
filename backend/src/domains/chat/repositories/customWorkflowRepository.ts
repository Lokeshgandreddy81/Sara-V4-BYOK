import { randomUUID } from "node:crypto";
import type { PluginWorkflowStep } from "@charan-interiors/contracts";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";

export interface CustomWorkflowRecord {
  id: string;
  userId: string;
  name: string;
  description: string;
  steps: PluginWorkflowStep[];
  readOnly: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface CreateCustomWorkflowInput {
  id?: string;
  name: string;
  description?: string;
  steps: Array<{
    id?: string;
    title: string;
    kind: PluginWorkflowStep["kind"];
    queryTemplate: string;
    connectorIds?: string[];
    readOnly?: boolean;
  }>;
  readOnly?: boolean;
}

interface RawCustomWorkflowRow {
  id: string;
  user_id: string;
  name: string;
  description: string;
  steps_json: string;
  read_only: number | string;
  created_at: number | string;
  updated_at: number | string;
}

const VALID_KINDS = new Set<PluginWorkflowStep["kind"]>([
  "knowledge_search",
  "web_search",
  "connector_tool",
  "synthesize",
]);

const MAX_WORKFLOWS_PER_USER = 50;
const MAX_STEPS_PER_WORKFLOW = 10;

function normalizeSteps(rawSteps: CreateCustomWorkflowInput["steps"]): PluginWorkflowStep[] {
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
    throw new Error("A custom workflow must contain at least one step.");
  }
  return rawSteps.slice(0, MAX_STEPS_PER_WORKFLOW).map((step, index) => {
    const title = typeof step.title === "string" ? step.title.trim().slice(0, 120) : "";
    if (!title) throw new Error(`Step ${index + 1} requires a title.`);
    if (!VALID_KINDS.has(step.kind)) {
      throw new Error(`Step ${index + 1} has unsupported kind '${String(step.kind)}'.`);
    }
    const queryTemplate =
      typeof step.queryTemplate === "string" && step.queryTemplate.trim()
        ? step.queryTemplate.trim().slice(0, 300)
        : "{{target}} {{focus}}";
    const connectorIds = Array.isArray(step.connectorIds)
      ? step.connectorIds
          .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
          .map((id) => id.trim().toLowerCase())
      : undefined;
    return {
      id:
        typeof step.id === "string" && step.id.trim()
          ? step.id.trim().slice(0, 60)
          : `step_${index + 1}`,
      title,
      kind: step.kind,
      queryTemplate,
      ...(connectorIds && connectorIds.length > 0 ? { connectorIds } : {}),
      readOnly: step.readOnly !== false,
    };
  });
}

function toRecord(row: RawCustomWorkflowRow): CustomWorkflowRecord {
  let steps: PluginWorkflowStep[] = [];
  try {
    const parsed = JSON.parse(row.steps_json);
    if (Array.isArray(parsed)) steps = parsed as PluginWorkflowStep[];
  } catch {
    steps = [];
  }
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    description: row.description,
    steps,
    readOnly: Boolean(Number(row.read_only)),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export class CustomWorkflowRepository {
  private readonly db: DatabaseClient;
  private tableReady: Promise<void> | null = null;

  constructor(db?: DatabaseClient | BetterSqliteDatabase) {
    this.db = asDatabaseClient(db);
  }

  private ensureTables(): Promise<void> {
    if (!this.tableReady) {
      this.tableReady = (async () => {
        await this.db.run(
          `CREATE TABLE IF NOT EXISTS user_custom_workflows (
             id TEXT PRIMARY KEY,
             user_id TEXT NOT NULL,
             name TEXT NOT NULL,
             description TEXT NOT NULL DEFAULT '',
             steps_json TEXT NOT NULL,
             read_only INTEGER NOT NULL DEFAULT 1,
             created_at BIGINT NOT NULL,
             updated_at BIGINT NOT NULL
           )`
        );
        await this.db.run(
          `CREATE INDEX IF NOT EXISTS idx_user_custom_workflows_user_updated
             ON user_custom_workflows (user_id, updated_at DESC)`
        );
      })().catch((err) => {
        this.tableReady = null;
        throw err;
      });
    }
    return this.tableReady;
  }

  async create(userId: string, input: CreateCustomWorkflowInput): Promise<CustomWorkflowRecord> {
    await this.ensureTables();
    const name = input.name.trim().slice(0, 100);
    if (!name) throw new Error("Workflow name is required.");
    const description = (input.description ?? "").trim().slice(0, 300);
    const steps = normalizeSteps(input.steps);
    const readOnly = input.readOnly !== false && steps.every((s) => s.readOnly);
    const now = Date.now();

    const duplicate = await this.db.get<RawCustomWorkflowRow>(
      "SELECT * FROM user_custom_workflows WHERE user_id = ? AND lower(name) = lower(?)",
      [userId, name]
    );

    if (duplicate) {
      await this.db.run(
        `UPDATE user_custom_workflows
         SET description = ?, steps_json = ?, read_only = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [description, JSON.stringify(steps), readOnly ? 1 : 0, now, duplicate.id, userId]
      );
      return {
        id: duplicate.id,
        userId,
        name: duplicate.name,
        description,
        steps,
        readOnly,
        createdAt: Number(duplicate.created_at),
        updatedAt: now,
      };
    }

    const id = `cwf_${randomUUID().slice(0, 12)}`;
    await this.db.run(
      `INSERT INTO user_custom_workflows (id, user_id, name, description, steps_json, read_only, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, userId, name, description, JSON.stringify(steps), readOnly ? 1 : 0, now, now]
    );

    await this.db.run(
      `DELETE FROM user_custom_workflows
       WHERE user_id = ? AND id NOT IN (
         SELECT id FROM user_custom_workflows WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?
       )`,
      [userId, userId, MAX_WORKFLOWS_PER_USER]
    );

    return {
      id,
      userId,
      name,
      description,
      steps,
      readOnly,
      createdAt: now,
      updatedAt: now,
    };
  }

  async list(userId: string): Promise<CustomWorkflowRecord[]> {
    await this.ensureTables();
    const rows = await this.db.all<RawCustomWorkflowRow>(
      `SELECT * FROM user_custom_workflows
       WHERE user_id = ?
       ORDER BY updated_at DESC
       LIMIT ?`,
      [userId, MAX_WORKFLOWS_PER_USER]
    );
    return rows.map(toRecord);
  }

  async get(userId: string, workflowId: string): Promise<CustomWorkflowRecord | null> {
    await this.ensureTables();
    const row = await this.db.get<RawCustomWorkflowRow>(
      "SELECT * FROM user_custom_workflows WHERE id = ? AND user_id = ?",
      [workflowId, userId]
    );
    return row ? toRecord(row) : null;
  }

  async update(
    userId: string,
    workflowId: string,
    input: Partial<CreateCustomWorkflowInput>
  ): Promise<CustomWorkflowRecord | null> {
    const existing = await this.get(userId, workflowId);
    if (!existing) return null;

    const name = typeof input.name === "string" ? input.name.trim().slice(0, 100) : existing.name;
    if (!name) throw new Error("Workflow name is required.");
    const description =
      typeof input.description === "string"
        ? input.description.trim().slice(0, 300)
        : existing.description;
    const steps = input.steps !== undefined ? normalizeSteps(input.steps) : existing.steps;
    const readOnly =
      (input.readOnly !== undefined ? input.readOnly : existing.readOnly) &&
      steps.every((s) => s.readOnly);
    const now = Date.now();

    await this.db.run(
      `UPDATE user_custom_workflows
       SET name = ?, description = ?, steps_json = ?, read_only = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [name, description, JSON.stringify(steps), readOnly ? 1 : 0, now, workflowId, userId]
    );

    return {
      ...existing,
      name,
      description,
      steps,
      readOnly,
      updatedAt: now,
    };
  }

  async clone(
    userId: string,
    workflowId: string,
    customName?: string
  ): Promise<CustomWorkflowRecord | null> {
    const existing = await this.get(userId, workflowId);
    if (!existing) return null;

    const existingNames = new Set((await this.list(userId)).map((w) => w.name.toLowerCase()));
    let nextName = customName?.trim().slice(0, 100) || `${existing.name} (Copy)`.slice(0, 100);
    if (existingNames.has(nextName.toLowerCase())) {
      for (let i = 2; i <= 50; i += 1) {
        const candidate = `${existing.name} (Copy ${i})`.slice(0, 100);
        if (!existingNames.has(candidate.toLowerCase())) {
          nextName = candidate;
          break;
        }
      }
    }

    const now = Date.now();
    const id = `cwf_${randomUUID().slice(0, 12)}`;
    const stepsCopy = existing.steps.map((s) => ({
      ...s,
      ...(s.connectorIds ? { connectorIds: [...s.connectorIds] } : {}),
    }));

    await this.db.run(
      `INSERT INTO user_custom_workflows (id, user_id, name, description, steps_json, read_only, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        userId,
        nextName,
        existing.description,
        JSON.stringify(stepsCopy),
        existing.readOnly ? 1 : 0,
        now,
        now,
      ]
    );

    return {
      id,
      userId,
      name: nextName,
      description: existing.description,
      steps: stepsCopy,
      readOnly: existing.readOnly,
      createdAt: now,
      updatedAt: now,
    };
  }

  async delete(userId: string, workflowId: string): Promise<boolean> {
    await this.ensureTables();
    const res = await this.db.run(
      "DELETE FROM user_custom_workflows WHERE id = ? AND user_id = ?",
      [workflowId, userId]
    );
    return res.changes > 0;
  }
}

export interface CustomWorkflowValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  stepCount: number;
  resolvedOrder: Array<{
    id: string;
    title: string;
    kind: PluginWorkflowStep["kind"];
    dependsOn: string[];
  }>;
}

const STEP_REF_RE = /\{\{\s*step\.([a-zA-Z0-9_-]+)\s*\}\}/g;
const PREV_OUTPUT_RE = /\{\{\s*prev_output\s*\}\}/i;

/**
 * Zero-cost pre-flight validator for custom multi-step workflow template graphs.
 * Catches duplicate step IDs, {{prev_output}} on step 1, unknown {{step.<id>}}
 * references, and forward/self step references before spending BYOK tokens.
 */
export function validateCustomWorkflowTemplateGraph(
  steps: PluginWorkflowStep[]
): CustomWorkflowValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!Array.isArray(steps) || steps.length === 0) {
    return {
      valid: false,
      errors: ["Workflow must contain at least one step."],
      warnings,
      stepCount: 0,
      resolvedOrder: [],
    };
  }

  const indexById = new Map<string, number>();
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i]!;
    if (indexById.has(step.id)) {
      errors.push(`Duplicate step ID '${step.id}' at step ${i + 1}.`);
    } else {
      indexById.set(step.id, i);
    }
  }

  const resolvedOrder: CustomWorkflowValidationResult["resolvedOrder"] = [];
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i]!;
    const template = step.queryTemplate ?? "";
    const dependsOn: string[] = [];

    if (!template.trim()) {
      warnings.push(`Step ${i + 1} ('${step.title}') has an empty query template.`);
    }

    if (PREV_OUTPUT_RE.test(template)) {
      if (i === 0) {
        errors.push(
          `Step 1 ('${step.title}') references {{prev_output}}, but no previous step exists.`
        );
      } else {
        const prevId = steps[i - 1]!.id;
        if (!dependsOn.includes(prevId)) dependsOn.push(prevId);
      }
    }

    STEP_REF_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = STEP_REF_RE.exec(template)) !== null) {
      const refId = match[1]!;
      const refIndex = indexById.get(refId);
      if (refIndex === undefined) {
        errors.push(`Step ${i + 1} ('${step.title}') references unknown step '{{step.${refId}}}'.`);
      } else if (refIndex >= i) {
        errors.push(
          `Step ${i + 1} ('${step.title}') references '{{step.${refId}}}' (step ${refIndex + 1}) before it has executed.`
        );
      } else if (!dependsOn.includes(refId)) {
        dependsOn.push(refId);
      }
    }

    resolvedOrder.push({
      id: step.id,
      title: step.title,
      kind: step.kind,
      dependsOn,
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    stepCount: steps.length,
    resolvedOrder,
  };
}
