import { Router } from "express";
import {
  ApplySubagentPatchRequestSchema,
  BranchSubagentRequestSchema,
  ChapterChatRequestSchema,
  ChatRequestSchema,
  CommentSubagentPatchRequestSchema,
  RejectSubagentPatchRequestSchema,
  RequestSubagentPatchRevisionRequestSchema,
  RollbackSubagentPatchRequestSchema,
  UpdateChatPreferencesRequestSchema,
  VerifySubagentPatchRequestSchema,
  WorkspaceRulesRequestSchema,
} from "@charan-interiors/contracts";
import {
  handleChat,
  handleChatStream,
  handleBuildInterruptedRunResume,
  handleGetRunStatus,
  handleResumeChatStream,
  handleCancelActiveRun,
  handleSteerActiveRun,
  handleResolvePermission,
  handleCancelSwarmAgent,
  handleListSubagentRuns,
  handleMessageSubagentRun,
  handleListWorkspaceApprovals,
  handleListWorkspaceSessions,
  handleGetWorkspaceSpend,
  handleGetSubagentSession,
  handleBranchSubagentSession,
  handleListSubagentPatches,
  handleGetSubagentPatch,
  handleApplySubagentPatch,
  handleRejectSubagentPatch,
  handleRequestSubagentPatchRevision,
  handleVerifySubagentPatch,
  handleCommentSubagentPatch,
  handleRollbackSubagentPatch,
  handleChapterChat,
  handleChapterChatStream,
  handleGetChatPreferences,
  handleGetSkills,
  handleGetRules,
  handleSaveChatPreferences,
  handleSaveRules,
} from "./chat.controller.js";
import { validateBody } from "../../../platform/http/middleware/validate.js";
import { asyncHandler } from "../../../platform/http/middleware/asyncHandler.js";
import { requireSupabaseUser } from "../../../platform/auth/supabaseAuth.js";
import {
  createChatRateLimiter,
  createConcurrentStreamLimiter,
} from "../../../platform/http/middleware/rateLimiter.js";

export const chatRouter = Router();

export const chatRateLimiter = createChatRateLimiter();
export const chatStreamLimiter = createConcurrentStreamLimiter();

chatRouter.post(
  "/chat",
  chatRateLimiter,
  validateBody(ChatRequestSchema),
  asyncHandler(handleChat)
);
chatRouter.post(
  "/chat/stream",
  chatRateLimiter,
  chatStreamLimiter,
  validateBody(ChatRequestSchema),
  asyncHandler(handleChatStream)
);
chatRouter.get("/chat/runs/:runId/status", chatRateLimiter, asyncHandler(handleGetRunStatus));
chatRouter.get(
  "/chat/runs/:runId/resume-plan",
  chatRateLimiter,
  asyncHandler(handleBuildInterruptedRunResume)
);
chatRouter.get("/chat/runs/:runId/events", chatRateLimiter, asyncHandler(handleResumeChatStream));
chatRouter.post("/chat/runs/:runId/cancel", asyncHandler(handleCancelActiveRun));
chatRouter.post("/chat/runs/:runId/steer", chatRateLimiter, asyncHandler(handleSteerActiveRun));
chatRouter.post(
  "/chat/runs/:runId/permissions/:permissionId",
  chatRateLimiter,
  asyncHandler(handleResolvePermission)
);
chatRouter.post(
  "/chat/swarm/:swarmId/agents/:agentId/cancel",
  asyncHandler(handleCancelSwarmAgent)
);
chatRouter.get(
  "/chat/conversations/:conversationId/subagents",
  requireSupabaseUser,
  asyncHandler(handleListSubagentRuns)
);
chatRouter.get(
  "/chat/workspace/approvals",
  requireSupabaseUser,
  chatRateLimiter,
  asyncHandler(handleListWorkspaceApprovals)
);
chatRouter.get(
  "/chat/workspace/sessions",
  requireSupabaseUser,
  chatRateLimiter,
  asyncHandler(handleListWorkspaceSessions)
);
chatRouter.get(
  "/chat/workspace/spend",
  requireSupabaseUser,
  chatRateLimiter,
  asyncHandler(handleGetWorkspaceSpend)
);
chatRouter.get(
  "/chat/conversations/:conversationId/subagents/:subagentId",
  requireSupabaseUser,
  chatRateLimiter,
  asyncHandler(handleGetSubagentSession)
);
chatRouter.post(
  "/chat/conversations/:conversationId/subagents/:subagentId/branch",
  requireSupabaseUser,
  chatRateLimiter,
  validateBody(BranchSubagentRequestSchema),
  asyncHandler(handleBranchSubagentSession)
);
chatRouter.post(
  "/chat/conversations/:conversationId/subagents/:subagentId/message",
  requireSupabaseUser,
  chatRateLimiter,
  asyncHandler(handleMessageSubagentRun)
);
chatRouter.get(
  "/chat/conversations/:conversationId/patches",
  requireSupabaseUser,
  chatRateLimiter,
  asyncHandler(handleListSubagentPatches)
);
chatRouter.get(
  "/chat/conversations/:conversationId/patches/:subagentId",
  requireSupabaseUser,
  chatRateLimiter,
  asyncHandler(handleGetSubagentPatch)
);
chatRouter.post(
  "/chat/conversations/:conversationId/patches/:subagentId/apply",
  requireSupabaseUser,
  chatRateLimiter,
  validateBody(ApplySubagentPatchRequestSchema),
  asyncHandler(handleApplySubagentPatch)
);
chatRouter.post(
  "/chat/conversations/:conversationId/patches/:subagentId/reject",
  requireSupabaseUser,
  chatRateLimiter,
  validateBody(RejectSubagentPatchRequestSchema),
  asyncHandler(handleRejectSubagentPatch)
);
chatRouter.post(
  "/chat/conversations/:conversationId/patches/:subagentId/verify",
  requireSupabaseUser,
  chatRateLimiter,
  validateBody(VerifySubagentPatchRequestSchema),
  asyncHandler(handleVerifySubagentPatch)
);
chatRouter.post(
  "/chat/conversations/:conversationId/patches/:subagentId/comments",
  requireSupabaseUser,
  chatRateLimiter,
  validateBody(CommentSubagentPatchRequestSchema),
  asyncHandler(handleCommentSubagentPatch)
);
chatRouter.post(
  "/chat/conversations/:conversationId/patches/:subagentId/request-revision",
  requireSupabaseUser,
  chatRateLimiter,
  validateBody(RequestSubagentPatchRevisionRequestSchema),
  asyncHandler(handleRequestSubagentPatchRevision)
);
chatRouter.post(
  "/chat/conversations/:conversationId/patches/:subagentId/rollback",
  requireSupabaseUser,
  chatRateLimiter,
  validateBody(RollbackSubagentPatchRequestSchema),
  asyncHandler(handleRollbackSubagentPatch)
);
chatRouter.post(
  "/chat/chapter",
  chatRateLimiter,
  validateBody(ChapterChatRequestSchema),
  asyncHandler(handleChapterChat)
);
chatRouter.post(
  "/chat/chapter/stream",
  chatRateLimiter,
  chatStreamLimiter,
  validateBody(ChapterChatRequestSchema),
  asyncHandler(handleChapterChatStream)
);
chatRouter.get("/chat/skills", handleGetSkills);
chatRouter.get("/chat/preferences", requireSupabaseUser, asyncHandler(handleGetChatPreferences));
chatRouter.put(
  "/chat/preferences",
  requireSupabaseUser,
  validateBody(UpdateChatPreferencesRequestSchema),
  asyncHandler(handleSaveChatPreferences)
);
chatRouter.get("/chat/rules", handleGetRules);
chatRouter.post("/chat/rules", validateBody(WorkspaceRulesRequestSchema), handleSaveRules);
