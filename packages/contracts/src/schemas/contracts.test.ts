import test from "node:test";
import assert from "node:assert/strict";
import {
  PhotoInputSchema,
  ReadReceiptsRequestSchema,
  ReceiptRowInputSchema,
  CheckDuplicatesRequestSchema,
  ParsePdfChaptersRequestSchema,
  ChatMessageSchema,
  ChatRequestSchema,
  ChapterChatRequestSchema,
  WorkspaceRulesRequestSchema,
  ChatPreferencesSchema,
  UpdateChatPreferencesRequestSchema,
  MAX_CUSTOM_INSTRUCTIONS_LENGTH,
  CreateConversationRequestSchema,
  UpdateConversationRequestSchema,
  BranchSubagentRequestSchema,
  SubagentRunMetadataSchema,
  WorkspaceChildSessionSchema,
  WorkspaceApprovalItemSchema,
  WorkspaceSpendDashboardSchema,
  ForkConversationRequestSchema,
  ConversationSearchQuerySchema,
  ArtifactRequestSchema,
  ArtifactOrganizationRequestSchema,
  ProjectSnapshotSchema,
  ProviderCredentialRequestSchema,
  ProviderEndpointRequestSchema,
  ScheduledTaskInputSchema,
  FeedbackSubmissionRequestSchema,
  AppendConversationMessageRequestSchema,
  TeamPresetSchema,
  CreateTeamPresetRequestSchema,
  UpdateTeamPresetRequestSchema,
  SelectiveRerunRequestSchema,
} from "./index.js";

test("PhotoInputSchema & ReadReceiptsRequestSchema: validates photo inputs and batch byte limits", () => {
  // Requires either base64Data or storagePath
  const invalidEmpty = PhotoInputSchema.safeParse({
    globalIndex: 1,
    totalPhotos: 1,
    mimeType: "image/jpeg",
  });
  assert.equal(invalidEmpty.success, false);

  // Valid with base64Data
  const validBase64 = PhotoInputSchema.safeParse({
    globalIndex: 1,
    totalPhotos: 1,
    mimeType: "image/png",
    base64Data: "aGVsbG8=",
  });
  assert.equal(validBase64.success, true);

  // Valid with storagePath
  const validPath = PhotoInputSchema.safeParse({
    globalIndex: 1,
    totalPhotos: 1,
    storagePath: "receipts/user-1/photo.jpg",
  });
  assert.equal(validPath.success, true);

  // Rejects invalid MIME type
  const badMime = PhotoInputSchema.safeParse({
    globalIndex: 1,
    totalPhotos: 1,
    mimeType: "application/pdf",
    base64Data: "abc",
  });
  assert.equal(badMime.success, false);

  // ReadReceiptsRequestSchema: rejects empty photos array
  const emptyBatch = ReadReceiptsRequestSchema.safeParse({
    photos: [],
    model: "gemini-3.8-flash",
  });
  assert.equal(emptyBatch.success, false);

  // ReadReceiptsRequestSchema: accepts valid payload
  const validBatch = ReadReceiptsRequestSchema.safeParse({
    photos: [
      {
        globalIndex: 1,
        totalPhotos: 1,
        base64Data: "aGVsbG8=",
      },
    ],
    model: "gemini-3.8-flash",
  });
  assert.equal(validBatch.success, true);
});

test("ParsePdfChaptersRequestSchema: enforces XOR between base64Data and storagePath", () => {
  // Both empty rejected
  const neither = ParsePdfChaptersRequestSchema.safeParse({
    base64Data: "",
    model: "gemini-3.8-flash",
  });
  assert.equal(neither.success, false);

  // Both provided rejected
  const both = ParsePdfChaptersRequestSchema.safeParse({
    base64Data: "SGVsbG8=",
    storagePath: "docs/ch1.pdf",
    model: "gemini-3.8-flash",
  });
  assert.equal(both.success, false);

  // Exactly one provided accepted
  const one = ParsePdfChaptersRequestSchema.safeParse({
    base64Data: "SGVsbG8=",
    model: "gemini-3.8-flash",
  });
  assert.equal(one.success, true);
  if (one.success) {
    assert.equal(one.data.mimeType, "application/pdf");
  }
});

test("a long chat and a long answer can be sent and saved", () => {
  const messages = Array.from({ length: 401 }, (_, index) => ({
    role: index % 2 ? "assistant" : "user",
    content: `Message ${index + 1}`,
  }));
  assert.ok(ChatRequestSchema.safeParse({ messages, model: "claude-sonnet-5.5" }).success);

  const report = "A long report. ".repeat(20_000);
  const chat = [...messages.slice(0, 3), { role: "user", content: "Shorter, please" }];
  chat[1] = { role: "assistant", content: report };
  assert.ok(ChatRequestSchema.safeParse({ messages: chat, model: "claude-sonnet-5.5" }).success);
  assert.ok(
    AppendConversationMessageRequestSchema.safeParse({ role: "assistant", content: report }).success
  );
});

test("ChatMessageSchema & ChatRequestSchema: validates message constraints and unique skill IDs", () => {
  // ChatMessageSchema accepts valid roles
  const validMsg = ChatMessageSchema.safeParse({
    role: "user",
    content: "Explain quantum computing",
  });
  assert.equal(validMsg.success, true);

  // ChatMessageSchema rejects invalid roles
  const invalidRole = ChatMessageSchema.safeParse({
    role: "system",
    content: "You are an assistant",
  });
  assert.equal(invalidRole.success, false);

  // ChatRequestSchema requires at least one message
  const emptyChat = ChatRequestSchema.safeParse({
    messages: [],
    model: "gemini-3.8-flash",
  });
  assert.equal(emptyChat.success, false);

  // ChatRequestSchema rejects duplicate skill IDs
  const duplicateSkills = ChatRequestSchema.safeParse({
    messages: [{ role: "user", content: "Hi" }],
    model: "gemini-3.8-flash",
    skillIds: ["document-grounding", "document-grounding"],
  });
  assert.equal(duplicateSkills.success, false);

  // ChatRequestSchema accepts unique valid skills
  const validSkills = ChatRequestSchema.safeParse({
    messages: [{ role: "user", content: "Hi" }],
    model: "gemini-3.8-flash",
    skillIds: ["document-grounding", "executive-directness"],
  });
  assert.equal(validSkills.success, true);

  // ChatRequestSchema accepts valid UUID teamPresetId and rejects non-UUID values
  const validTeamPreset = ChatRequestSchema.safeParse({
    messages: [{ role: "user", content: "Run my squad" }],
    model: "gemini-3.8-flash",
    teamPresetId: "00000000-0000-4000-8000-000000000001",
  });
  assert.equal(validTeamPreset.success, true);

  const invalidTeamPreset = ChatRequestSchema.safeParse({
    messages: [{ role: "user", content: "Run my squad" }],
    model: "gemini-3.8-flash",
    teamPresetId: "not-a-uuid",
  });
  assert.equal(invalidTeamPreset.success, false);
});

test("ChapterChatRequestSchema: verifies start/end page ordering and evidence boundaries", () => {
  // Reversed page range rejected
  const reversed = ChapterChatRequestSchema.safeParse({
    chapterId: "ch-1",
    chapterTitle: "Chapter 1",
    startPage: 20,
    endPage: 10,
    question: "What is discussed?",
    model: "gemini-3.8-flash",
    history: [],
    evidence: [{ id: "ev-1", pageNumber: 15, text: "Some text" }],
  });
  assert.equal(reversed.success, false);

  // Evidence page outside chapter range rejected
  const outOfBoundsEvidence = ChapterChatRequestSchema.safeParse({
    chapterId: "ch-1",
    chapterTitle: "Chapter 1",
    startPage: 10,
    endPage: 20,
    question: "What is discussed?",
    model: "gemini-3.8-flash",
    history: [],
    evidence: [{ id: "ev-1", pageNumber: 5, text: "Some text" }],
  });
  assert.equal(outOfBoundsEvidence.success, false);

  // Valid chapter chat payload accepted
  const validChapter = ChapterChatRequestSchema.safeParse({
    chapterId: "ch-1",
    chapterTitle: "Chapter 1",
    startPage: 10,
    endPage: 20,
    question: "What is discussed?",
    model: "gemini-3.8-flash",
    analysisMode: "compare-sources",
    history: [{ role: "user", content: "Previous question" }],
    evidence: [{ id: "ev-1", pageNumber: 12, text: "Relevant excerpt" }],
    attachments: [{ name: "reference.txt", content: "A second source." }],
  });
  assert.equal(validChapter.success, true);
});

test("ArtifactRequestSchema & ArtifactOrganizationRequestSchema: validates artifact structure and organization", () => {
  // Valid artifact creation
  const validArtifact = ArtifactRequestSchema.safeParse({
    title: "Financial Analysis Report",
    category: "Documents",
    content: "# Report\nContent goes here...",
    tags: ["finance", "q3"],
  });
  assert.equal(validArtifact.success, true);

  // Invalid category rejected
  const badCategory = ArtifactRequestSchema.safeParse({
    title: "Financial Analysis Report",
    category: "Spreadsheet", // only Code | Documents
    content: "data",
  });
  assert.equal(badCategory.success, false);

  // ArtifactOrganizationRequestSchema requires at least one field
  const emptyOrg = ArtifactOrganizationRequestSchema.safeParse({});
  assert.equal(emptyOrg.success, false);

  // Organization update with isFavorite succeeds
  const favOrg = ArtifactOrganizationRequestSchema.safeParse({ isFavorite: true });
  assert.equal(favOrg.success, true);
});

test("ProjectSnapshotSchema: enforces session project consistency and color tag enum", () => {
  const validProject = ProjectSnapshotSchema.safeParse({
    id: "proj-101",
    name: "Architectural Planning",
    colorTag: "stone",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    sessionCount: 1,
    sessions: [
      {
        id: "sess-1",
        projectId: "proj-101",
        title: "Session 1",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: [],
      },
    ],
  });
  assert.equal(validProject.success, true);

  // Mismatched session projectId rejected
  const mismatchedProject = ProjectSnapshotSchema.safeParse({
    id: "proj-101",
    name: "Architectural Planning",
    colorTag: "terracotta",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    sessionCount: 1,
    sessions: [
      {
        id: "sess-1",
        projectId: "proj-DIFFERENT",
        title: "Session 1",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: [],
      },
    ],
  });
  assert.equal(mismatchedProject.success, false);
});

test("ScheduledTaskInputSchema: validates recurrence frequency rules and IANA timezones", () => {
  // Weekly task without dayOfWeek rejected
  const weeklyMissingDay = ScheduledTaskInputSchema.safeParse({
    title: "Weekly Summary",
    prompt: "Summarize weekly notes",
    frequency: "weekly",
    time: "09:00",
    timezone: "UTC",
    model: "gemini-3.8-flash",
  });
  assert.equal(weeklyMissingDay.success, false);

  // Daily task with dayOfWeek rejected
  const dailyWithWeekday = ScheduledTaskInputSchema.safeParse({
    title: "Daily Digest",
    prompt: "Generate daily digest",
    frequency: "daily",
    dayOfWeek: 1,
    time: "09:00",
    timezone: "UTC",
    model: "gemini-3.8-flash",
  });
  assert.equal(dailyWithWeekday.success, false);

  // Monthly task without dayOfMonth rejected
  const monthlyMissingDay = ScheduledTaskInputSchema.safeParse({
    title: "Monthly Invoicing",
    prompt: "Prepare invoices",
    frequency: "monthly",
    time: "09:00",
    timezone: "UTC",
    model: "gemini-3.8-flash",
  });
  assert.equal(monthlyMissingDay.success, false);

  // Invalid IANA timezone rejected
  const invalidTz = ScheduledTaskInputSchema.safeParse({
    title: "Daily Digest",
    prompt: "Generate daily digest",
    frequency: "daily",
    time: "09:00",
    timezone: "Invalid/Fake_Zone",
    model: "gemini-3.8-flash",
  });
  assert.equal(invalidTz.success, false);

  // Valid weekly task with dayOfWeek and valid timezone accepted
  const validWeekly = ScheduledTaskInputSchema.safeParse({
    title: "Weekly Summary",
    prompt: "Summarize weekly notes",
    frequency: "weekly",
    dayOfWeek: 1,
    time: "09:00",
    timezone: "America/New_York",
    model: "gemini-3.8-flash",
  });
  assert.equal(validWeekly.success, true);
});

test("ProviderCredentialRequestSchema: enforces ASCII-only keys without controls", () => {
  // Key with control character or whitespace rejected
  const keyWithSpace = ProviderCredentialRequestSchema.safeParse({
    provider: "openai",
    apiKey: "sk-test 12345",
  });
  assert.equal(keyWithSpace.success, false);

  // Clean ASCII key accepted
  const validKey = ProviderCredentialRequestSchema.safeParse({
    provider: "openai",
    apiKey: "sk-test12345abcdef",
  });
  assert.equal(validKey.success, true);
});

test("FeedbackSubmissionRequestSchema: validates length bounds and email formats", () => {
  // Title too short rejected
  const shortTitle = FeedbackSubmissionRequestSchema.safeParse({
    category: "idea",
    title: "a",
    message: "Valid message length here",
  });
  assert.equal(shortTitle.success, false);

  // Message too short rejected
  const shortMsg = FeedbackSubmissionRequestSchema.safeParse({
    category: "bug",
    title: "Issue with layout",
    message: "bad",
  });
  assert.equal(shortMsg.success, false);

  // Valid feedback accepted
  const validFeedback = FeedbackSubmissionRequestSchema.safeParse({
    category: "general",
    title: "Great experience",
    message: "Loving the new responsive design system!",
    userEmail: "developer@tosara.in",
  });
  assert.equal(validFeedback.success, true);
});

test("AppendConversationMessageRequestSchema: retains persisted metadata.swarmState without stripping", () => {
  const payload = {
    role: "assistant",
    content: "Synthesized answer.",
    metadata: {
      usage: { inputTokens: 1200, outputTokens: 320, totalTokens: 1520, cachedTokens: 640 },
      executionTrace: { durationMs: 14000, toolCallsCount: 3, stepsCount: 4, modelCallsCount: 2 },
      swarmState: {
        swarmId: "swarm-persist-1",
        goal: "Audit reliability",
        phase: "completed",
        toolsAvailable: true,
        agents: [
          {
            id: "swarm-persist-1-dynamic-1",
            name: "Auditor",
            role: "Specialist",
            objective: "Check reliability",
            archetype: "critic",
            status: "idle",
            decisionAxis: {
              axisId: "cache_mode",
              question:
                "Which caching strategy should we prioritize across regions for low latency?",
              allowedPositions: ["edge", "regional"],
            },
            specialistResult: {
              confidence: "high",
              unverifiedAssumptionsCount: 0,
              hasBlockingGap: false,
              axisPosition: { axisId: "cache_mode", position: "edge" },
              headline: "Edge cache minimizes latency.",
              conclusion: "Use edge caching with regional fallback.",
              keyPoints: [
                {
                  claim: "Latency drops by 45%.",
                  basis: "tool_evidence",
                  confidence: "high",
                  evidenceRefs: ["ev_s0_1"],
                },
              ],
              assumptions: [],
              gaps: [],
              parseStatus: "strict_json",
            },
          },
        ],
        messages: [
          {
            id: "msg-1",
            from: "Sara",
            to: "Auditor",
            round: 1,
            content: "Check latency.",
            kind: "update",
            status: "completed",
          },
        ],
        toolEvents: [],
        digest: {
          agreedDecisions: [{ topic: "Cache", decision: "Use edge cache" }],
          agentTakeaways: [
            {
              title: "Auditor",
              archetype: "critic",
              takeaway: "Edge cache cuts latency.",
            },
          ],
          unresolvedCaveats: [],
        },
      },
    },
  };

  const parsed = AppendConversationMessageRequestSchema.safeParse(payload);
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.deepEqual(parsed.data.metadata?.usage, {
      inputTokens: 1200,
      outputTokens: 320,
      totalTokens: 1520,
      cachedTokens: 640,
    });
    assert.deepEqual(parsed.data.metadata?.executionTrace, {
      durationMs: 14000,
      toolCallsCount: 3,
      stepsCount: 4,
      modelCallsCount: 2,
    });
    assert.equal(parsed.data.metadata?.swarmState?.swarmId, "swarm-persist-1");
    assert.equal(
      parsed.data.metadata?.swarmState?.agents[0]?.specialistResult?.headline,
      "Edge cache minimizes latency."
    );
    assert.equal(
      parsed.data.metadata?.swarmState?.digest?.agreedDecisions[0]?.decision,
      "Use edge cache"
    );
  }
});

test("ForkConversationRequestSchema: trims and validates throughMessageId and optional title", () => {
  const validMinimal = ForkConversationRequestSchema.safeParse({
    throughMessageId: "  msg-123  ",
  });
  assert.equal(validMinimal.success, true);
  if (validMinimal.success) {
    assert.equal(validMinimal.data.throughMessageId, "msg-123");
    assert.equal(validMinimal.data.title, undefined);
  }

  const validWithTitle = ForkConversationRequestSchema.safeParse({
    throughMessageId: "msg-456",
    title: "  Branch exploration  ",
  });
  assert.equal(validWithTitle.success, true);
  if (validWithTitle.success) {
    assert.equal(validWithTitle.data.title, "Branch exploration");
  }

  assert.equal(ForkConversationRequestSchema.safeParse({ throughMessageId: "   " }).success, false);
  assert.equal(
    ForkConversationRequestSchema.safeParse({ throughMessageId: "msg-1", title: "   " }).success,
    false
  );
  assert.equal(
    ForkConversationRequestSchema.safeParse({
      throughMessageId: "msg-1",
      title: "a".repeat(121),
    }).success,
    false
  );
  assert.equal(
    ForkConversationRequestSchema.safeParse({
      throughMessageId: "m".repeat(201),
    }).success,
    false
  );
});

test("ConversationSearchQuerySchema: trims query, coerces limit, and rejects invalid inputs", () => {
  const validMinimal = ConversationSearchQuerySchema.safeParse({
    q: "  budget review  ",
  });
  assert.equal(validMinimal.success, true);
  if (validMinimal.success) {
    assert.equal(validMinimal.data.q, "budget review");
    assert.equal(validMinimal.data.limit, undefined);
  }

  const validWithLimit = ConversationSearchQuerySchema.safeParse({
    q: "architecture",
    limit: "25",
  });
  assert.equal(validWithLimit.success, true);
  if (validWithLimit.success) {
    assert.equal(validWithLimit.data.q, "architecture");
    assert.equal(validWithLimit.data.limit, 25);
  }

  // Empty / whitespace-only query rejected
  assert.equal(ConversationSearchQuerySchema.safeParse({ q: "" }).success, false);
  assert.equal(ConversationSearchQuerySchema.safeParse({ q: "   " }).success, false);
  assert.equal(ConversationSearchQuerySchema.safeParse({}).success, false);

  // Over-length query rejected
  assert.equal(ConversationSearchQuerySchema.safeParse({ q: "a".repeat(201) }).success, false);

  // Out-of-range or non-integer limit rejected
  assert.equal(ConversationSearchQuerySchema.safeParse({ q: "ok", limit: "0" }).success, false);
  assert.equal(ConversationSearchQuerySchema.safeParse({ q: "ok", limit: "51" }).success, false);
  assert.equal(ConversationSearchQuerySchema.safeParse({ q: "ok", limit: "1.5" }).success, false);
  assert.equal(ConversationSearchQuerySchema.safeParse({ q: "ok", limit: "abc" }).success, false);
});

test("Chat preferences schemas bound custom instruction length", () => {
  assert.equal(
    UpdateChatPreferencesRequestSchema.safeParse({ customInstructions: "Use short answers." })
      .success,
    true
  );
  assert.equal(
    UpdateChatPreferencesRequestSchema.safeParse({
      customInstructions: "a".repeat(MAX_CUSTOM_INSTRUCTIONS_LENGTH + 1),
    }).success,
    false
  );
  assert.equal(
    ChatPreferencesSchema.safeParse({ customInstructions: "", updatedAt: null }).success,
    true
  );
  assert.equal(
    ChatPreferencesSchema.safeParse({ customInstructions: "", updatedAt: -1 }).success,
    false
  );
});

test("assistant message metadata keeps bounded turn sources", () => {
  const parsed = AppendConversationMessageRequestSchema.parse({
    id: "assistant-run-1",
    role: "assistant",
    content: "Answer.",
    metadata: { sources: [{ title: "Doc", url: "https://example.com", snippet: "Hi" }] },
  });
  assert.deepEqual(parsed.metadata?.sources, [
    { title: "Doc", url: "https://example.com", snippet: "Hi" },
  ]);
  assert.equal(
    AppendConversationMessageRequestSchema.safeParse({
      role: "assistant",
      content: "Answer.",
      metadata: { sources: Array.from({ length: 25 }, () => ({ title: "x" })) },
    }).success,
    false
  );
});

test("workspace child session and metadata schemas accept rich details and strip internal fields", () => {
  const parsedMeta = SubagentRunMetadataSchema.parse({
    modelId: "claude-sonnet-5.5",
    providerId: "anthropic",
    catalogModelId: "claude-sonnet-5.5",
    modelTier: "pro",
    contextManifest: {
      workspaceMode: "snapshot",
      baseRevision: "abc123def",
      basePath: "/Users/secret/path",
      handoffFrom: ["sub-reader"],
      attachedDocuments: ["spec.pdf"],
      scratchFiles: ["notes.md"],
    },
    effectiveAccess: {
      tools: ["list_files", "read_file", "Write", "Edit", "Bash"],
      workspace: "isolated-preview",
      canWriteFiles: true,
      canRunCommands: true,
      changesApplied: "after-review",
      browsing: "none",
    },
    steeringReceipts: [
      {
        id: "steer-1",
        message: "Focus on tests",
        status: "applied",
        createdAt: 1000,
        updatedAt: 1500,
      },
    ],
  });
  assert.equal("basePath" in (parsedMeta.contextManifest ?? {}), false);
  assert.equal(parsedMeta.modelId, "claude-sonnet-5.5");
  assert.equal(parsedMeta.effectiveAccess?.changesApplied, "after-review");

  assert.equal(UpdateConversationRequestSchema.parse({ projectId: "proj-1" }).projectId, "proj-1");
  assert.equal(UpdateConversationRequestSchema.parse({ projectId: null }).projectId, null);
  assert.equal(
    BranchSubagentRequestSchema.safeParse({ title: "Branched task", prompt: "Verify edge case" })
      .success,
    true
  );
  assert.equal(
    WorkspaceChildSessionSchema.safeParse({
      id: "sub-1",
      conversationId: "conv-1",
      conversationTitle: "Fix build",
      projectId: "proj-1",
      ownerId: "user-1",
      parentRunId: "run-1",
      parentAgentId: null,
      role: "Implementer",
      typeName: "implementer",
      objective: "Update parser",
      status: "completed",
      statusBucket: "awaiting_approval",
      awaitingApprovalReason: "patch_review",
      pendingPatchDigest: "a".repeat(64),
      pendingPatchFilesCount: 2,
      toolEventsCount: 4,
      startedAt: 100,
      updatedAt: 200,
      finishedAt: 200,
      deepLink: "/chat?conversation=conv-1&run=run-1&child=sub-1",
    }).success,
    true
  );

  const accountingMeta = SubagentRunMetadataSchema.parse({
    modelId: "gpt-5",
    providerId: "openai",
    usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
    pricingStatus: "estimated",
    estimatedCostUsd: 0.0025,
  });
  assert.equal(accountingMeta.estimatedCostUsd, 0.0025);
  assert.equal(accountingMeta.usage?.totalTokens, 150);

  assert.equal(
    WorkspaceApprovalItemSchema.safeParse({
      id: "perm:run-1:perm-1",
      kind: "permission",
      conversationId: "conv-1",
      conversationTitle: "Fix build",
      projectId: "proj-1",
      runId: "run-1",
      requester: "Sara",
      title: "Run shell command",
      affectedResources: ["npm test"],
      action: "run_command",
      resource: "bash",
      target: "npm test",
      providerId: "anthropic",
      modelId: "claude-sonnet-5.5",
      spend: {
        usage: { inputTokens: 200, outputTokens: 80, totalTokens: 280 },
        pricingStatus: "unpriced",
      },
      permissionId: "perm-1",
      createdAt: 1234,
      deepLink: "/chat?conversation=conv-1&run=run-1",
    }).success,
    true
  );

  assert.equal(
    WorkspaceApprovalItemSchema.safeParse({
      id: "patch:sub-1:abc",
      kind: "patch_review",
      conversationId: "conv-1",
      conversationTitle: "Fix build",
      projectId: null,
      runId: "run-1",
      subagentId: "sub-1",
      requester: "Implementer",
      requesterRole: "implementer",
      title: "Review 2 changed files",
      affectedResources: ["src/a.ts", "src/b.ts"],
      totalFilesCount: 2,
      digest: "a".repeat(64),
      verificationPassed: true,
      createdAt: 2345,
      deepLink: "/chat?conversation=conv-1&run=run-1&child=sub-1",
    }).success,
    true
  );

  assert.equal(
    WorkspaceSpendDashboardSchema.safeParse({
      ownerId: "user-1",
      totals: {
        inputTokens: 1000,
        outputTokens: 500,
        totalTokens: 1500,
        unpricedTokens: 300,
        estimatedCostUsd: 0.012,
        billedCostUsd: 0.01,
        runsCount: 2,
        measuredRunsCount: 1,
        unpricedRunsCount: 1,
        activeRunsCount: 0,
      },
      bounds: {
        hardDollarMode: true,
        maxRunCostUsd: 2.5,
        costSource: "configured",
        maxRunTokens: 100_000,
        tokensSource: "configured",
      },
      entries: [
        {
          id: "sub-1",
          conversationId: "conv-1",
          conversationTitle: "Fix build",
          projectId: null,
          role: "Implementer",
          status: "completed",
          providerId: "openai",
          modelId: "gpt-5",
          usage: { inputTokens: 800, outputTokens: 400, totalTokens: 1200 },
          pricingStatus: "estimated",
          estimatedCostUsd: 0.012,
          billedCostUsd: 0.01,
          updatedAt: 2000,
          deepLink: "/chat?conversation=conv-1&run=run-1&child=sub-1",
        },
      ],
    }).success,
    true
  );
});

test("TeamPreset schemas enforce unique member IDs, workspace mode rules, and custom model pairing", () => {
  const validPreset = CreateTeamPresetRequestSchema.safeParse({
    name: "Code Review Squad",
    description: "Researcher + Implementer + Verifier",
    projectId: "proj-1",
    members: [
      {
        id: "researcher",
        name: "Researcher",
        typeName: "research",
        role: "Analyst",
        objective: "Check requirements",
        providerId: "openai",
        modelId: "gpt-5",
      },
      {
        id: "builder",
        name: "Builder",
        typeName: "implementer",
        role: "Engineer",
        objective: "Patch files",
        workspaceMode: "snapshot",
        providerId: "anthropic",
        modelId: "custom-model",
        customModel: "claude-sonnet-5.5",
        handoffFrom: ["researcher"],
      },
    ],
  });
  assert.equal(validPreset.success, true);

  // Duplicate member IDs rejected
  assert.equal(
    CreateTeamPresetRequestSchema.safeParse({
      name: "Dup Team",
      members: [
        { id: "m1", name: "A", typeName: "research", role: "R1", objective: "Do A" },
        { id: "m1", name: "B", typeName: "planner", role: "R2", objective: "Do B" },
      ],
    }).success,
    false
  );

  // Implementer with inherit workspaceMode rejected
  assert.equal(
    CreateTeamPresetRequestSchema.safeParse({
      name: "Unsafe Implementer",
      members: [
        {
          id: "imp",
          name: "Imp",
          typeName: "implementer",
          role: "Implementer",
          objective: "Edit code",
          workspaceMode: "inherit",
        },
      ],
    }).success,
    false
  );

  // custom-model without customModel + providerId rejected
  assert.equal(
    CreateTeamPresetRequestSchema.safeParse({
      name: "Bad Custom Model",
      members: [
        {
          id: "m1",
          name: "Worker",
          typeName: "self",
          role: "Worker",
          objective: "Work",
          modelId: "custom-model",
        },
      ],
    }).success,
    false
  );

  // customModel without providerId rejected
  assert.equal(
    CreateTeamPresetRequestSchema.safeParse({
      name: "Missing Provider",
      members: [
        {
          id: "m1",
          name: "Worker",
          typeName: "self",
          role: "Worker",
          objective: "Work",
          customModel: "my-local-model",
        },
      ],
    }).success,
    false
  );

  // A member that sets a provider must also choose its model (no registry-order default)
  assert.equal(
    CreateTeamPresetRequestSchema.safeParse({
      name: "Provider only",
      members: [
        {
          id: "m1",
          name: "Worker",
          typeName: "self",
          role: "Worker",
          objective: "Work",
          providerId: "openai",
        },
      ],
    }).success,
    false
  );

  // handoffFrom must name another member, and handoffs must not form a cycle
  const member = (id: string, handoffFrom?: string[]) => ({
    id,
    name: id,
    typeName: "research" as const,
    role: "Analyst",
    objective: "Read",
    ...(handoffFrom ? { handoffFrom } : {}),
  });
  const handoffCase = (members: ReturnType<typeof member>[]) =>
    CreateTeamPresetRequestSchema.safeParse({ name: "Handoffs", members }).success;
  assert.equal(handoffCase([member("a"), member("b", ["a"]), member("c", ["a", "b"])]), true);
  assert.equal(handoffCase([member("a"), member("b", ["ghost"])]), false);
  assert.equal(handoffCase([member("a", ["a"])]), false);
  assert.equal(handoffCase([member("a", ["c"]), member("b", ["a"]), member("c", ["b"])]), false);

  // Empty update rejected
  assert.equal(UpdateTeamPresetRequestSchema.safeParse({}).success, false);
  assert.equal(UpdateTeamPresetRequestSchema.safeParse({ name: "Renamed" }).success, true);

  // Full TeamPresetSchema accepts stored record with UUID id
  assert.equal(
    TeamPresetSchema.safeParse({
      id: "00000000-0000-4000-8000-000000000001",
      ownerId: "user-1",
      name: "Saved Squad",
      description: "",
      projectId: null,
      members: [{ id: "m1", name: "A", typeName: "research", role: "Analyst", objective: "Read" }],
      createdAt: 1000,
      updatedAt: 2000,
    }).success,
    true
  );

  // SelectiveRerunRequestSchema validates teamPresetId UUID, disputedMemberIds, and model
  assert.equal(
    SelectiveRerunRequestSchema.safeParse({
      teamPresetId: "00000000-0000-4000-8000-000000000001",
      disputedMemberIds: ["researcher"],
      instruction: "Double-check pricing numbers.",
      model: "gpt-6.2-sol",
    }).success,
    true
  );
  assert.equal(
    SelectiveRerunRequestSchema.safeParse({
      teamPresetId: "not-a-uuid",
      model: "gpt-6.2-sol",
    }).success,
    false
  );
});
