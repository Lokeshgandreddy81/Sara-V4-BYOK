import { z } from "zod";
import { PROVIDER_IDS } from "../types/models.js";
import { MAX_MCP_TOOL_NAME_LENGTH, WEB_SEARCH_SERVICE_IDS } from "../types/connectors.js";
import { MAX_INSTALLED_PLUGINS, PLUGIN_CATALOG } from "../types/pluginCatalog.js";
import {
  CHAT_ACTIVITY_LIMITS,
  CHAT_AGENT_ARCHETYPES,
  CHAT_SWARM_LIMITS,
  TYPED_HANDOFF_LIMITS,
} from "../types/chatProgress.js";
import { PromptGeniePreferencesSchema } from "./promptGenie.js";
import {
  ChatModeSchema,
  PracticeAttemptSubmissionSchema,
  QuestionAnswerSubmissionSchema,
  TeachingPracticeMetadataSchema,
} from "./teachingPractice.js";
import { FlashcardsMetadataSchema } from "./flashcards.js";
import { CodingChallengeMetadataSchema } from "./codingChallenges.js";
import { SessionNotesMetadataSchema } from "./sessionNotes.js";
import { DrawingPadMetadataSchema } from "./drawingPad.js";
import { SideChatMetadataSchema } from "./sideChat.js";
import { DebugLabMetadataSchema } from "./debugLab.js";
import { TeachbackMetadataSchema } from "./teachback.js";
import { SqlLabMetadataSchema } from "./sqlLab.js";
import { WorkspacePanelPayloadSchema } from "./workspacePanel.js";
import { GoalStateSchema } from "./goalMode.js";
export * from "./intelligentUi.js";
export * from "./chapterExtraction.js";
export * from "./chapterCorrections.js";
export * from "./feedback.js";
export * from "./promptGenie.js";
export * from "./teachingPractice.js";
export * from "./flashcards.js";
export * from "./codingChallenges.js";
export * from "./sessionNotes.js";
export * from "./drawingPad.js";
export * from "./roadmapProgress.js";
export * from "./richCodeBlocks.js";
export * from "./sideChat.js";
export * from "./debugLab.js";
export * from "./teachback.js";
export * from "./sqlLab.js";
export * from "./workspacePanel.js";
export * from "./goalMode.js";

export const PhotoInputSchema = z
  .object({
    globalIndex: z.number().int().positive(),
    totalPhotos: z.number().int().positive(),
    mimeType: z
      .string()
      .trim()
      .max(100)
      .regex(/^image\/[a-zA-Z0-9.+-]+$/i, "Invalid image MIME type")
      .default("image/jpeg"),
    base64Data: z.string().max(20_000_000).default(""),
    storagePath: z.string().trim().min(1).max(500).optional(),
  })
  .refine((photo) => Boolean(photo.base64Data || photo.storagePath), {
    message: "Either base64Data or storagePath is required.",
  });

export const ReadReceiptsRequestSchema = z
  .object({
    photos: z.array(PhotoInputSchema).min(1, "At least one photo must be provided").max(10),
    model: z.string().trim().min(1).max(200),
    customModel: z.string().trim().max(200).optional(),
    customProvider: z.enum(PROVIDER_IDS).optional(),
  })
  .superRefine(({ photos }, context) => {
    const encodedPhotoBytes = photos.reduce(
      (total, photo) => total + (photo.base64Data?.length || 0),
      0
    );
    if (encodedPhotoBytes > 50_000_000) {
      context.addIssue({
        code: "custom",
        path: ["photos"],
        message: "Receipt photo batch exceeds the 50 MB encoded image limit",
      });
    }
  });

export const ReceiptRowInputSchema = z.object({
  row: z.number().int(),
  photo_index: z.number().int(),
  merchant: z.string().nullable().optional(),
  date: z.string().nullable().optional(),
  time: z.string().nullable().optional(),
  final_total: z.number().nullable().optional(),
  printed_total: z.number().nullable().optional(),
  currency: z.string().nullable().optional(),
  card_last4: z.string().nullable().optional(),
  source_type: z.string().optional(),
  source_label: z.string().optional(),
});

export const CheckDuplicatesRequestSchema = z.object({
  rows: z.array(ReceiptRowInputSchema),
  model: z.string().trim().min(1).max(200),
  customModel: z.string().trim().max(200).optional(),
  customProvider: z.enum(PROVIDER_IDS).optional(),
});

export const ParsePdfChaptersRequestSchema = z
  .object({
    mimeType: z.string().trim().max(100).optional().default("application/pdf"),
    base64Data: z.string().max(50_000_000).default(""),
    storagePath: z.string().trim().min(1).max(500).optional(),
    fileName: z.string().max(300).optional(),
    model: z.string().trim().min(1).max(200),
    customModel: z.string().trim().max(200).optional(),
    customProvider: z.enum(PROVIDER_IDS).optional(),
  })
  .refine((request) => Boolean(request.base64Data) !== Boolean(request.storagePath), {
    message: "Provide either base64Data or storagePath.",
  });

/** The longest message that can be sent and saved. No model can write a longer answer. */
export const MAX_CHAT_MESSAGE_CHARS = 500_000;
/** Older messages are left out of a request; long chats are summarised well before that. */
export const MAX_CHAT_REQUEST_MESSAGES = 1_000;
/** The longest document that can be stored: about 1,500 pages, and what fits in one request. */
export const MAX_DOCUMENT_TEXT_CHARS = 3_000_000;

export const ChatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(MAX_CHAT_MESSAGE_CHARS),
  sequence: z.number().int().nonnegative().optional(),
  createdAt: z.number().int().nonnegative().optional(),
});

/** A file that was sent with a message. The text of a document is stored under its ID. */
const MessageAttachmentSchema = z.object({
  documentId: z.string().trim().min(1).max(200).optional(),
  name: z.string().trim().min(1).max(500),
});

export const ChatRequestSchema = z.object({
  conversationId: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[a-zA-Z0-9._-]+$/, "Invalid conversationId format.")
    .refine((val) => val !== "." && val !== ".." && !val.includes(".."), "Invalid conversationId.")
    .optional(),
  messages: z
    .array(
      ChatMessageSchema.extend({ attachments: z.array(MessageAttachmentSchema).max(20).optional() })
    )
    .min(1, "At least one message is required")
    .max(MAX_CHAT_REQUEST_MESSAGES),
  context: z
    .object({
      docTitle: z.string().max(500).optional(),
      documentId: z.string().trim().min(1).max(200).optional(),
      projectInstructions: z.string().max(20_000).optional(),
      /** Files that no message names, and texts that are not stored. An empty text is stored. */
      projectFiles: z
        .array(
          z.union([
            z.string().max(500),
            z.object({
              documentId: z.string().trim().min(1).max(200).optional(),
              name: z.string().min(1).max(500),
              content: z.string().max(MAX_DOCUMENT_TEXT_CHARS),
            }),
          ])
        )
        .max(100)
        .refine(
          (files) =>
            files.reduce(
              (total, file) => total + (typeof file === "string" ? 0 : file.content.length),
              0
            ) <= MAX_DOCUMENT_TEXT_CHARS,
          "The attached files have too much text."
        )
        .optional(),
      chapters: z
        .array(
          z.object({
            title: z.string().max(500),
            summary: z.string().max(4_000).optional(),
            pageRange: z.string().max(100).optional(),
          })
        )
        .max(100)
        .optional(),
    })
    .optional(),
  model: z.string().min(1).max(200),
  customModel: z.string().trim().min(1).max(200).optional(),
  customProvider: z.enum(PROVIDER_IDS).optional(),
  effort: z.enum(["Low", "Medium", "High", "Extra", "Max"]).optional(),
  promptTier: z.enum(["full", "voice"]).optional(),
  swarmMode: z.enum(["auto", "swarm", "off", "plan"]).optional(),
  chatMode: z
    .union([
      ChatModeSchema,
      z.literal("flashcards"),
      z.literal("coding"),
      z.literal("notes"),
      z.literal("draw"),
      z.literal("side"),
      z.literal("debug"),
      z.literal("teachback"),
      z.literal("sql"),
    ])
    .optional(),
  sideQuestion: z.boolean().optional(),
  /** /side: the lesson conversation a side question is about. Read only. */
  sideParentConversationId: z.string().trim().min(1).max(200).optional(),
  /** Side questions asked since the teacher's last turn; the teacher sees them next. */
  sideExchanges: z
    .array(
      z
        .object({
          question: z.string().trim().min(1).max(4_000),
          answer: z.string().max(8_000),
        })
        .strict()
    )
    .max(20)
    .optional(),
  /**
   * The roadmap node a node action was clicked on. Catalog ids only: the server validates them
   * against its concept index and never trusts titles from the client.
   */
  roadmapAnchor: z
    .object({
      roadmapId: z.string().trim().min(1).max(200),
      nodeId: z.string().trim().min(1).max(300),
    })
    .strict()
    .optional(),
  /** Structured answer to the open /teaching question; graded server-side. */
  questionAnswer: QuestionAnswerSubmissionSchema.optional(),
  /** Structured attempt on the active /practice problem; formatted server-side without revealing modelSolution. */
  practiceAttempt: PracticeAttemptSubmissionSchema.optional(),
  goalMode: z.boolean().optional(),
  grillMeMode: z.boolean().optional(),
  learnMode: z.boolean().optional(),
  reviewMode: z.boolean().optional(),
  boostMode: z.boolean().optional(),
  browserMode: z.boolean().optional(),
  goal: GoalStateSchema.optional(),
  compactFocus: z.string().trim().min(1).max(1_000).optional(),
  teamPresetId: z.string().uuid().optional(),
  // Per-request consent. The destination must match the saved credential exactly.
  approvedFallbacks: z
    .array(
      z
        .object({
          provider: z.enum(PROVIDER_IDS),
          baseUrl: z.string().trim().min(1).max(2048),
        })
        .strict()
    )
    .max(3)
    .optional(),
  skillIds: z
    .array(z.enum(["document-grounding", "workspace-context", "executive-directness"]))
    .max(3)
    .refine((ids) => new Set(ids).size === ids.length, "Skill IDs must be unique.")
    .optional(),
  packageSkillIds: z
    .array(z.string().trim().min(1).max(200))
    .max(20)
    .refine((ids) => new Set(ids).size === ids.length, "Package skill IDs must be unique.")
    .optional(),
  /** Installed plugins the user switched off for this chat; omitted means all stay on. */
  disabledPluginIds: z
    .array(z.string().trim().min(1).max(64))
    .max(Math.max(MAX_INSTALLED_PLUGINS, PLUGIN_CATALOG.length))
    .refine((ids) => new Set(ids).size === ids.length, "Plugin IDs must be unique.")
    .optional(),
  /** Connected MCP server names, or "web-search", switched off for this chat. */
  disabledConnectors: z
    .array(z.string().trim().min(1).max(64))
    .max(40)
    .refine((ids) => new Set(ids).size === ids.length, "Connector names must be unique.")
    .optional(),
  images: z
    .array(
      z
        .object({
          name: z.string().max(200).optional(),
          mimeType: z
            .string()
            .trim()
            .max(100)
            .regex(/^image\/[a-zA-Z0-9.+-]+$/i, "Invalid image MIME type"),
          base64Data: z.string().max(20_000_000).default(""),
          storagePath: z.string().trim().min(1).max(500).optional(),
          /** Sent with an earlier question, and shown to the model again. */
          isEarlier: z.boolean().optional(),
        })
        .refine((image) => Boolean(image.base64Data || image.storagePath), {
          message: "Either base64Data or storagePath is required.",
        })
    )
    .max(10)
    .refine(
      (imgs) => imgs.reduce((sum, img) => sum + (img.base64Data?.length || 0), 0) <= 60_000_000,
      "Total image data exceeds the 60 MB request limit."
    )
    .optional(),
});

export const ChapterChatRequestSchema = z
  .object({
    chapterId: z.string().min(1).max(200),
    chapterTitle: z.string().trim().min(1).max(300),
    documentId: z.string().trim().min(1).max(200).optional(),
    searchScope: z.enum(["chapter", "document"]).optional(),
    startPage: z.number().int().positive(),
    endPage: z.number().int().positive(),
    question: z.string().trim().min(1).max(8_000),
    analysisMode: z.enum(["compare-sources", "knowledge-map", "answer-review"]).optional(),
    model: z.string().min(1).max(200),
    customModel: z.string().trim().min(1).max(200).optional(),
    customProvider: z.enum(PROVIDER_IDS).optional(),
    effort: z.enum(["Low", "Medium", "High", "Extra", "Max"]).optional(),
    history: z.array(ChatMessageSchema).max(12),
    attachments: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(200),
          content: z.string().min(1).max(120_000),
        })
      )
      .max(20)
      .refine(
        (items) =>
          items.reduce((total, attachment) => total + attachment.content.length, 0) <= 120_000,
        "Attached file text exceeds the 120 KB context limit."
      )
      .optional(),
    evidence: z
      .array(
        z.object({
          id: z.string().min(1).max(300),
          pageNumber: z.number().int().positive(),
          text: z.string().trim().min(1).max(8_000),
        })
      )
      .max(8)
      .refine((items) => new Set(items.map((item) => item.id)).size === items.length)
      .refine((items) => items.reduce((size, item) => size + item.text.length, 0) <= 32_000),
    imagePages: z
      .array(
        z
          .object({
            pageNumber: z.number().int().positive(),
            mimeType: z.enum(["image/jpeg", "image/png"]),
            base64Data: z.string().max(1_500_000).default(""),
            storagePath: z.string().trim().min(1).max(500).optional(),
          })
          .refine((image) => Boolean(image.base64Data) !== Boolean(image.storagePath), {
            message: "Provide either base64Data or storagePath.",
          })
      )
      .max(8)
      .optional(),
    images: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(200).optional(),
            mimeType: z
              .string()
              .trim()
              .max(100)
              .regex(/^image\/[a-zA-Z0-9.+-]+$/i),
            base64Data: z.string().max(20_000_000).default(""),
            storagePath: z.string().trim().min(1).max(500).optional(),
          })
          .refine((image) => Boolean(image.base64Data) !== Boolean(image.storagePath), {
            message: "Provide either base64Data or storagePath.",
          })
      )
      .max(10)
      .refine(
        (images) => images.reduce((size, image) => size + image.base64Data.length, 0) <= 8_000_000,
        "Attached images exceed the 8 MB context limit."
      )
      .optional(),
  })
  .strict()
  .superRefine((request, context) => {
    if (request.startPage > request.endPage) {
      context.addIssue({
        code: "custom",
        message: "Chapter page range is reversed.",
        path: ["endPage"],
      });
    }
    request.evidence.forEach((item, index) => {
      if (item.pageNumber < request.startPage || item.pageNumber > request.endPage) {
        context.addIssue({
          code: "custom",
          message: "Evidence page is outside the selected chapter.",
          path: ["evidence", index, "pageNumber"],
        });
      }
    });
    request.imagePages?.forEach((item, index) => {
      if (item.pageNumber < request.startPage || item.pageNumber > request.endPage) {
        context.addIssue({
          code: "custom",
          message: "Image page is outside the selected chapter.",
          path: ["imagePages", index, "pageNumber"],
        });
      }
    });
    if (!(
      request.evidence.length ||
      request.attachments?.length ||
      request.imagePages?.length ||
      request.images?.length
    )) {
      context.addIssue({
        code: "custom",
        message: "Provide chapter evidence or at least one attachment.",
        path: ["evidence"],
      });
    }
    if (
      [...(request.imagePages || []), ...(request.images || [])].reduce(
        (size, item) => size + item.base64Data.length,
        0
      ) > 8_000_000
    ) {
      context.addIssue({
        code: "custom",
        message: "Chapter and attached images exceed the 8 MB context limit.",
        path: ["imagePages"],
      });
    }
    if (request.history.reduce((total, message) => total + message.content.length, 0) > 24_000) {
      context.addIssue({
        code: "custom",
        message: "Chapter chat history exceeds the context limit.",
        path: ["history"],
      });
    }
  });

export const WorkspaceRulesRequestSchema = z.object({
  scope: z.enum(["project", "global"]).default("project"),
  content: z.string().max(20_000).default(""),
});

/** SHA-256 fingerprint of the patch preview the user reviewed. */
export const SubagentPatchDigestSchema = z.string().regex(/^[a-f0-9]{64}$/);

/** Apply a reviewed implementer patch, optionally only some of its files. */
export const ApplySubagentPatchRequestSchema = z.object({
  digest: SubagentPatchDigestSchema,
  files: z.array(z.string().min(1).max(1_024)).min(1).max(500).optional(),
});

export const RejectSubagentPatchRequestSchema = z.object({
  digest: SubagentPatchDigestSchema,
});

/** Re-run a verification command against a fresh copy of the parent workspace plus patch. */
export const VerifySubagentPatchRequestSchema = z.object({
  digest: SubagentPatchDigestSchema,
  command: z.string().trim().min(1).max(1_000).optional(),
});

/** Record a review comment on a patch overall or on a specific changed file. */
export const CommentSubagentPatchRequestSchema = z.object({
  digest: SubagentPatchDigestSchema,
  body: z.string().trim().min(1).max(2_000),
  filePath: z.string().trim().min(1).max(1_024).optional(),
});

/** Roll back previously applied files using the saved pre-apply parent snapshot. */
export const RollbackSubagentPatchRequestSchema = z.object({
  digest: SubagentPatchDigestSchema,
  files: z.array(z.string().min(1).max(1_024)).min(1).max(500).optional(),
});

export const SubagentPatchCommandRunSchema = z.object({
  command: z.string(),
  exitCode: z.number().int().nullable(),
  timedOut: z.boolean().optional(),
  outputSnippet: z.string().optional(),
  ranAt: z.number(),
});

export const SubagentPatchFileSchema = z.object({
  path: z.string(),
  status: z.enum(["added", "modified", "deleted"]),
  diff: z.string().optional(),
  baseBytes: z.number().int().nonnegative().optional(),
  newBytes: z.number().int().nonnegative().optional(),
  baseSha256: z.string().optional(),
  newSha256: z.string().optional(),
  binary: z.boolean().optional(),
  diffTruncated: z.boolean().optional(),
});

export const SubagentPatchVerificationSchema = z.object({
  command: z.string(),
  exitCode: z.number().int().nullable(),
  passed: z.boolean(),
  timedOut: z.boolean().optional(),
  outputSnippet: z.string().optional(),
  verifiedAt: z.number(),
  patchDigest: z.string(),
  basis: z.enum(["parent", "base"]),
});

export const SubagentPatchCommentSchema = z.object({
  id: z.string(),
  body: z.string(),
  filePath: z.string().optional(),
  createdAt: z.number(),
});

export const SubagentPatchProvenanceSchema = z.object({
  requestedMode: z.enum(["inherit", "snapshot", "worktree"]),
  mode: z.enum(["inherit", "snapshot", "worktree"]),
  gitRepository: z.boolean(),
  baseRevision: z.string().optional(),
  uncommittedChanges: z.enum(["shared", "copied", "excluded"]).optional(),
  parentModifiedFiles: z.number().int().nonnegative().optional(),
  parentUntrackedFiles: z.number().int().nonnegative().optional(),
  skippedFiles: z.number().int().nonnegative().optional(),
  fallback: z
    .object({
      from: z.string(),
      reason: z.string(),
    })
    .optional(),
});

export const SubagentPatchRevisionRequestSchema = z.object({
  note: z.string(),
  requestedAt: z.number(),
});

/** Summary of a superseded export of the same child's patch; diffs are not kept. */
export const SubagentPatchVersionSchema = z.object({
  version: z.number().int().min(1),
  digest: z.string(),
  exportedAt: z.number(),
  baseRevision: z.string().optional(),
  files: z.array(
    z.object({
      path: z.string(),
      status: z.enum(["added", "modified", "deleted"]),
      newSha256: z.string().optional(),
    })
  ),
  verification: z
    .object({
      command: z.string(),
      exitCode: z.number().int().nullable(),
      passed: z.boolean(),
      verifiedAt: z.number(),
    })
    .optional(),
  commentsCount: z.number().int().nonnegative(),
  outcome: z.enum(["superseded", "revision_requested", "applied", "rejected", "rolled_back"]),
  revisionRequest: SubagentPatchRevisionRequestSchema.optional(),
});

export const RequestSubagentPatchRevisionRequestSchema = z.object({
  digest: SubagentPatchDigestSchema,
  note: z.string().trim().min(1).max(2_000),
});

export const SubagentPatchPreviewSchema = z.object({
  subagentId: z.string(),
  role: z.string(),
  typeName: z.string(),
  exportPath: z.string(),
  provenance: SubagentPatchProvenanceSchema,
  changedFiles: z.array(SubagentPatchFileSchema),
  commandRuns: z.array(SubagentPatchCommandRunSchema),
  digest: z.string(),
  exportedAt: z.number(),
  verification: SubagentPatchVerificationSchema.optional(),
  comments: z.array(SubagentPatchCommentSchema).optional(),
  applied: z.boolean(),
  appliedAt: z.number().optional(),
  appliedFiles: z.array(z.string()).optional(),
  rollbackFiles: z.array(z.string()).optional(),
  rolledBack: z.boolean().optional(),
  rolledBackAt: z.number().optional(),
  rejected: z.boolean().optional(),
  rejectedAt: z.number().optional(),
  /** 1 for the first export; increases each time the child exports a different patch. */
  version: z.number().int().min(1).optional(),
  /** Earlier versions, oldest first (at most 20). */
  history: z.array(SubagentPatchVersionSchema).optional(),
  /** Set when the reviewer sent this version back to the child for changes. */
  revisionRequest: SubagentPatchRevisionRequestSchema.optional(),
});

export const MAX_CUSTOM_INSTRUCTIONS_LENGTH = 4_000;

export const ChatPreferencesSchema = z.object({
  customInstructions: z.string().max(MAX_CUSTOM_INSTRUCTIONS_LENGTH),
  updatedAt: z.number().int().nonnegative().nullable(),
  promptGenie: PromptGeniePreferencesSchema.optional(),
});

export const MAX_PROFILE_NAME_LENGTH = 80;
export const MAX_PROFILE_PROFESSION_LENGTH = 120;

export const UserProfileAnswersSchema = z
  .record(
    z.string().min(1).max(60),
    z.union([z.string().max(500), z.array(z.string().max(200)).max(20)])
  )
  .refine((value) => Object.keys(value).length <= 30, "Too many onboarding answers");

export const UserProfileSchema = z.object({
  displayName: z.string().max(MAX_PROFILE_NAME_LENGTH),
  profession: z.string().max(MAX_PROFILE_PROFESSION_LENGTH),
  answers: UserProfileAnswersSchema,
  onboardingCompletedAt: z.number().int().nonnegative().nullable(),
  onboardingSkipped: z.boolean(),
  /** Server-decided: true for accounts that have not finished or skipped onboarding. */
  needsOnboarding: z.boolean(),
});

export const UpdateUserProfileRequestSchema = z
  .object({
    displayName: z.string().trim().max(MAX_PROFILE_NAME_LENGTH).optional(),
    profession: z.string().trim().max(MAX_PROFILE_PROFESSION_LENGTH).optional(),
    answers: UserProfileAnswersSchema.optional(),
    /** Finish onboarding (also used with `skipped` when the user skips). */
    complete: z.boolean().optional(),
    skipped: z.boolean().optional(),
  })
  .strict();

export const UpdateChatPreferencesRequestSchema = z
  .object({
    customInstructions: z.string().max(MAX_CUSTOM_INSTRUCTIONS_LENGTH).optional(),
    promptGenie: PromptGeniePreferencesSchema.optional(),
  })
  .refine(
    (payload) => payload.customInstructions !== undefined || payload.promptGenie !== undefined,
    { message: "Provide customInstructions or promptGenie preferences to update." }
  );

export const CreateConversationRequestSchema = z.object({
  title: z.string().trim().min(1).max(200).default("New chat"),
  model: z.string().min(1).max(200).default("gemini-3.8-flash"),
  projectId: z.string().trim().min(1).max(200).optional(),
  project_id: z.string().trim().min(1).max(200).optional(),
});

export const UpdateConversationRequestSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  model: z.string().trim().min(1).max(200).optional(),
  isPinned: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  projectId: z.string().trim().min(1).max(200).nullable().optional(),
});

export const BranchSubagentRequestSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  prompt: z.string().trim().min(1).max(12_000).optional(),
});

export const ForkConversationRequestSchema = z.object({
  throughMessageId: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(120).optional(),
});

export const ConversationSearchQuerySchema = z.object({
  q: z.string().trim().min(1, "Search query is required.").max(200),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

const ChatSwarmDecisionAxisSchema = z.object({
  axisId: z.string().min(1).max(60),
  question: z.string().max(200),
  allowedPositions: z.array(z.string().max(60)).max(6),
});

const ChatSwarmSpecialistResultSchema = z.object({
  confidence: z.enum(["high", "medium", "low"]),
  unverifiedAssumptionsCount: z.number().int().min(0).max(50),
  ungroundedEvidenceClaimsDowngraded: z.number().int().min(0).max(50).optional(),
  hasBlockingGap: z.boolean(),
  axisPosition: z.object({ axisId: z.string().max(60), position: z.string().max(60) }).nullable(),
  headline: z.string().max(400),
  conclusion: z.string().max(1_600),
  keyPoints: z
    .array(
      z.object({
        claim: z.string().max(600),
        basis: z.enum(["tool_evidence", "user_context", "reasoning", "assumption"]),
        confidence: z.enum(["high", "medium", "low"]),
        evidenceRefs: z.array(z.string().max(80)).max(8).optional(),
      })
    )
    .max(8),
  assumptions: z.array(z.string().max(400)).max(6),
  gaps: z.array(z.string().max(400)).max(6),
  parseStatus: z.enum(["strict_json", "repaired_json", "prose_fallback"]),
  rawFallbackText: z.string().max(4_000).optional(),
});

export const SubagentContextManifestSchema = z.object({
  workspaceMode: z.enum(["inherit", "snapshot", "worktree"]).optional(),
  baseRevision: z.string().max(120).optional(),
  uncommittedChanges: z.enum(["shared", "copied", "excluded"]).optional(),
  handoffFrom: z.array(z.string().max(120)).max(20).optional(),
  attachedDocuments: z.array(z.string().max(260)).max(50).optional(),
  scratchFiles: z.array(z.string().max(260)).max(50).optional(),
  delegatedInstruction: z.string().max(4_000).optional(),
});

export const SubagentEffectiveAccessSchema = z.object({
  tools: z.array(z.string().max(120)).max(120),
  workspace: z.enum(["inherit", "isolated-preview", "read-only", "none"]).optional(),
  documents: z.enum(["read-only", "none"]).optional(),
  canWriteFiles: z.boolean().optional(),
  canRunCommands: z.boolean().optional(),
  changesApplied: z.enum(["after-review", "none"]).optional(),
  canSearchWeb: z.boolean().optional(),
  canBrowse: z.boolean().optional(),
  browsing: z.enum(["approval-per-origin", "none"]).optional(),
  canUseMcp: z.boolean().optional(),
  canDelegate: z.boolean().optional(),
});

export const SubagentSteeringReceiptSchema = z.object({
  id: z.string().min(1).max(120),
  message: z.string().max(1_000),
  status: z.enum(["accepted", "delivered", "applied", "failed"]),
  createdAt: z.number().nonnegative().finite(),
  updatedAt: z.number().nonnegative().finite().optional(),
  detail: z.string().max(400).optional(),
});

export const SubagentAttemptRecordSchema = z.object({
  id: z.string().min(1).max(120),
  attemptNumber: z.number().int().min(1),
  kind: z.enum(["initial", "retry", "followup", "recovery"]),
  status: z.enum([
    "queued",
    "running",
    "waiting_approval",
    "idle",
    "closed",
    "aborted",
    "completed",
    "released",
    "failed",
    "timed_out",
    "cancelled",
  ]),
  startedAt: z.number().nonnegative().finite(),
  finishedAt: z.number().nonnegative().finite().nullable().optional(),
  modelId: z.string().max(200).optional(),
  providerId: z.enum(PROVIDER_IDS).optional(),
  summary: z.string().max(1_000).optional(),
  error: z.string().max(1_000).optional(),
});

export const SubagentRunMetadataSchema = z.object({
  modelId: z.string().trim().min(1).max(200).optional(),
  catalogModelId: z.string().trim().min(1).max(200).optional(),
  providerId: z.enum(PROVIDER_IDS).optional(),
  modelTier: z.enum(["inherit", "flash_lite", "flash", "pro"]).optional(),
  teamPresetId: z.string().uuid().optional(),
  teamMemberId: z.string().trim().min(1).max(64).optional(),
  usage: z
    .object({
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
      totalTokens: z.number().int().nonnegative(),
    })
    .optional(),
  pricingStatus: z.enum(["estimated", "unpriced", "partial"]).optional(),
  pricingVersion: z.string().trim().min(1).max(120).optional(),
  estimatedCostUsd: z.number().finite().nonnegative().optional(),
  unpricedTokens: z.number().int().nonnegative().optional(),
  billedCostUsd: z.number().finite().nonnegative().optional(),
  contextManifest: SubagentContextManifestSchema.optional(),
  effectiveAccess: SubagentEffectiveAccessSchema.optional(),
  steeringReceipts: z.array(SubagentSteeringReceiptSchema).max(50).optional(),
  /** The agent's type, when the lead defined it in this chat. All others are found by name. */
  customType: z
    .object({
      description: z.string().trim().min(1).max(2_000),
      systemPrompt: z.string().trim().min(1).max(12_000),
      canStartAgents: z.boolean(),
    })
    .optional(),
});

export const WorkspaceSessionFilterSchema = z.enum([
  "all",
  "active",
  "awaiting_approval",
  "interrupted",
  "finished",
]);

export const WorkspaceChildSessionSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  conversationTitle: z.string(),
  projectId: z.string().nullable(),
  ownerId: z.string(),
  parentRunId: z.string().nullable(),
  parentAgentId: z.string().nullable(),
  role: z.string(),
  typeName: z.string(),
  objective: z.string(),
  status: z.enum([
    "queued",
    "running",
    "waiting_approval",
    "idle",
    "closed",
    "aborted",
    "completed",
    "released",
    "failed",
    "timed_out",
    "cancelled",
  ]),
  statusBucket: z.enum(["active", "awaiting_approval", "interrupted", "finished"]),
  awaitingApprovalReason: z.enum(["permission", "patch_review"]).optional(),
  pendingPatchDigest: z.string().optional(),
  pendingPatchFilesCount: z.number().int().nonnegative().optional(),
  modelId: z.string().optional(),
  providerId: z.enum(PROVIDER_IDS).optional(),
  catalogModelId: z.string().optional(),
  contextManifest: SubagentContextManifestSchema.optional(),
  effectiveAccess: SubagentEffectiveAccessSchema.optional(),
  steeringReceiptsCount: z.number().int().nonnegative().optional(),
  attemptCount: z.number().int().min(1).optional(),
  toolEventsCount: z.number().int().nonnegative(),
  startedAt: z.number().nonnegative().finite(),
  updatedAt: z.number().nonnegative().finite(),
  finishedAt: z.number().nonnegative().finite().nullable(),
  summary: z.string().nullable().optional(),
  error: z.string().nullable().optional(),
  deepLink: z.string(),
});

export const WorkspaceApprovalSpendSchema = z.object({
  usage: z
    .object({
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
      totalTokens: z.number().int().nonnegative(),
    })
    .optional(),
  pricingStatus: z.enum(["estimated", "unpriced", "partial"]).optional(),
  pricingVersion: z.string().trim().min(1).max(120).optional(),
  estimatedCostUsd: z.number().finite().nonnegative().optional(),
  unpricedTokens: z.number().int().nonnegative().optional(),
  billedCostUsd: z.number().finite().nonnegative().optional(),
});

const ElicitationFieldBaseSchema = {
  name: z.string().min(1).max(100),
  title: z.string().max(200).optional(),
  description: z.string().max(200).optional(),
  required: z.boolean(),
};

/** A connector form field (MCP form elicitation), mirroring `ChatElicitationField`. */
export const ChatElicitationFieldSchema = z.discriminatedUnion("kind", [
  z.object({
    ...ElicitationFieldBaseSchema,
    kind: z.literal("text"),
    format: z.enum(["email", "uri", "date", "date-time"]).optional(),
    minLength: z.number().int().nonnegative().optional(),
    maxLength: z.number().int().nonnegative().optional(),
    default: z.string().optional(),
  }),
  z.object({
    ...ElicitationFieldBaseSchema,
    kind: z.literal("number"),
    integer: z.boolean(),
    minimum: z.number().finite().optional(),
    maximum: z.number().finite().optional(),
    default: z.number().finite().optional(),
  }),
  z.object({
    ...ElicitationFieldBaseSchema,
    kind: z.literal("boolean"),
    default: z.boolean().optional(),
  }),
  z.object({
    ...ElicitationFieldBaseSchema,
    kind: z.literal("choice"),
    options: z
      .array(z.object({ value: z.string(), label: z.string().max(200) }))
      .min(1)
      .max(50),
    multiple: z.boolean(),
    minItems: z.number().int().nonnegative().optional(),
    maxItems: z.number().int().nonnegative().optional(),
    default: z.union([z.string(), z.array(z.string())]).optional(),
  }),
]);

export const WorkspaceApprovalItemSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["permission", "patch_review"]),
  conversationId: z.string(),
  conversationTitle: z.string(),
  projectId: z.string().nullable(),
  runId: z.string(),
  subagentId: z.string().optional(),
  requester: z.string(),
  requesterRole: z.string().optional(),
  title: z.string(),
  summary: z.string().optional(),
  affectedResources: z.array(z.string()).max(200),
  totalFilesCount: z.number().int().nonnegative().optional(),
  action: z.string().optional(),
  resource: z.string().optional(),
  target: z.string().optional(),
  providerId: z.enum(PROVIDER_IDS).optional(),
  modelId: z.string().optional(),
  catalogModelId: z.string().optional(),
  spend: WorkspaceApprovalSpendSchema.optional(),
  digest: z.string().optional(),
  permissionId: z.string().optional(),
  /** A connector's own question: answered once, so there is no "approve for run". */
  oneTime: z.boolean().optional(),
  /** A connector's form: approving submits these fields. */
  form: z.object({ fields: z.array(ChatElicitationFieldSchema).min(1).max(24) }).optional(),
  verificationPassed: z.boolean().optional(),
  createdAt: z.number().nonnegative().finite(),
  deepLink: z.string(),
});

export const WorkspaceSpendBoundSourceSchema = z.enum(["configured", "default"]);

export const WorkspaceSpendBoundsSchema = z.object({
  hardDollarMode: z.boolean(),
  maxRunCostUsd: z.number().finite().positive(),
  costSource: WorkspaceSpendBoundSourceSchema,
  maxRunTokens: z.number().int().positive(),
  tokensSource: WorkspaceSpendBoundSourceSchema,
  /** A lower limit for tokens of unknown price, which the cost limit can't count. */
  maxUnpricedRunTokens: z.number().int().positive().optional(),
});

export const WorkspaceSpendEntrySchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  conversationTitle: z.string(),
  projectId: z.string().nullable(),
  role: z.string(),
  status: z.enum([
    "queued",
    "running",
    "waiting_approval",
    "idle",
    "closed",
    "aborted",
    "completed",
    "released",
    "failed",
    "timed_out",
    "cancelled",
    "unknown",
  ]),
  providerId: z.enum(PROVIDER_IDS).optional(),
  modelId: z.string().optional(),
  catalogModelId: z.string().optional(),
  usage: z
    .object({
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
      totalTokens: z.number().int().nonnegative(),
    })
    .optional(),
  pricingStatus: z.enum(["estimated", "unpriced", "partial"]).optional(),
  pricingVersion: z.string().trim().min(1).max(120).optional(),
  estimatedCostUsd: z.number().finite().nonnegative().optional(),
  unpricedTokens: z.number().int().nonnegative().optional(),
  billedCostUsd: z.number().finite().nonnegative().optional(),
  updatedAt: z.number().nonnegative().finite(),
  deepLink: z.string(),
});

export const WorkspaceSpendDashboardSchema = z.object({
  ownerId: z.string(),
  totals: z.object({
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
    totalTokens: z.number().int().nonnegative(),
    unpricedTokens: z.number().int().nonnegative(),
    estimatedCostUsd: z.number().finite().nonnegative().optional(),
    billedCostUsd: z.number().finite().nonnegative().optional(),
    runsCount: z.number().int().nonnegative(),
    measuredRunsCount: z.number().int().nonnegative(),
    unpricedRunsCount: z.number().int().nonnegative(),
    activeRunsCount: z.number().int().nonnegative(),
  }),
  bounds: WorkspaceSpendBoundsSchema.optional(),
  entries: z.array(WorkspaceSpendEntrySchema),
});

export const TEAM_PRESET_MEMBER_TYPES = [
  "self",
  "research",
  "planner",
  "ai-architect",
  "deployment-expert",
  "performance-optimizer",
  "repo-reader",
  "doc-analyst",
  "browser",
  "implementer",
] as const;

export const TeamPresetMemberSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-zA-Z0-9._-]+$/, "Member ID may only contain letters, numbers, ., _, and -.")
      .refine(
        (value) => value !== "." && value !== ".." && !value.includes(".."),
        "Invalid member ID."
      ),
    name: z.string().trim().min(1).max(80),
    typeName: z.enum(TEAM_PRESET_MEMBER_TYPES).default("self"),
    role: z.string().trim().min(1).max(120),
    objective: z.string().trim().min(1).max(2_000),
    workspaceMode: z.enum(["inherit", "snapshot", "worktree"]).optional(),
    providerId: z.enum(PROVIDER_IDS).optional(),
    modelId: z.string().trim().min(1).max(200).optional(),
    customModel: z.string().trim().min(1).max(200).optional(),
    handoffFrom: z.array(z.string().trim().min(1).max(64)).max(12).optional(),
  })
  .superRefine((member, context) => {
    if (member.modelId === "custom-model" && (!member.customModel || !member.providerId)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Custom model members require both a customModel ID and providerId.",
        path: ["customModel"],
      });
    }
    // A provider without a model has no deterministic default, so the model must be explicit.
    if (member.providerId && !member.modelId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Choose a model for a member that sets a provider.",
        path: ["modelId"],
      });
    }
    if (member.customModel && !member.providerId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "customModel requires providerId.",
        path: ["providerId"],
      });
    }
    if (member.typeName === "implementer" && member.workspaceMode === "inherit") {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Implementer members cannot use inherit workspace mode.",
        path: ["workspaceMode"],
      });
    }
  });

const TeamPresetMembersArraySchema = z
  .array(TeamPresetMemberSchema)
  .min(1, "A team preset must include at least one member.")
  .max(12, "A team preset can include at most 12 members.")
  .superRefine((members, context) => {
    const ids = members.map((member) => member.id);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Team preset member IDs must be unique.",
        path: [0, "id"],
      });
    }
    // Handoffs are dependency edges between members, so they must point at other
    // members of the same team and must not form a cycle.
    const known = new Set(ids);
    members.forEach((member, index) => {
      for (const source of member.handoffFrom ?? []) {
        if (source === member.id || !known.has(source)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            message: `handoffFrom "${source}" must name another member of this team.`,
            path: [index, "handoffFrom"],
          });
        }
      }
    });
    const sourcesById = new Map(members.map((member) => [member.id, member.handoffFrom ?? []]));
    const state = new Map<string, "visiting" | "done">();
    const hasCycle = (id: string): boolean => {
      if (state.get(id) === "done") return false;
      if (state.get(id) === "visiting") return true;
      state.set(id, "visiting");
      const cyclic = (sourcesById.get(id) ?? []).some(
        (source) => source !== id && known.has(source) && hasCycle(source)
      );
      state.set(id, "done");
      return cyclic;
    };
    if (ids.some((id) => hasCycle(id))) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Team preset handoffs must not form a cycle.",
        path: [],
      });
    }
  });

export const TeamPresetSchema = z.object({
  id: z.string().uuid(),
  ownerId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1_000).default(""),
  projectId: z.string().trim().min(1).max(200).nullable().default(null),
  members: TeamPresetMembersArraySchema,
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});

export const CreateTeamPresetRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1_000).optional().default(""),
  projectId: z.string().trim().min(1).max(200).nullable().optional(),
  members: TeamPresetMembersArraySchema,
});

export const UpdateTeamPresetRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(1_000).optional(),
    projectId: z.string().trim().min(1).max(200).nullable().optional(),
    members: TeamPresetMembersArraySchema.optional(),
  })
  .refine(
    (payload) =>
      payload.name !== undefined ||
      payload.description !== undefined ||
      payload.projectId !== undefined ||
      payload.members !== undefined,
    { message: "Provide at least one field to update." }
  );

export const SelectiveRerunRequestSchema = z.object({
  teamPresetId: z.string().uuid(),
  parentRunId: z.string().trim().min(1).max(120).optional(),
  disputedMemberIds: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
  instruction: z.string().trim().min(1).max(4_000).optional(),
  model: z.string().min(1).max(200),
  customModel: z.string().trim().min(1).max(200).optional(),
  customProvider: z.enum(PROVIDER_IDS).optional(),
  effort: z.enum(["Low", "Medium", "High", "Extra", "Max"]).optional(),
});

export const SelectiveRerunMemberResultSchema = z.object({
  memberId: z.string(),
  name: z.string(),
  role: z.string(),
  action: z.enum(["rerun", "reused"]),
  reason: z.enum(["stopped", "failed", "disputed", "missing", "downstream", "settled"]),
  subagentId: z.string().optional(),
  previousSubagentId: z.string().optional(),
  status: z.enum([
    "queued",
    "running",
    "waiting_approval",
    "idle",
    "closed",
    "aborted",
    "completed",
    "released",
    "failed",
    "timed_out",
    "cancelled",
  ]),
  providerId: z.enum(PROVIDER_IDS).optional(),
  modelId: z.string().optional(),
  catalogModelId: z.string().optional(),
  summary: z.string().nullable().optional(),
  error: z.string().nullable().optional(),
  usage: z
    .object({
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
      totalTokens: z.number().int().nonnegative(),
    })
    .optional(),
  pricingStatus: z.enum(["estimated", "unpriced", "partial"]).optional(),
  estimatedCostUsd: z.number().finite().nonnegative().optional(),
});

export const SelectiveRerunResponseSchema = z.object({
  conversationId: z.string(),
  teamPresetId: z.string().uuid(),
  parentRunId: z.string(),
  rerunMembers: z.array(SelectiveRerunMemberResultSchema),
  reusedMembers: z.array(SelectiveRerunMemberResultSchema),
  verifierConclusion: z.string().nullable(),
  reexecutedCount: z.number().int().nonnegative(),
  reusedCount: z.number().int().nonnegative(),
});

// Token counters and costs are cumulative per worker. A missing estimate is unknown, even
// when the catalog happens to contain an identically named model on another provider.
export const ChatSubagentAccountingSchema = z.object({
  modelId: z.string().trim().min(1).max(200).optional(),
  providerId: z.enum(PROVIDER_IDS).optional(),
  catalogModelId: z.string().trim().min(1).max(200).optional(),
  usage: z
    .object({
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
      totalTokens: z.number().int().nonnegative(),
    })
    .optional(),
  pricingStatus: z.enum(["estimated", "unpriced", "partial"]).optional(),
  pricingVersion: z.string().trim().min(1).max(120).optional(),
  estimatedCostUsd: z.number().finite().nonnegative().optional(),
  unpricedTokens: z.number().int().nonnegative().optional(),
  billedCostUsd: z.number().finite().nonnegative().optional(),
});

export type ChatSubagentAccounting = z.infer<typeof ChatSubagentAccountingSchema>;

const handoffItems = (max: number) =>
  z.array(z.string().max(TYPED_HANDOFF_LIMITS.itemChars)).max(max);

export const TypedHandoffContractSchema = z.object({
  goal: z.string().max(TYPED_HANDOFF_LIMITS.goal),
  findings: handoffItems(TYPED_HANDOFF_LIMITS.findings),
  verifiedFacts: handoffItems(TYPED_HANDOFF_LIMITS.verifiedFacts),
  openQuestions: handoffItems(TYPED_HANDOFF_LIMITS.openQuestions),
  artifacts: handoffItems(TYPED_HANDOFF_LIMITS.artifacts),
  citations: handoffItems(TYPED_HANDOFF_LIMITS.citations),
  confidence: z.enum(["high", "medium", "low"]),
  nextOwner: z.string().max(TYPED_HANDOFF_LIMITS.nextOwner),
});

const ChatSwarmStateSchema = z.object({
  swarmId: z.string().min(1).max(120),
  goal: z.string().max(1_200),
  phase: z.enum([
    "planning",
    "spawning",
    "deliberating",
    "handoffs",
    "verifying",
    "synthesizing",
    "completed",
    "failed",
    "cancelled",
  ]),
  planningFallback: z.boolean().optional(),
  delegatedContext: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(40_000) }))
    .max(10)
    .optional(),
  toolsAvailable: z.boolean().optional(),
  agents: z
    .array(
      z.object({
        ...ChatSubagentAccountingSchema.shape,
        id: z.string().min(1).max(120),
        name: z.string().max(120),
        role: z.string().max(120),
        objective: z.string().max(2_000),
        doNotCover: z.array(z.string().max(200)).max(6).optional(),
        parentAgentId: z.string().min(1).max(120).optional(),
        handoffFrom: z.array(z.string().max(120)).max(CHAT_SWARM_LIMITS.handoffFrom).optional(),
        scratchFiles: z.array(z.string().max(160)).max(8).optional(),
        archetype: z.enum(CHAT_AGENT_ARCHETYPES).optional(),
        allowedCapabilities: z
          .array(z.enum(["workspace_files", "connectors"]))
          .max(4)
          .optional(),
        decisionAxis: ChatSwarmDecisionAxisSchema.nullable().optional(),
        delegatedInstruction: z.string().max(4_000).optional(),
        status: z.enum([
          "queued",
          "running",
          "waiting_approval",
          "idle",
          "closed",
          "aborted",
          "completed",
          "released",
          "failed",
          "timed_out",
          "cancelled",
        ]),
        currentAction: z.string().max(200).optional(),
        startedAt: z.number().nonnegative().finite().optional(),
        specialistResult: ChatSwarmSpecialistResultSchema.optional(),
        reviewStatus: z.enum(["pending", "completed", "failed", "not_required"]).optional(),
        recoveryStatus: z.enum(["primary_model", "transient_retry"]).optional(),
        toolSummary: z
          .object({
            calls: z.number().int().min(0).max(100),
            grounded: z.number().int().min(0).max(100),
            partialEvidence: z.boolean(),
          })
          .optional(),
        summary: z.string().max(4_000).optional(),
        releaseReason: z.string().max(400).optional(),
        durationMs: z.number().nonnegative().finite().optional(),
        contextManifest: SubagentContextManifestSchema.optional(),
        effectiveAccess: SubagentEffectiveAccessSchema.optional(),
        steeringReceipts: z.array(SubagentSteeringReceiptSchema).max(50).optional(),
        attempts: z.array(SubagentAttemptRecordSchema).max(30).optional(),
      })
    )
    .max(CHAT_SWARM_LIMITS.agents),
  messages: z
    .array(
      z.object({
        id: z.string().min(1).max(120),
        from: z.string().max(120),
        to: z.string().max(120),
        round: z.number().int().min(1).max(50),
        content: z.string().max(1_000),
        kind: z
          .enum([
            "update",
            "verification",
            "followup",
            "handoff",
            "reconciliation",
            "decision",
            "finding",
            "blocker",
            "artifact",
            "question",
          ])
          .optional(),
        status: z.enum(["sent", "completed", "failed"]).optional(),
        handoffContracts: z
          .array(TypedHandoffContractSchema)
          .max(CHAT_SWARM_LIMITS.handoffFrom)
          .optional(),
      })
    )
    .max(CHAT_SWARM_LIMITS.messages),
  toolEvents: z
    .array(
      z.object({
        id: z.string().min(1).max(140),
        agentId: z.string().max(120),
        toolName: z.string().max(80),
        status: z.enum(["running", "completed", "failed"]),
        summary: z.string().max(240),
        durationMs: z.number().nonnegative().finite().optional(),
        target: z.string().max(120).optional(),
        input: z.string().max(400).optional(),
        output: z.string().max(800).optional(),
      })
    )
    .max(CHAT_SWARM_LIMITS.toolEvents),
  digest: z
    .object({
      agreedDecisions: z
        .array(z.object({ topic: z.string().max(100), decision: z.string().max(300) }))
        .max(6),
      agentTakeaways: z
        .array(
          z.object({
            title: z.string().max(120),
            archetype: z.enum(CHAT_AGENT_ARCHETYPES).optional(),
            decisionAxis: z.string().max(120).optional(),
            confidence: z.enum(["high", "medium", "low"]).optional(),
            takeaway: z.string().max(400),
          })
        )
        .max(CHAT_SWARM_LIMITS.agents),
      unresolvedCaveats: z.array(z.string().max(300)).max(6),
    })
    .optional(),
});

export const TokenUsageSchema = z.object({
  inputTokens: z.number().int().nonnegative().optional(),
  outputTokens: z.number().int().nonnegative().optional(),
  totalTokens: z.number().int().nonnegative().optional(),
  cachedTokens: z.number().int().nonnegative().optional(),
});

export type TokenUsage = z.infer<typeof TokenUsageSchema>;

export const ChatExecutionTraceSchema = z.object({
  durationMs: z.number().int().nonnegative().optional(),
  toolCallsCount: z.number().int().nonnegative().optional(),
  stepsCount: z.number().int().nonnegative().optional(),
  modelCallsCount: z.number().int().nonnegative().optional(),
});

/**
 * One step behind an answer: a stretch of thinking, a tool call, an agent's progress, or a message
 * the user sent while Sara was working.
 */
export const ChatActivitySchema = z.object({
  id: z.string().min(1).max(CHAT_ACTIVITY_LIMITS.id),
  kind: z.enum(["wait", "agent", "tool", "thought", "note"]),
  summary: z.string().min(1).max(CHAT_ACTIVITY_LIMITS.summary),
  phase: z.string().max(CHAT_ACTIVITY_LIMITS.phase).optional(),
  status: z.enum(["active", "completed", "failed"]).optional(),
  toolName: z.string().max(CHAT_ACTIVITY_LIMITS.toolName).optional(),
  target: z.string().max(CHAT_ACTIVITY_LIMITS.target).optional(),
  input: z.string().max(CHAT_ACTIVITY_LIMITS.input).optional(),
  output: z.string().max(CHAT_ACTIVITY_LIMITS.output).optional(),
  text: z.string().max(CHAT_ACTIVITY_LIMITS.thoughtText).optional(),
  textOffset: z.number().int().nonnegative().optional(),
  startedAtMs: z.number().int().nonnegative().optional(),
  durationMs: z.number().nonnegative().finite().optional(),
});

export type ChatActivity = z.infer<typeof ChatActivitySchema>;

export const ConversationMessageMetadataSchema = z.object({
  thinkingTime: z.string().max(100).optional(),
  thoughtDetails: z.array(z.string().max(2_000)).max(30).optional(),
  taskPlan: z
    .array(
      z.object({
        id: z.string().min(1).max(32),
        title: z.string().trim().min(3).max(80),
        status: z.enum(["pending", "in_progress", "completed"]),
      })
    )
    .min(2)
    .max(8)
    .optional(),
  stepTitle: z.string().max(200).optional(),
  stepDescription: z.string().max(2_000).optional(),
  actionChips: z.array(z.string().max(100)).max(8).optional(),
  attachments: z
    .array(
      z.object({
        id: z.string().max(100).optional(),
        name: z.string().min(1).max(500),
        size: z.number().int().nonnegative(),
        type: z.string().max(200).optional(),
        mimeType: z.string().max(100).optional(),
        storagePath: z.string().min(1).max(500).optional(),
        documentHash: z.string().min(1).max(200).optional(),
      })
    )
    .max(20)
    .optional(),
  modelUsed: z.string().max(200).optional(),
  providerUsed: z.string().max(100).optional(),
  usage: TokenUsageSchema.optional(),
  executionTrace: ChatExecutionTraceSchema.optional(),
  activities: z.array(ChatActivitySchema).max(CHAT_ACTIVITY_LIMITS.activities).optional(),
  swarmState: ChatSwarmStateSchema.optional(),
  teachingPractice: TeachingPracticeMetadataSchema.optional(),
  flashcards: FlashcardsMetadataSchema.optional(),
  coding: CodingChallengeMetadataSchema.optional(),
  notes: SessionNotesMetadataSchema.optional(),
  draw: DrawingPadMetadataSchema.optional(),
  side: SideChatMetadataSchema.optional(),
  debug: DebugLabMetadataSchema.optional(),
  teachback: TeachbackMetadataSchema.optional(),
  sql: SqlLabMetadataSchema.optional(),
  workspacePanel: WorkspacePanelPayloadSchema.optional(),
  goal: GoalStateSchema.optional(),
  sources: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(500),
        url: z.string().max(2_048).optional(),
        snippet: z.string().max(500).optional(),
      })
    )
    .max(24)
    .optional(),
});

export const AppendConversationMessageRequestSchema = z.object({
  id: z.string().trim().min(1).max(100).optional(),
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(MAX_CHAT_MESSAGE_CHARS),
  status: z.enum(["complete", "interrupted"]).default("complete"),
  metadata: ConversationMessageMetadataSchema.optional(),
});

export const UpdateConversationMessageAttachmentsRequestSchema = z.object({
  attachments: ConversationMessageMetadataSchema.shape.attachments.unwrap(),
});

export const ArtifactRequestSchema = z.object({
  title: z.string().trim().min(1).max(300),
  category: z.enum(["Code", "Documents"]),
  content: z.string().max(200_000),
  language: z.string().max(100).optional(),
  modelUsed: z.string().max(200).optional(),
  isShared: z.boolean().optional().default(false),
  isFavorite: z.boolean().optional(),
  collection: z.string().trim().min(1).max(80).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(12).optional(),
});

export const ArtifactOrganizationRequestSchema = z
  .object({
    isFavorite: z.boolean().optional(),
    collection: z.string().trim().min(1).max(80).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(32)).max(12).optional(),
  })
  .refine(
    (organization) =>
      organization.isFavorite !== undefined ||
      organization.collection !== undefined ||
      organization.tags !== undefined,
    { message: "Provide at least one organization field." }
  );

export const ImportArtifactsRequestSchema = z.object({
  artifacts: z
    .array(
      ArtifactRequestSchema.extend({
        legacyId: z.string().min(1).max(200),
        createdAt: z.number().int().nonnegative(),
        updatedAt: z.number().int().nonnegative(),
      })
    )
    .max(500),
});
export const SetArtifactSharingRequestSchema = z.object({ isShared: z.boolean() });

const PROJECT_IMAGE_MAX_BYTES = 10_000_000;
const PROJECT_IMAGE_MAX_BASE64_CHARS = Math.ceil(PROJECT_IMAGE_MAX_BYTES / 3) * 4;
export const PROJECTS_PAYLOAD_MAX_BYTES = 20_000_000;
export const PROJECTS_COLLECTION_MAX_ITEMS = 1_000;
/** All text that a project holds itself. Files with an ID are in the document store instead. */
export const MAX_PROJECT_FILE_TEXT_CHARS = 120_000;

const ProjectFileSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(500),
  size: z.number().int().nonnegative(),
  type: z.string().max(200).optional(),
  mimeType: z.string().max(200).optional(),
  uploadedAt: z.number().int().nonnegative(),
  content: z.string().max(MAX_PROJECT_FILE_TEXT_CHARS).optional(),
  documentHash: z.string().min(1).max(200).optional(),
  pageCount: z.number().int().positive().optional(),
  base64Data: z
    .string()
    .min(1)
    .max(PROJECT_IMAGE_MAX_BASE64_CHARS)
    .regex(/^[A-Za-z0-9+/]*={0,2}$/, "Project images must use base64 encoding.")
    .optional(),
});

const ProjectSessionMessageSchema = z.object({
  id: z.string().min(1).max(200),
  role: z.enum(["user", "assistant"]),
  content: z.string().max(MAX_CHAT_MESSAGE_CHARS),
  timestamp: z.string().max(100),
  thinkingTime: z.string().max(30).optional(),
  generationStatus: z.enum(["stopped", "error"]).optional(),
  actionChips: z.array(z.string().max(100)).max(8).optional(),
  attachments: z
    .array(
      z.object({
        id: z.string().max(200).optional(),
        name: z.string().min(1).max(500),
        size: z.number().int().nonnegative(),
        type: z.string().max(200).optional(),
        documentHash: z.string().min(1).max(200).optional(),
      })
    )
    .max(50)
    .optional(),
  retryPayload: z
    .object({
      prompt: z.string().max(MAX_CHAT_MESSAGE_CHARS),
      model: z.string().min(1).max(120),
      effort: z.enum(["Low", "Medium", "High", "Extra", "Max"]),
      attachments: z.array(z.never()).max(0),
    })
    .optional(),
});

const ProjectSessionSchema = z.object({
  id: z.string().min(1).max(200),
  projectId: z.string().min(1).max(200),
  title: z.string().max(300),
  modelId: z.string().min(1).max(120).optional(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  messages: z.array(ProjectSessionMessageSchema).max(500),
});

const CalendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD format.")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    if (year === undefined || month === undefined || day === undefined) return false;
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  }, "Date must be a real calendar date.");

export const ProjectTaskSchema = z.object({
  id: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2_000).optional(),
  status: z.enum(["planned", "in_progress", "complete", "delayed"]),
  estimatedDays: z.number().int().min(1).max(365),
  delayDays: z.number().int().min(0).max(365).default(0),
});

export const ProjectSnapshotSchema = z
  .object({
    id: z.string().min(1).max(200),
    name: z.string().trim().min(1).max(200),
    description: z.string().max(4_000).optional(),
    customInstructions: z.string().max(20_000).optional(),
    files: z.array(ProjectFileSchema).max(100).optional(),
    sessions: z.array(ProjectSessionSchema).max(1_000).optional(),
    startDate: CalendarDateSchema.optional(),
    tasks: z.array(ProjectTaskSchema).max(200).optional(),
    colorTag: z.enum(["stone", "terracotta", "indigo", "emerald", "amber", "rose"]),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
    sessionCount: z.number().int().nonnegative().max(1_000),
    isPinned: z.boolean().optional(),
  })
  .superRefine((project, context) => {
    const fileTextLength = (project.files || []).reduce(
      (total, file) => total + (file.content?.length || 0),
      0
    );
    const messages = (project.sessions || []).flatMap((session) => session.messages);
    const messageTextLength = messages.reduce(
      (total, message) => total + message.content.length,
      0
    );
    if (fileTextLength > MAX_PROJECT_FILE_TEXT_CHARS) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Project file text exceeds the 120 KB limit.",
        path: ["files"],
      });
    }
    if (messages.length > 10_000 || messageTextLength > 8_000_000) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Project session history exceeds its storage limit.",
        path: ["sessions"],
      });
    }
    if ((project.sessions || []).some((session) => session.projectId !== project.id)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Every session must belong to this project.",
        path: ["sessions"],
      });
    }
    const taskIds = (project.tasks || []).map((task) => task.id);
    if (new Set(taskIds).size !== taskIds.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Project task IDs must be unique within a project.",
        path: ["tasks"],
      });
    }
    (project.files || []).forEach((file, index) => {
      if (!file.base64Data) return;
      const mimeType = file.mimeType || file.type || "";
      if (!/^image\/(png|jpe?g|webp|gif)$/i.test(mimeType)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Project image data requires a supported image MIME type.",
          path: ["files", index, "mimeType"],
        });
      }
      if (file.size > PROJECT_IMAGE_MAX_BYTES) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Project images must be 10 MB or smaller.",
          path: ["files", index, "size"],
        });
      }
    });
  });

export const ProjectsCollectionSchema = z
  .object({ projects: z.array(ProjectSnapshotSchema).max(PROJECTS_COLLECTION_MAX_ITEMS) })
  .superRefine((input, context) => {
    const ids = input.projects.map((project) => project.id);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Project IDs must be unique within an import.",
        path: ["projects"],
      });
    }
    const encodedBytes = new TextEncoder().encode(JSON.stringify(input.projects)).byteLength;
    if (encodedBytes > PROJECTS_PAYLOAD_MAX_BYTES) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Project data exceeds the 20 MB limit when encoded as UTF-8.",
        path: ["projects"],
      });
    }
  });

export const ReplaceProjectsRequestSchema = ProjectsCollectionSchema;
export const ImportProjectsRequestSchema = ProjectsCollectionSchema;

export const ProviderCredentialRequestSchema = z.object({
  provider: z.enum(PROVIDER_IDS),
  apiKey: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .regex(
      /^[\x21-\x7E]+$/,
      "API key must contain only visible ASCII characters without control characters or whitespace."
    ),
  /** Omit to keep the saved endpoint; `""` or `null` clears it back to the provider default. */
  baseUrl: z
    .string()
    .trim()
    .max(2048)
    .regex(/^[\x20-\x7E]*$/, "Base URL must not contain newlines or control characters.")
    .nullable()
    .optional(),
});

const ConnectorSecretSchema = z
  .string()
  .trim()
  .min(1)
  .max(4096)
  .regex(/^[\x21-\x7E]+$/, "Keys and tokens must contain only visible ASCII characters.");

export const WebSearchConnectorRequestSchema = z.object({
  service: z.enum(WEB_SEARCH_SERVICE_IDS),
  apiKey: ConnectorSecretSchema,
});

export const McpServerRequestSchema = z.object({
  /** Short label; it becomes part of each tool's name (`mcp_<name>_<tool>`). */
  name: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[A-Za-z0-9][A-Za-z0-9 _-]*$/, "Use letters, numbers, spaces, - or _."),
  url: z.string().trim().url().max(2048),
  /** Omit for servers that need no token. */
  bearerToken: ConnectorSecretSchema.optional(),
  catalogId: z.string().trim().max(64).optional(),
});

/** Starts OAuth sign-in to an MCP server; `redirectUri` must be this app's own origin. */
export const McpOAuthStartRequestSchema = McpServerRequestSchema.omit({ bearerToken: true }).extend(
  {
    redirectUri: z.string().trim().url().max(2048),
    /** The user's own OAuth app, for servers without dynamic client registration. */
    clientId: z.string().trim().min(1).max(512).optional(),
    clientSecret: ConnectorSecretSchema.optional(),
  }
);

export const McpOAuthCompleteRequestSchema = z.object({
  code: z.string().trim().min(1).max(4096),
  state: z.string().trim().min(1).max(8192),
});

const McpToolNameSchema = z.string().min(1).max(MAX_MCP_TOOL_NAME_LENGTH);
/** More than Sara takes from any server. */
const MAX_REVIEWED_TOOLS = 1_000;

/** What the user decided about a server's tools, with the exact definitions they have seen. */
export const McpServerReviewRequestSchema = z.object({
  tools: z
    .record(McpToolNameSchema, z.string().regex(/^[\w-]{43}$/))
    .refine((tools) => Object.keys(tools).length <= MAX_REVIEWED_TOOLS, "Too many tools."),
  off: z.array(McpToolNameSchema).max(MAX_REVIEWED_TOOLS),
  isInScheduledTasks: z.boolean(),
});

export const InstalledPluginsRequestSchema = z.object({
  pluginIds: z
    .array(z.string().trim().min(1).max(64))
    .max(MAX_INSTALLED_PLUGINS)
    .refine((ids) => new Set(ids).size === ids.length, "Plugin IDs must be unique."),
});

/** Starts a provider's OAuth PKCE sign-in; the redirect must be this app's Providers return URL. */
export const ProviderOAuthStartRequestSchema = z.object({
  redirectUri: z.string().trim().url().max(2048),
});

/** Finishes a provider's OAuth PKCE sign-in with the code and the sealed state it returned. */
export const ProviderOAuthCompleteRequestSchema = z.object({
  code: z.string().trim().min(1).max(4096),
  state: z.string().trim().min(1).max(8192),
});

export const ProviderEndpointRequestSchema = z.object({
  provider: z.enum(PROVIDER_IDS),
  /** Required to move a saved key to a new endpoint; must match the saved key. */
  apiKey: z
    .string()
    .trim()
    .max(4096)
    .regex(/^[\x21-\x7E]*$/, "API key must contain only visible ASCII characters.")
    .optional(),
  /** `""` clears the saved endpoint so the provider's catalog default applies. */
  baseUrl: z
    .string()
    .trim()
    .max(2048)
    .regex(/^[\x20-\x7E]*$/, "Base URL must not contain newlines or control characters."),
});

const ScheduledRecurrenceSchema = z.object({
  frequency: z.enum(["daily", "weekdays", "weekly", "monthly"]),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  timezone: z.string().min(1).max(100),
  dayOfWeek: z.number().int().min(0).max(6).optional(),
  dayOfMonth: z.number().int().min(1).max(31).optional(),
});

export const ScheduledTaskInputSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    prompt: z.string().trim().min(1).max(40_000),
    icon: z.string().max(32).default("⏱️"),
    ...ScheduledRecurrenceSchema.shape,
    isActive: z.boolean().default(true),
    model: z.string().trim().min(1).max(120),
    effort: z.enum(["Low", "Medium", "High"]).default("Medium"),
    notifications: z.enum(["Important updates", "Failed runs only"]).default("Important updates"),
    startInNewChat: z.boolean().default(false),
    conversationId: z.string().trim().min(1).max(200).nullable().optional(),
    apiKey: z
      .string()
      .trim()
      .max(4096)
      .regex(
        /^[\x21-\x7E]+$/,
        "API key must contain only visible ASCII characters without control characters or whitespace."
      )
      .optional(),
    /** Required with `model: "custom-model"`: the provider's own model id and its provider. */
    customModel: z.string().trim().min(1).max(200).optional(),
    customProvider: z.enum(PROVIDER_IDS).optional(),
    /** Optional saved custom multi-step workflow to execute instead of a single LLM prompt. */
    customWorkflowId: z.string().trim().min(1).max(120).nullable().optional(),
    customWorkflowTarget: z.string().trim().max(2_000).nullable().optional(),
  })
  .superRefine((task, context) => {
    if (task.model === "custom-model" && (!task.customModel || !task.customProvider)) {
      context.addIssue({
        code: "custom",
        message: "Custom model tasks need both a model ID and a provider.",
        path: ["customModel"],
      });
    }
    if (task.frequency === "weekly" && task.dayOfWeek === undefined) {
      context.addIssue({
        code: "custom",
        message: "A weekday is required for weekly tasks.",
        path: ["dayOfWeek"],
      });
    }
    if (task.frequency !== "weekly" && task.dayOfWeek !== undefined) {
      context.addIssue({
        code: "custom",
        message: "A weekday is only valid for weekly tasks.",
        path: ["dayOfWeek"],
      });
    }
    if (task.frequency === "monthly" && task.dayOfMonth === undefined) {
      context.addIssue({
        code: "custom",
        message: "A day of month is required for monthly tasks.",
        path: ["dayOfMonth"],
      });
    }
    if (task.frequency !== "monthly" && task.dayOfMonth !== undefined) {
      context.addIssue({
        code: "custom",
        message: "A day of month is only valid for monthly tasks.",
        path: ["dayOfMonth"],
      });
    }
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: task.timezone });
    } catch {
      context.addIssue({
        code: "custom",
        message: "Timezone must be a valid IANA timezone.",
        path: ["timezone"],
      });
    }
  });

export const UpdateScheduledTaskRequestSchema = ScheduledTaskInputSchema;

export const ImportScheduledTasksRequestSchema = z
  .object({
    tasks: z
      .array(
        ScheduledTaskInputSchema.extend({
          legacyId: z.string().trim().min(1).max(200),
          createdAt: z.number().int().nonnegative(),
          legacyFrequency: z.enum(["daily", "weekdays", "weekly", "custom"]).optional(),
        })
      )
      .max(500),
  })
  .superRefine((request, context) => {
    if (JSON.stringify(request).length > 5_000_000) {
      context.addIssue({
        code: "custom",
        message: "Scheduled task import exceeds the 5 MB limit.",
        path: ["tasks"],
      });
    }
    const legacyIds = request.tasks.map((task) => task.legacyId);
    if (new Set(legacyIds).size !== legacyIds.length) {
      context.addIssue({
        code: "custom",
        message: "Legacy task IDs must be unique within an import.",
        path: ["tasks"],
      });
    }
  });

export const ScheduledTaskSchema = ScheduledTaskInputSchema.extend({
  id: z.string().uuid(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  lastRunAt: z.number().int().nonnegative().nullable(),
  nextRunAt: z.number().int().nonnegative().nullable(),
});

export const ScheduledTaskRunSchema = z.object({
  id: z.string().uuid(),
  taskId: z.string().uuid(),
  trigger: z.enum(["scheduled", "manual"]),
  status: z.enum(["queued", "running", "succeeded", "failed"]),
  scheduledFor: z.number().int().nonnegative().nullable(),
  createdAt: z.number().int().nonnegative(),
  startedAt: z.number().int().nonnegative().nullable(),
  finishedAt: z.number().int().nonnegative().nullable(),
  output: z.string().max(100_000).nullable(),
  error: z.string().max(4_000).nullable(),
  modelUsed: z.string().nullable(),
  providerUsed: z.string().nullable(),
  conversationId: z.string().uuid().nullable(),
});

export type PhotoInput = z.infer<typeof PhotoInputSchema>;
export type ReadReceiptsRequest = z.infer<typeof ReadReceiptsRequestSchema>;
export type ReceiptRowInput = z.infer<typeof ReceiptRowInputSchema>;
export type CheckDuplicatesRequest = z.infer<typeof CheckDuplicatesRequestSchema>;
export type ParsePdfChaptersRequest = z.infer<typeof ParsePdfChaptersRequestSchema>;
export type ChatMessage = z.infer<typeof ChatMessageSchema>;
export type ChatRequest = z.infer<typeof ChatRequestSchema>;
export const IndexChapterDocumentPageSchema = z
  .object({
    pageNumber: z.number().int().positive(),
    text: z.string().trim().min(1).max(25_000),
    headingPath: z.string().trim().min(1).max(300).optional(),
  })
  .strict();

export const IndexChapterDocumentChapterSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    startPage: z.number().int().positive(),
    endPage: z.number().int().positive(),
  })
  .strict()
  .refine((chapter) => chapter.startPage <= chapter.endPage, {
    message: "Chapter page range is reversed.",
    path: ["endPage"],
  });

export const StoreDocumentTextRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(500),
    /** Pages start with a `--- Page N ---` line. */
    content: z.string().trim().min(1).max(MAX_DOCUMENT_TEXT_CHARS),
  })
  .strict();

export const IndexChapterDocumentRequestSchema = z
  .object({
    documentTitle: z.string().trim().min(1).max(300),
    pages: z.array(IndexChapterDocumentPageSchema).min(1).max(1_000),
    chapters: z.array(IndexChapterDocumentChapterSchema).max(200).optional(),
  })
  .strict();

export const ChapterDocumentIndexStatusSchema = z
  .object({
    documentId: z.string().min(1).max(200),
    indexed: z.boolean(),
    chunkCount: z.number().int().nonnegative(),
    hasEmbeddings: z.boolean(),
    mode: z.enum(["hybrid", "lexical", "none"]),
    updatedAt: z.number().int().nonnegative().nullable(),
  })
  .strict();

export type StoreDocumentTextRequest = z.infer<typeof StoreDocumentTextRequestSchema>;
export type IndexChapterDocumentPage = z.infer<typeof IndexChapterDocumentPageSchema>;
export type IndexChapterDocumentChapter = z.infer<typeof IndexChapterDocumentChapterSchema>;
export type IndexChapterDocumentRequest = z.infer<typeof IndexChapterDocumentRequestSchema>;
export type ChapterDocumentIndexStatus = z.infer<typeof ChapterDocumentIndexStatusSchema>;

export type ChapterChatRequest = z.infer<typeof ChapterChatRequestSchema>;
export type WorkspaceRulesRequest = z.infer<typeof WorkspaceRulesRequestSchema>;
export type ApplySubagentPatchRequest = z.infer<typeof ApplySubagentPatchRequestSchema>;
export type RejectSubagentPatchRequest = z.infer<typeof RejectSubagentPatchRequestSchema>;
export type VerifySubagentPatchRequest = z.infer<typeof VerifySubagentPatchRequestSchema>;
export type CommentSubagentPatchRequest = z.infer<typeof CommentSubagentPatchRequestSchema>;
export type RequestSubagentPatchRevisionRequest = z.infer<
  typeof RequestSubagentPatchRevisionRequestSchema
>;
export type SubagentPatchVersion = z.infer<typeof SubagentPatchVersionSchema>;
export type SubagentPatchRevisionRequest = z.infer<typeof SubagentPatchRevisionRequestSchema>;
export type RollbackSubagentPatchRequest = z.infer<typeof RollbackSubagentPatchRequestSchema>;
export type SubagentPatchCommandRun = z.infer<typeof SubagentPatchCommandRunSchema>;
export type SubagentPatchFileEntry = z.infer<typeof SubagentPatchFileSchema>;
export type SubagentPatchVerificationRecord = z.infer<typeof SubagentPatchVerificationSchema>;
export type SubagentPatchComment = z.infer<typeof SubagentPatchCommentSchema>;
export type SubagentPatchPreviewRecord = z.infer<typeof SubagentPatchPreviewSchema>;
export type ChatPreferences = z.infer<typeof ChatPreferencesSchema>;
export type UserProfile = z.infer<typeof UserProfileSchema>;
export type UpdateUserProfileRequest = z.infer<typeof UpdateUserProfileRequestSchema>;
export type UpdateChatPreferencesRequest = z.infer<typeof UpdateChatPreferencesRequestSchema>;
export type CreateConversationRequest = z.infer<typeof CreateConversationRequestSchema>;
export type UpdateConversationRequest = z.infer<typeof UpdateConversationRequestSchema>;
export type BranchSubagentRequest = z.infer<typeof BranchSubagentRequestSchema>;
export type ForkConversationRequest = z.infer<typeof ForkConversationRequestSchema>;
export type SubagentContextManifest = z.infer<typeof SubagentContextManifestSchema>;
export type SubagentEffectiveAccess = z.infer<typeof SubagentEffectiveAccessSchema>;
export type SubagentSteeringReceipt = z.infer<typeof SubagentSteeringReceiptSchema>;
export type SubagentAttemptRecord = z.infer<typeof SubagentAttemptRecordSchema>;
export type SubagentRunMetadata = z.infer<typeof SubagentRunMetadataSchema>;
export type WorkspaceSessionFilter = z.infer<typeof WorkspaceSessionFilterSchema>;
export type WorkspaceChildSession = z.infer<typeof WorkspaceChildSessionSchema>;
export type WorkspaceApprovalSpend = z.infer<typeof WorkspaceApprovalSpendSchema>;
export type WorkspaceApprovalItem = z.infer<typeof WorkspaceApprovalItemSchema>;
export type WorkspaceSpendBounds = z.infer<typeof WorkspaceSpendBoundsSchema>;
export type WorkspaceSpendEntry = z.infer<typeof WorkspaceSpendEntrySchema>;
export type WorkspaceSpendDashboard = z.infer<typeof WorkspaceSpendDashboardSchema>;
export type TeamPresetMemberType = (typeof TEAM_PRESET_MEMBER_TYPES)[number];
export type TeamPresetMember = z.infer<typeof TeamPresetMemberSchema>;
export type TeamPreset = z.infer<typeof TeamPresetSchema>;
export type CreateTeamPresetRequest = z.infer<typeof CreateTeamPresetRequestSchema>;
export type UpdateTeamPresetRequest = z.infer<typeof UpdateTeamPresetRequestSchema>;
export type SelectiveRerunRequest = z.infer<typeof SelectiveRerunRequestSchema>;
export type SelectiveRerunMemberResult = z.infer<typeof SelectiveRerunMemberResultSchema>;
export type SelectiveRerunResponse = z.infer<typeof SelectiveRerunResponseSchema>;
export type ConversationSearchQuery = z.infer<typeof ConversationSearchQuerySchema>;

export interface ConversationSearchHit {
  conversationId: string;
  title: string;
  isPinned: boolean;
  isArchived: boolean;
  updatedAt: number;
  matchType: "title" | "message";
  messageId?: string;
  messageRole?: "user" | "assistant";
  snippet: string;
}
export type AppendConversationMessageRequest = z.infer<
  typeof AppendConversationMessageRequestSchema
>;
export type UpdateConversationMessageAttachmentsRequest = z.infer<
  typeof UpdateConversationMessageAttachmentsRequestSchema
>;
export type ArtifactRequest = z.infer<typeof ArtifactRequestSchema>;
export type ArtifactOrganizationRequest = z.infer<typeof ArtifactOrganizationRequestSchema>;
export type ImportArtifactsRequest = z.infer<typeof ImportArtifactsRequestSchema>;
export type ProjectSnapshot = z.infer<typeof ProjectSnapshotSchema>;
export type ProjectTask = z.infer<typeof ProjectTaskSchema>;
export type ReplaceProjectsRequest = z.infer<typeof ReplaceProjectsRequestSchema>;
export type ImportProjectsRequest = z.infer<typeof ImportProjectsRequestSchema>;
export type ProviderCredentialRequest = z.infer<typeof ProviderCredentialRequestSchema>;
export type ProviderEndpointRequest = z.infer<typeof ProviderEndpointRequestSchema>;
export type ProviderOAuthStartRequest = z.infer<typeof ProviderOAuthStartRequestSchema>;
export type ProviderOAuthCompleteRequest = z.infer<typeof ProviderOAuthCompleteRequestSchema>;
export type WebSearchConnectorRequest = z.infer<typeof WebSearchConnectorRequestSchema>;
export type McpServerRequest = z.infer<typeof McpServerRequestSchema>;
export type McpServerReviewRequest = z.infer<typeof McpServerReviewRequestSchema>;
export type McpOAuthStartRequest = z.infer<typeof McpOAuthStartRequestSchema>;
export type McpOAuthCompleteRequest = z.infer<typeof McpOAuthCompleteRequestSchema>;
export type InstalledPluginsRequest = z.infer<typeof InstalledPluginsRequestSchema>;
export type ScheduledTaskInput = z.infer<typeof ScheduledTaskInputSchema>;
export type UpdateScheduledTaskRequest = z.infer<typeof UpdateScheduledTaskRequestSchema>;
export type ImportScheduledTasksRequest = z.infer<typeof ImportScheduledTasksRequestSchema>;
export type ScheduledTaskRecord = z.infer<typeof ScheduledTaskSchema>;
export type ScheduledTaskRunRecord = z.infer<typeof ScheduledTaskRunSchema>;
