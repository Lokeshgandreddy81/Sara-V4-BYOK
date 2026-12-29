import { isMemoryStorageWithdrawn } from "../../../platform/privacy/consentEnforcement.js";
import {
  MEMORY_CATEGORIES,
  UserMemoryRepository,
  type MemoryCategory,
} from "../repositories/userMemoryRepository.js";
import { validateSafeMemoryContent } from "./autoMemoryExtractor.js";

export const MEMORY_SAVE_TOOL_NAME = "memory_save";
export const MEMORY_SEARCH_TOOL_NAME = "memory_search";
export const MEMORY_DELETE_TOOL_NAME = "memory_delete";
export const SEARCH_PROJECT_KNOWLEDGE_TOOL_NAME = "search_project_knowledge";

export const MEMORY_SAVE_TOOL_DEFINITION = {
  name: MEMORY_SAVE_TOOL_NAME,
  description:
    "Save a durable fact, user preference, project detail, or workflow rule to persistent cross-conversation memory for the signed-in user.",
  input_schema: {
    type: "object",
    properties: {
      content: {
        type: "string",
        description: "Concise, self-contained fact or preference to remember across future chats.",
      },
      category: {
        type: "string",
        enum: [...MEMORY_CATEGORIES],
        description: "Category of memory: preference, fact, project, workflow, or general.",
      },
      tags: {
        type: "array",
        items: { type: "string" },
        description: "Optional short keyword tags for retrieval.",
      },
      id: {
        type: "string",
        description: "Optional existing memory ID to update in place.",
      },
    },
    required: ["content"],
  },
} as const;

export const MEMORY_SEARCH_TOOL_DEFINITION = {
  name: MEMORY_SEARCH_TOOL_NAME,
  description:
    "Search the signed-in user's persistent cross-conversation memories using BM25 relevance ranking.",
  input_schema: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "Search keywords or topic to retrieve relevant saved memories.",
      },
      limit: {
        type: "number",
        description: "Maximum number of memories to return (1-15, default 6).",
      },
    },
    required: ["query"],
  },
} as const;

export const MEMORY_DELETE_TOOL_DEFINITION = {
  name: MEMORY_DELETE_TOOL_NAME,
  description: "Delete an outdated or incorrect persistent memory by its ID.",
  input_schema: {
    type: "object",
    properties: {
      id: {
        type: "string",
        description: "The memory ID to delete (e.g. mem_abc123).",
      },
    },
    required: ["id"],
  },
} as const;

export const SEARCH_PROJECT_KNOWLEDGE_TOOL_DEFINITION = {
  name: SEARCH_PROJECT_KNOWLEDGE_TOOL_NAME,
  description:
    "Search across the signed-in user's Projects (instructions and uploaded files), persistent memories, and past conversations using BM25 ranked retrieval.",
  input_schema: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "Natural-language or keyword query to search across Projects and past chats.",
      },
      projectId: {
        type: "string",
        description: "Optional project ID to restrict project file search to one project.",
      },
      limit: {
        type: "number",
        description: "Maximum number of ranked hits to return (1-15, default 8).",
      },
    },
    required: ["query"],
  },
} as const;

export interface MemoryToolContext {
  userId?: string | null | undefined;
  conversationId?: string | undefined;
  repository?: UserMemoryRepository | undefined;
  /**
   * Optional BYOK query embedder returning a 1536-dim vector for dense pgvector Hybrid RAG.
   */
  embedQuery?: ((userId: string, query: string) => Promise<number[] | null>) | undefined;
  /**
   * True when the current turn has ingested untrusted external content (e.g., MCP connector
   * responses or uploaded documents). Blocks automatic LLM memory writes to prevent
   * persistent indirect prompt injection (OWASP MCP10:2025).
   */
  untrustedToolOutputInTurn?: boolean | undefined;
}

export async function executeMemorySave(
  input: Record<string, unknown>,
  ctx: MemoryToolContext
): Promise<{ content: string; isError?: boolean }> {
  if (!ctx.userId) {
    return {
      content: "Persistent memory requires a signed-in user account.",
      isError: true,
    };
  }
  if (await isMemoryStorageWithdrawn(ctx.userId)) {
    return {
      content:
        "Blocked: workspace memory consent is withdrawn in Privacy settings. Re-grant it to save memories.",
      isError: true,
    };
  }
  if (ctx.untrustedToolOutputInTurn) {
    return {
      content:
        "Blocked: cannot automatically save persistent memory during a turn that ingested untrusted external/connector content. Ask the user to save it explicitly.",
      isError: true,
    };
  }
  const rawContent = typeof input["content"] === "string" ? input["content"].trim() : "";
  if (!rawContent) {
    return { content: "Error: 'content' must be a non-empty string.", isError: true };
  }
  const safety = validateSafeMemoryContent(rawContent);
  if (!safety.safe) {
    return {
      content:
        safety.reason === "secret"
          ? "Blocked: memory content appears to contain a secret, token, or credential and cannot be stored in persistent memory."
          : "Blocked: memory content contains prompt-injection directives and cannot be stored in persistent memory.",
      isError: true,
    };
  }
  const category =
    typeof input["category"] === "string" ? (input["category"] as MemoryCategory) : "general";
  const tags = Array.isArray(input["tags"])
    ? input["tags"].filter((t): t is string => typeof t === "string")
    : undefined;
  const id = typeof input["id"] === "string" && input["id"].trim() ? input["id"].trim() : undefined;

  const repo = ctx.repository ?? new UserMemoryRepository();
  const saved = await repo.save(ctx.userId, {
    ...(id ? { id } : {}),
    category,
    content: rawContent,
    source: "tool",
    ...(tags ? { tags } : {}),
    ...(ctx.conversationId ? { sourceConversationId: ctx.conversationId } : {}),
  });
  return {
    content: JSON.stringify({
      saved: true,
      id: saved.id,
      category: saved.category,
      content: saved.content,
      tags: saved.tags,
      source: saved.source,
    }),
  };
}

export async function executeMemorySearch(
  input: Record<string, unknown>,
  ctx: MemoryToolContext
): Promise<{ content: string; isError?: boolean }> {
  if (!ctx.userId) {
    return {
      content: JSON.stringify({ matches: [], note: "No signed-in user for memory lookup." }),
    };
  }
  if (await isMemoryStorageWithdrawn(ctx.userId)) {
    return {
      content: JSON.stringify({
        matches: [],
        note: "Workspace memory consent is withdrawn in Privacy settings.",
      }),
    };
  }
  const query = typeof input["query"] === "string" ? input["query"].trim() : "";
  if (!query) {
    return { content: "Error: 'query' must be a non-empty string.", isError: true };
  }
  const limit =
    typeof input["limit"] === "number" && Number.isFinite(input["limit"])
      ? Math.max(1, Math.min(15, Math.floor(input["limit"])))
      : 6;

  const repo = ctx.repository ?? new UserMemoryRepository();
  const matches = await repo.search(ctx.userId, query, limit);
  return {
    content: JSON.stringify({
      query,
      count: matches.length,
      matches: matches.map((m) => ({
        id: m.id,
        category: m.category,
        content: m.content,
        tags: m.tags,
        score: m.score,
      })),
    }),
  };
}

export async function executeMemoryDelete(
  input: Record<string, unknown>,
  ctx: MemoryToolContext
): Promise<{ content: string; isError?: boolean }> {
  if (!ctx.userId) {
    return {
      content: "Persistent memory requires a signed-in user account.",
      isError: true,
    };
  }
  const id = typeof input["id"] === "string" ? input["id"].trim() : "";
  if (!id) {
    return { content: "Error: 'id' must be a non-empty memory ID.", isError: true };
  }
  const repo = ctx.repository ?? new UserMemoryRepository();
  const deleted = await repo.delete(ctx.userId, id);
  return {
    content: JSON.stringify({ deleted, id }),
  };
}

export async function executeSearchProjectKnowledge(
  input: Record<string, unknown>,
  ctx: MemoryToolContext
): Promise<{ content: string; isError?: boolean }> {
  if (!ctx.userId) {
    return {
      content: JSON.stringify({ hits: [], note: "No signed-in user for knowledge search." }),
    };
  }
  if (await isMemoryStorageWithdrawn(ctx.userId)) {
    return {
      content: JSON.stringify({
        hits: [],
        note: "Workspace memory and file search consent is withdrawn in Privacy settings.",
      }),
    };
  }
  const query = typeof input["query"] === "string" ? input["query"].trim() : "";
  if (!query) {
    return { content: "Error: 'query' must be a non-empty string.", isError: true };
  }
  const projectId =
    typeof input["projectId"] === "string" && input["projectId"].trim()
      ? input["projectId"].trim()
      : undefined;
  const limit =
    typeof input["limit"] === "number" && Number.isFinite(input["limit"])
      ? Math.max(1, Math.min(15, Math.floor(input["limit"])))
      : 8;

  const repo = ctx.repository ?? new UserMemoryRepository();
  let queryEmbedding: number[] | null = null;
  if (ctx.embedQuery) {
    try {
      queryEmbedding = await ctx.embedQuery(ctx.userId, query);
    } catch {
      queryEmbedding = null;
    }
  }
  const hits = await repo.searchProjectAndChatKnowledge(ctx.userId, query, {
    ...(projectId ? { projectId } : {}),
    ...(ctx.conversationId ? { excludeConversationId: ctx.conversationId } : {}),
    ...(queryEmbedding ? { queryEmbedding } : {}),
    limit,
  });
  return {
    content: JSON.stringify({
      query,
      count: hits.length,
      hits: hits.map((hit) => ({
        sourceType: hit.sourceType,
        sourceId: hit.sourceId,
        title: hit.title,
        snippet: hit.snippet,
        score: hit.score,
        ...(hit.projectId ? { projectId: hit.projectId } : {}),
        ...(hit.conversationId ? { conversationId: hit.conversationId } : {}),
      })),
    }),
  };
}
