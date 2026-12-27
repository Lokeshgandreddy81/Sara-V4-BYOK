import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database, { type Database as BetterSqliteDatabase } from "better-sqlite3";
import { assertProductionConfig } from "../config/startupCheck.js";

export type ChatDatabase = BetterSqliteDatabase;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  model TEXT NOT NULL,
  project_id TEXT,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS conversations_user_updated
  ON conversations(user_id, is_archived, updated_at DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'complete' CHECK(status IN ('complete', 'interrupted')),
  metadata_json TEXT NOT NULL DEFAULT '{}',
  sequence INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(conversation_id, sequence),
  FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS messages_conversation_sequence
  ON chat_messages(conversation_id, sequence);
CREATE INDEX IF NOT EXISTS idx_chat_messages_user_conv_seq
  ON chat_messages(user_id, conversation_id, sequence ASC);

CREATE TABLE IF NOT EXISTS conversation_checkpoints (
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  covered_through_sequence INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, conversation_id),
  FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS conversation_notes (
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  content TEXT NOT NULL,
  revision TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, conversation_id)
);

CREATE TABLE IF NOT EXISTS teaching_practice_sessions (
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  state_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, conversation_id)
);

CREATE TABLE IF NOT EXISTS flashcards_sessions (
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  state_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, conversation_id)
);

CREATE TABLE IF NOT EXISTS coding_challenge_sessions (
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  state_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, conversation_id)
);

CREATE TABLE IF NOT EXISTS user_chat_preferences (
  user_id TEXT PRIMARY KEY,
  custom_instructions TEXT NOT NULL DEFAULT '',
  prompt_genie_json TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_profiles (
  user_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT '',
  profession TEXT NOT NULL DEFAULT '',
  answers TEXT NOT NULL DEFAULT '{}',
  onboarding_completed_at INTEGER,
  onboarding_skipped INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_memories (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general' CHECK(category IN ('preference', 'fact', 'project', 'workflow', 'general')),
  content TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  source_conversation_id TEXT,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_memories_user_updated
  ON user_memories(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS user_memory_settings (
  user_id TEXT PRIMARY KEY,
  auto_capture_enabled INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_memory_trash (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  category TEXT NOT NULL,
  content TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual',
  source_conversation_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_memory_trash_user_deleted
  ON user_memory_trash(user_id, deleted_at DESC);

CREATE TABLE IF NOT EXISTS usage_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'chat' CHECK(source IN ('chat', 'scheduled', 'plugin')),
  model_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd REAL NOT NULL DEFAULT 0,
  conversation_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_events_user_created
  ON usage_events(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_spend_budgets (
  user_id TEXT PRIMARY KEY,
  monthly_budget_usd REAL NOT NULL DEFAULT 25.0,
  alert_threshold_pct INTEGER NOT NULL DEFAULT 80,
  hard_cap_enabled INTEGER NOT NULL DEFAULT 0,
  auto_downgrade_enabled INTEGER NOT NULL DEFAULT 0,
  fallback_model_id TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_custom_workflows (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  steps_json TEXT NOT NULL,
  read_only INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_custom_workflows_user_updated
  ON user_custom_workflows(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS workflow_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('plugin', 'custom')),
  plugin_id TEXT,
  workflow_id TEXT NOT NULL,
  workflow_name TEXT NOT NULL,
  trigger TEXT NOT NULL DEFAULT 'manual' CHECK(trigger IN ('manual', 'chat', 'scheduled')),
  target TEXT NOT NULL,
  focus TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK(status IN ('completed', 'partial', 'error')),
  steps_completed INTEGER NOT NULL DEFAULT 0,
  steps_total INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  steps_json TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_workflow_runs_user_created
  ON workflow_runs(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS team_presets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  project_id TEXT,
  members_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_team_presets_user_updated
  ON team_presets(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_team_presets_user_project_updated
  ON team_presets(user_id, project_id, updated_at DESC)
  WHERE project_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS subagent_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  parent_run_id TEXT,
  parent_agent_id TEXT,
  role TEXT NOT NULL,
  type_name TEXT NOT NULL DEFAULT 'specialist',
  objective TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK(status IN ('queued', 'running', 'idle', 'completed', 'failed', 'cancelled', 'timed_out', 'aborted', 'closed', 'released')),
  cancel_requested INTEGER NOT NULL DEFAULT 0,
  tool_events_json TEXT NOT NULL DEFAULT '[]',
  messages_json TEXT NOT NULL DEFAULT '[]',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  summary TEXT,
  error TEXT,
  started_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  finished_at INTEGER,
  worker_id TEXT,
  heartbeat_at INTEGER,
  lease_expires_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_subagent_runs_user_conv_updated
  ON subagent_runs(user_id, conversation_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_subagent_runs_user_parent_updated
  ON subagent_runs(user_id, parent_run_id, updated_at DESC);

-- Triggers apply to existing SQLite databases without rebuilding the runs table
-- or removing historical rows whose parent is already missing.
CREATE TRIGGER IF NOT EXISTS subagent_runs_require_parent_insert
BEFORE INSERT ON subagent_runs
WHEN NOT EXISTS (
  SELECT 1 FROM conversations WHERE id = NEW.conversation_id AND user_id = NEW.user_id
)
BEGIN
  SELECT RAISE(ABORT, 'Subagent conversation not found for this user');
END;

CREATE TRIGGER IF NOT EXISTS subagent_runs_require_parent_update
BEFORE UPDATE OF conversation_id, user_id ON subagent_runs
WHEN NOT EXISTS (
  SELECT 1 FROM conversations WHERE id = NEW.conversation_id AND user_id = NEW.user_id
)
BEGIN
  SELECT RAISE(ABORT, 'Subagent conversation not found for this user');
END;

CREATE TRIGGER IF NOT EXISTS conversations_delete_subagent_runs
AFTER DELETE ON conversations
BEGIN
  DELETE FROM subagent_runs WHERE user_id = OLD.user_id AND conversation_id = OLD.id;
END;

-- What an agent read and wrote, so that a later answer can continue it. Apart from the runs,
-- because a run is listed often and this is large.
CREATE TABLE IF NOT EXISTS subagent_threads (
  run_id TEXT PRIMARY KEY REFERENCES subagent_runs(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  thread_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subagent_threads_user_conv_updated
  ON subagent_threads(user_id, conversation_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS chapter_corrections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  document_hash TEXT NOT NULL,
  pipeline_version TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
  idempotency_key TEXT NOT NULL,
  was_auto_accepted INTEGER NOT NULL DEFAULT 0,
  machine_output TEXT NOT NULL DEFAULT '{}',
  user_output TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, idempotency_key),
  UNIQUE(user_id, document_hash, pipeline_version, version)
);
CREATE INDEX IF NOT EXISTS idx_chapter_corrections_user_created
  ON chapter_corrections(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chapter_corrections_doc_version
  ON chapter_corrections(document_hash, version DESC);

CREATE TABLE IF NOT EXISTS chapter_extraction_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  document_hash TEXT NOT NULL,
  pipeline_version TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  status TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.0,
  uncertain_boundaries TEXT NOT NULL DEFAULT '[]',
  flags TEXT NOT NULL DEFAULT '[]',
  signals_used TEXT NOT NULL DEFAULT '[]',
  timings TEXT NOT NULL DEFAULT '{}',
  llm_usage TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chapter_extraction_runs_doc_created
  ON chapter_extraction_runs(document_hash, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_artifacts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  legacy_id TEXT,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('Code', 'Documents')),
  content TEXT NOT NULL,
  language TEXT,
  model_used TEXT,
  is_shared INTEGER NOT NULL DEFAULT 0,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  collection TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(user_id, legacy_id)
);
CREATE INDEX IF NOT EXISTS artifacts_shared_updated
  ON chat_artifacts(is_shared, updated_at DESC);
CREATE INDEX IF NOT EXISTS artifacts_user_updated
  ON chat_artifacts(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS chat_artifact_versions (
  id TEXT PRIMARY KEY,
  artifact_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('Code', 'Documents')),
  content TEXT NOT NULL,
  language TEXT,
  model_used TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(artifact_id) REFERENCES chat_artifacts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS artifact_versions_owner_created
  ON chat_artifact_versions(user_id, artifact_id, created_at DESC);

CREATE TABLE IF NOT EXISTS provider_credentials (
  user_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  nonce BLOB NOT NULL,
  auth_tag BLOB NOT NULL,
  ciphertext BLOB NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, provider_id)
);

CREATE TABLE IF NOT EXISTS project_snapshots (
  user_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, project_id)
);
CREATE INDEX IF NOT EXISTS project_snapshots_owner_updated
  ON project_snapshots(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS scheduled_tasks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  legacy_id TEXT,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  icon TEXT NOT NULL,
  frequency TEXT NOT NULL CHECK(frequency IN ('daily', 'weekdays', 'weekly', 'monthly')),
  time TEXT NOT NULL,
  timezone TEXT NOT NULL,
  day_of_week INTEGER,
  day_of_month INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1,
  model_id TEXT NOT NULL,
  custom_model TEXT,
  custom_provider TEXT,
  effort TEXT NOT NULL CHECK(effort IN ('Low', 'Medium', 'High')),
  notifications TEXT NOT NULL CHECK(notifications IN ('Important updates', 'Failed runs only')),
  start_in_new_chat INTEGER NOT NULL DEFAULT 0,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  custom_workflow_id TEXT,
  custom_workflow_target TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_run_at INTEGER,
  next_run_at INTEGER,
  UNIQUE(user_id, legacy_id)
);
CREATE INDEX IF NOT EXISTS scheduled_tasks_due
  ON scheduled_tasks(is_active, next_run_at);
CREATE TABLE IF NOT EXISTS daemon_schedule_links (
  user_id TEXT NOT NULL,
  schedule_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  prompt TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, schedule_id)
);
CREATE INDEX IF NOT EXISTS daemon_schedule_links_conversation
  ON daemon_schedule_links(user_id, conversation_id, created_at);
CREATE INDEX IF NOT EXISTS scheduled_tasks_owner_updated
  ON scheduled_tasks(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS scheduled_task_runs (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  trigger TEXT NOT NULL CHECK(trigger IN ('scheduled', 'manual')),
  status TEXT NOT NULL CHECK(status IN ('queued', 'running', 'succeeded', 'failed')),
  scheduled_for INTEGER,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER,
  lease_until INTEGER,
  output TEXT,
  error TEXT,
  model_used TEXT,
  provider_used TEXT,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  FOREIGN KEY(task_id) REFERENCES scheduled_tasks(id) ON DELETE CASCADE,
  UNIQUE(task_id, scheduled_for)
);
CREATE INDEX IF NOT EXISTS scheduled_task_runs_owner_task
  ON scheduled_task_runs(user_id, task_id, created_at DESC);
CREATE INDEX IF NOT EXISTS scheduled_task_runs_queue
  ON scheduled_task_runs(status, lease_until, created_at);
CREATE INDEX IF NOT EXISTS idx_scheduled_task_runs_task_id
  ON scheduled_task_runs(task_id);

CREATE TABLE IF NOT EXISTS skills (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  scope TEXT NOT NULL CHECK(scope IN ('builtin', 'org', 'user', 'directory')),
  owner_id TEXT,
  org_id TEXT,
  storage_path TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  icon TEXT,
  author TEXT,
  source_label TEXT,
  changelog TEXT,
  tools_required TEXT,
  approval_status TEXT NOT NULL DEFAULT 'approved' CHECK(approval_status IN ('draft', 'pending_review', 'approved', 'rejected')),
  rejection_reason TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_skills_unique_name
  ON skills(name, scope, ifnull(owner_id, ''), ifnull(org_id, ''));
CREATE INDEX IF NOT EXISTS idx_skills_scope_owner
  ON skills(scope, owner_id, org_id, is_active, approval_status);

CREATE TABLE IF NOT EXISTS skill_files (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(skill_id) REFERENCES skills(id) ON DELETE CASCADE,
  UNIQUE(skill_id, relative_path)
);
CREATE INDEX IF NOT EXISTS idx_skill_files_skill
  ON skill_files(skill_id);

CREATE TABLE IF NOT EXISTS conversation_skills (
  conversation_id TEXT NOT NULL,
  skill_id TEXT NOT NULL,
  enabled_at INTEGER NOT NULL,
  enabled_by TEXT NOT NULL,
  explicitly_selected INTEGER NOT NULL DEFAULT 0,
  preloaded_at INTEGER,
  source TEXT NOT NULL DEFAULT 'direct' CHECK(source IN ('direct', 'project')),
  PRIMARY KEY(conversation_id, skill_id),
  FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  FOREIGN KEY(skill_id) REFERENCES skills(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_conversation_skills_conv
  ON conversation_skills(conversation_id);

CREATE TABLE IF NOT EXISTS project_skills (
  user_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  skill_id TEXT NOT NULL,
  PRIMARY KEY(user_id, project_id, skill_id),
  FOREIGN KEY(skill_id) REFERENCES skills(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS skill_usage (
  id TEXT PRIMARY KEY,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  skill TEXT NOT NULL,
  user_id TEXT,
  timestamp INTEGER NOT NULL,
  tool_name TEXT DEFAULT 'Skill',
  duration_ms INTEGER,
  outcome TEXT DEFAULT 'success' CHECK(outcome IN ('success', 'error', 'timeout'))
);
CREATE INDEX IF NOT EXISTS idx_skill_usage_conv
  ON skill_usage(conversation_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_skill_usage_user_id
  ON skill_usage(user_id, timestamp DESC);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  description TEXT
);

CREATE TABLE IF NOT EXISTS skill_categories (
  skill_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  PRIMARY KEY(skill_id, category_id),
  FOREIGN KEY(skill_id) REFERENCES skills(id) ON DELETE CASCADE,
  FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS skill_versions (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  changelog TEXT,
  file_manifest TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(skill_id) REFERENCES skills(id) ON DELETE CASCADE,
  UNIQUE(skill_id, version)
);

CREATE TABLE IF NOT EXISTS skill_agents (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  tools TEXT,
  system_prompt TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(skill_id) REFERENCES skills(id) ON DELETE CASCADE,
  UNIQUE(skill_id, name)
);

CREATE TABLE IF NOT EXISTS user_feedbacks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_email TEXT,
  user_name TEXT,
  category TEXT NOT NULL CHECK(category IN ('idea', 'bug', 'speed', 'general')),
  visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('public', 'private')),
  sentiment TEXT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'received' CHECK(status IN ('received', 'under_discussion', 'in_review', 'planned', 'resolved')),
  likes_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS feedbacks_user_created ON user_feedbacks(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS feedback_comments (
  id TEXT PRIMARY KEY,
  feedback_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_email TEXT,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(feedback_id) REFERENCES user_feedbacks(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS comments_feedback_created ON feedback_comments(feedback_id, created_at ASC);
`;

function migrateChatDatabase(database: ChatDatabase): void {
  const feedbackColumns = database.pragma("table_info(user_feedbacks)") as Array<{ name: string }>;
  if (!feedbackColumns.some((column) => column.name === "visibility")) {
    database.exec(
      "ALTER TABLE user_feedbacks ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('public', 'private'))"
    );
  }
  const columns = database.pragma("table_info(chat_artifacts)") as Array<{ name: string }>;
  const names = new Set(columns.map((column) => column.name));
  if (!names.has("is_favorite")) {
    database.exec("ALTER TABLE chat_artifacts ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0");
  }
  if (!names.has("collection")) {
    database.exec("ALTER TABLE chat_artifacts ADD COLUMN collection TEXT");
  }
  if (!names.has("tags_json")) {
    database.exec("ALTER TABLE chat_artifacts ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'");
  }
  const taskColumns = new Set(
    (database.pragma("table_info(scheduled_tasks)") as Array<{ name: string }>).map(
      (column) => column.name
    )
  );
  if (taskColumns.size > 0 && !taskColumns.has("custom_model")) {
    database.exec("ALTER TABLE scheduled_tasks ADD COLUMN custom_model TEXT");
  }
  if (taskColumns.size > 0 && !taskColumns.has("custom_provider")) {
    database.exec("ALTER TABLE scheduled_tasks ADD COLUMN custom_provider TEXT");
  }
  if (taskColumns.size > 0 && !taskColumns.has("custom_workflow_id")) {
    database.exec("ALTER TABLE scheduled_tasks ADD COLUMN custom_workflow_id TEXT");
  }
  if (taskColumns.size > 0 && !taskColumns.has("custom_workflow_target")) {
    database.exec("ALTER TABLE scheduled_tasks ADD COLUMN custom_workflow_target TEXT");
  }
  const memoryColumns = new Set(
    (database.pragma("table_info(user_memories)") as Array<{ name: string }>).map(
      (column) => column.name
    )
  );
  if (memoryColumns.size > 0) {
    if (!memoryColumns.has("is_pinned")) {
      database.exec("ALTER TABLE user_memories ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0");
    }
    if (!memoryColumns.has("source")) {
      database.exec("ALTER TABLE user_memories ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'");
    }
  }
  const budgetColumns = new Set(
    (database.pragma("table_info(user_spend_budgets)") as Array<{ name: string }>).map(
      (column) => column.name
    )
  );
  if (budgetColumns.size > 0) {
    if (!budgetColumns.has("hard_cap_enabled")) {
      database.exec(
        "ALTER TABLE user_spend_budgets ADD COLUMN hard_cap_enabled INTEGER NOT NULL DEFAULT 0"
      );
    }
    if (!budgetColumns.has("auto_downgrade_enabled")) {
      database.exec(
        "ALTER TABLE user_spend_budgets ADD COLUMN auto_downgrade_enabled INTEGER NOT NULL DEFAULT 0"
      );
    }
    if (!budgetColumns.has("fallback_model_id")) {
      database.exec("ALTER TABLE user_spend_budgets ADD COLUMN fallback_model_id TEXT");
    }
  }
  const runColumns = database.pragma("table_info(scheduled_task_runs)") as Array<{ name: string }>;
  const runColumnNames = new Set(runColumns.map((column) => column.name));
  if (runColumns.length > 0 && !runColumnNames.has("conversation_id")) {
    database.exec(
      "ALTER TABLE scheduled_task_runs ADD COLUMN conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL"
    );
  }
  const subagentColumns = new Set(
    (database.pragma("table_info(subagent_runs)") as Array<{ name: string }>).map(
      (column) => column.name
    )
  );
  if (subagentColumns.size > 0) {
    if (!subagentColumns.has("worker_id")) {
      database.exec("ALTER TABLE subagent_runs ADD COLUMN worker_id TEXT");
    }
    if (!subagentColumns.has("heartbeat_at")) {
      database.exec("ALTER TABLE subagent_runs ADD COLUMN heartbeat_at INTEGER");
    }
    if (!subagentColumns.has("lease_expires_at")) {
      database.exec("ALTER TABLE subagent_runs ADD COLUMN lease_expires_at INTEGER");
    }
    if (!subagentColumns.has("metadata_json")) {
      database.exec(
        "ALTER TABLE subagent_runs ADD COLUMN metadata_json TEXT NOT NULL DEFAULT '{}'"
      );
    }
    database.exec(
      "CREATE INDEX IF NOT EXISTS idx_subagent_runs_active_lease ON subagent_runs(status, lease_expires_at)"
    );
  }
  const conversationColumns = new Set(
    (database.pragma("table_info(conversations)") as Array<{ name: string }>).map(
      (column) => column.name
    )
  );
  if (conversationColumns.size > 0) {
    if (!conversationColumns.has("project_id")) {
      database.exec("ALTER TABLE conversations ADD COLUMN project_id TEXT");
    }
    database.exec(
      "CREATE INDEX IF NOT EXISTS conversations_user_project_updated ON conversations(user_id, project_id, updated_at DESC) WHERE project_id IS NOT NULL"
    );
  }
  const preferenceColumns = new Set(
    (database.pragma("table_info(user_chat_preferences)") as Array<{ name: string }>).map(
      (column) => column.name
    )
  );
  if (preferenceColumns.size > 0 && !preferenceColumns.has("prompt_genie_json")) {
    database.exec("ALTER TABLE user_chat_preferences ADD COLUMN prompt_genie_json TEXT");
  }

  // Skills tables migration
  database.exec(`
    CREATE TABLE IF NOT EXISTS skills (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      scope TEXT NOT NULL CHECK(scope IN ('builtin', 'org', 'user', 'directory')),
      owner_id TEXT,
      org_id TEXT,
      storage_path TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_skills_unique_name
      ON skills(name, scope, ifnull(owner_id, ''), ifnull(org_id, ''));
    CREATE INDEX IF NOT EXISTS idx_skills_scope_owner
      ON skills(scope, owner_id, org_id, is_active);

    CREATE TABLE IF NOT EXISTS skill_files (
      id TEXT PRIMARY KEY,
      skill_id TEXT NOT NULL,
      relative_path TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY(skill_id) REFERENCES skills(id) ON DELETE CASCADE,
      UNIQUE(skill_id, relative_path)
    );
    CREATE INDEX IF NOT EXISTS idx_skill_files_skill
      ON skill_files(skill_id);

    CREATE TABLE IF NOT EXISTS conversation_skills (
      conversation_id TEXT NOT NULL,
      skill_id TEXT NOT NULL,
      enabled_at INTEGER NOT NULL,
      enabled_by TEXT NOT NULL,
      PRIMARY KEY(conversation_id, skill_id),
      FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY(skill_id) REFERENCES skills(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_conversation_skills_conv
      ON conversation_skills(conversation_id);

    CREATE TABLE IF NOT EXISTS project_skills (
      user_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      skill_id TEXT NOT NULL,
      PRIMARY KEY(user_id, project_id, skill_id),
      FOREIGN KEY(skill_id) REFERENCES skills(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS skill_usage (
      id TEXT PRIMARY KEY,
      conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
      skill TEXT NOT NULL,
      user_id TEXT,
      timestamp INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_skill_usage_conv
      ON skill_usage(conversation_id, timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_skill_usage_user_id
      ON skill_usage(user_id, timestamp DESC);
  `);

  const skillsTableDef = database
    .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='skills'")
    .get() as { sql?: string } | undefined;
  if (skillsTableDef?.sql && !skillsTableDef.sql.includes("'directory'")) {
    database.exec(`
      PRAGMA foreign_keys = OFF;
      CREATE TABLE skills_migrated (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        scope TEXT NOT NULL CHECK(scope IN ('builtin', 'org', 'user', 'directory')),
        owner_id TEXT,
        org_id TEXT,
        storage_path TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        is_active INTEGER NOT NULL DEFAULT 1,
        icon TEXT,
        author TEXT,
        source_label TEXT,
        changelog TEXT,
        tools_required TEXT,
        approval_status TEXT NOT NULL DEFAULT 'approved' CHECK(approval_status IN ('draft', 'pending_review', 'approved', 'rejected')),
        rejection_reason TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO skills_migrated (
        id, name, description, scope, owner_id, org_id, storage_path, version, is_active,
        icon, author, source_label, changelog, tools_required, approval_status, rejection_reason,
        created_at, updated_at
      )
      SELECT
        id, name, description, scope, owner_id, org_id, storage_path, version, is_active,
        icon, author, source_label, changelog, tools_required, approval_status, rejection_reason,
        created_at, updated_at
      FROM skills;
      DROP TABLE skills;
      ALTER TABLE skills_migrated RENAME TO skills;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_skills_unique_name
        ON skills(name, scope, ifnull(owner_id, ''), ifnull(org_id, ''));
      CREATE INDEX IF NOT EXISTS idx_skills_scope_owner
        ON skills(scope, owner_id, org_id, is_active, approval_status);
      PRAGMA foreign_keys = ON;
    `);
  }

  const userVersion = (database.pragma("user_version", { simple: true }) as number) ?? 0;
  if (userVersion < 6) {
    const convSkillCols = (
      database.pragma("table_info(conversation_skills)") as Array<{ name: string }>
    ).map((c) => c.name);
    if (!convSkillCols.includes("explicitly_selected")) {
      database.exec(
        "ALTER TABLE conversation_skills ADD COLUMN explicitly_selected INTEGER NOT NULL DEFAULT 0;"
      );
    }
    if (!convSkillCols.includes("preloaded_at")) {
      database.exec("ALTER TABLE conversation_skills ADD COLUMN preloaded_at INTEGER;");
    }
    if (!convSkillCols.includes("source")) {
      database.exec(
        "ALTER TABLE conversation_skills ADD COLUMN source TEXT NOT NULL DEFAULT 'direct';"
      );
    }

    const skillCols = (database.pragma("table_info(skills)") as Array<{ name: string }>).map(
      (c) => c.name
    );
    if (!skillCols.includes("icon")) {
      database.exec("ALTER TABLE skills ADD COLUMN icon TEXT;");
    }
    if (!skillCols.includes("author")) {
      database.exec("ALTER TABLE skills ADD COLUMN author TEXT;");
    }
    if (!skillCols.includes("source_label")) {
      database.exec("ALTER TABLE skills ADD COLUMN source_label TEXT;");
    }
    if (!skillCols.includes("changelog")) {
      database.exec("ALTER TABLE skills ADD COLUMN changelog TEXT;");
    }
    if (!skillCols.includes("tools_required")) {
      database.exec("ALTER TABLE skills ADD COLUMN tools_required TEXT;");
    }
    if (!skillCols.includes("approval_status")) {
      database.exec(
        "ALTER TABLE skills ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved';"
      );
    }
    if (!skillCols.includes("rejection_reason")) {
      database.exec("ALTER TABLE skills ADD COLUMN rejection_reason TEXT;");
    }

    const skillUsageCols = (
      database.pragma("table_info(skill_usage)") as Array<{ name: string }>
    ).map((c) => c.name);
    if (!skillUsageCols.includes("tool_name")) {
      database.exec("ALTER TABLE skill_usage ADD COLUMN tool_name TEXT DEFAULT 'Skill';");
    }
    if (!skillUsageCols.includes("duration_ms")) {
      database.exec("ALTER TABLE skill_usage ADD COLUMN duration_ms INTEGER;");
    }
    if (!skillUsageCols.includes("outcome")) {
      database.exec("ALTER TABLE skill_usage ADD COLUMN outcome TEXT DEFAULT 'success';");
    }

    database.exec(`
      CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        name TEXT UNIQUE NOT NULL,
        description TEXT
      );

      CREATE TABLE IF NOT EXISTS skill_categories (
        skill_id TEXT NOT NULL,
        category_id TEXT NOT NULL,
        PRIMARY KEY(skill_id, category_id),
        FOREIGN KEY(skill_id) REFERENCES skills(id) ON DELETE CASCADE,
        FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS skill_versions (
        id TEXT PRIMARY KEY,
        skill_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        changelog TEXT,
        file_manifest TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY(skill_id) REFERENCES skills(id) ON DELETE CASCADE,
        UNIQUE(skill_id, version)
      );

      CREATE TABLE IF NOT EXISTS skill_agents (
        id TEXT PRIMARY KEY,
        skill_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        tools TEXT,
        system_prompt TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY(skill_id) REFERENCES skills(id) ON DELETE CASCADE,
        UNIQUE(skill_id, name)
      );
    `);

    database.exec("PRAGMA user_version = 6;");
  }

  if (userVersion < 7) {
    const projectSkillCols = (
      database.pragma("table_info(project_skills)") as Array<{ name: string }>
    ).map((column) => column.name);
    if (!projectSkillCols.includes("user_id")) {
      // Legacy project-skill rows have no owner. Quarantine them rather than guess
      // which account's project should inherit potentially private skill associations.
      database.exec(`
        PRAGMA foreign_keys = OFF;
        ALTER TABLE project_skills RENAME TO project_skills_legacy;
        CREATE TABLE project_skills (
          user_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          skill_id TEXT NOT NULL,
          PRIMARY KEY(user_id, project_id, skill_id),
          FOREIGN KEY(skill_id) REFERENCES skills(id) ON DELETE CASCADE
        );
        INSERT INTO project_skills (user_id, project_id, skill_id)
          SELECT '__legacy_unowned__', project_id, skill_id FROM project_skills_legacy;
        DROP TABLE project_skills_legacy;
        PRAGMA foreign_keys = ON;
      `);
    }
    database.exec("PRAGMA user_version = 7;");
  }
}

function defaultDatabasePath(): string {
  const configuredPath = process.env["CHAT_DB_PATH"]?.trim();
  if (configuredPath) return configuredPath;

  // Vercel only provides writable temporary storage; durable data needs a database service.
  if (process.env["VERCEL"] === "1") {
    return path.join(os.tmpdir(), "openedup", "chat.sqlite");
  }

  return path.join(os.homedir(), ".local", "share", "openedup", "chat.sqlite");
}

export function openChatDatabase(databasePath = defaultDatabasePath()): ChatDatabase {
  assertProductionConfig();
  if (databasePath !== ":memory:") fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const database = new Database(databasePath);
  database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;");
  if (databasePath !== ":memory:") database.exec("PRAGMA journal_mode = WAL;");
  const hadUserProfiles = tableExists(database, "user_profiles");
  database.exec(SCHEMA);
  migrateChatDatabase(database);
  if (!hadUserProfiles) backfillExistingUserProfiles(database);
  return database;
}

function tableExists(database: ChatDatabase, name: string): boolean {
  return Boolean(
    database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)
  );
}

/**
 * When `user_profiles` is first created on an existing database, mark every
 * account already known to any table as onboarded, so only accounts created
 * afterwards see new-user onboarding (mirrors the Postgres migration backfill).
 */
function backfillExistingUserProfiles(database: ChatDatabase): void {
  const tables = (
    database
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'user_profiles'"
      )
      .all() as Array<{ name: string }>
  ).filter((table) =>
    (database.pragma(`table_info("${table.name}")`) as Array<{ name: string }>).some(
      (column) => column.name === "user_id"
    )
  );
  if (tables.length === 0) return;
  const now = Date.now();
  const knownUsers = tables.map((table) => `SELECT user_id FROM "${table.name}"`).join(" UNION ");
  database
    .prepare(
      `INSERT OR IGNORE INTO user_profiles (user_id, onboarding_completed_at, onboarding_skipped, updated_at)
       SELECT user_id, ?, 1, ? FROM (${knownUsers}) WHERE user_id IS NOT NULL AND user_id <> ''`
    )
    .run(now, now);
}

let sharedDatabase: ChatDatabase | null = null;

export function getChatDatabase(): ChatDatabase {
  sharedDatabase ??= openChatDatabase();
  return sharedDatabase;
}

export function closeChatDatabase(): void {
  sharedDatabase?.close();
  sharedDatabase = null;
}
