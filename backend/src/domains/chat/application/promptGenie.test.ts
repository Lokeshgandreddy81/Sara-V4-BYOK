import test from "node:test";
import assert from "node:assert/strict";
import {
  PROMPT_GENIE_BUILTIN_PRESET_IDS,
  PromptGenieRequestSchema,
} from "@charan-interiors/contracts";
import {
  PROMPT_GENIE_DEFAULT_PRESET_ID,
  PROMPT_GENIE_DEFAULT_TEMPLATE,
  PromptGenieError,
  buildPromptGenieSystemInstruction,
  getPromptGenieDefaults,
  upgradePromptWithGenie,
} from "./promptGenie.service.js";
import type { LlmGenerateParams, LlmGenerateResult } from "../providers/llm.service.js";

test("getPromptGenieDefaults exposes all 5 built-in presets and balanced default", () => {
  const defaults = getPromptGenieDefaults();
  assert.equal(defaults.defaultPresetId, PROMPT_GENIE_DEFAULT_PRESET_ID);
  assert.equal(defaults.defaultTemplate, PROMPT_GENIE_DEFAULT_TEMPLATE);
  assert.deepEqual(
    defaults.presets.map((preset) => preset.id),
    [...PROMPT_GENIE_BUILTIN_PRESET_IDS]
  );
  for (const preset of defaults.presets) {
    assert.ok(preset.label.length > 0);
    assert.ok(preset.description.length > 0);
    assert.ok(preset.template.length > 20);
  }
});

test("upgradePromptWithGenie supports all 5 built-in presets and preserves original draft verbatim", async () => {
  for (const presetId of PROMPT_GENIE_BUILTIN_PRESET_IDS) {
    let capturedParams: LlmGenerateParams | undefined;
    const mockGenerate = async (params: LlmGenerateParams): Promise<LlmGenerateResult> => {
      capturedParams = params;
      return {
        text: JSON.stringify({
          upgradedPrompt: `[${presetId}] Upgraded: Fix auth token refresh without breaking SSO`,
          notes: ["Clarified constraints", "Added output format"],
        }),
        modelUsed: "gemini-3.8-flash",
        providerUsed: "google",
        usage: { inputTokens: 80, outputTokens: 45, totalTokens: 125 },
      };
    };

    const request = PromptGenieRequestSchema.parse({
      draftPrompt: "  fix auth token refresh without breaking SSO  ",
      presetId,
      modelId: "gemini-3.8-flash",
      composerContext: {
        swarmMode: presetId === "swarm_ready" ? "swarm" : "auto",
        sandboxPolicy: "ask",
        hasAttachments: true,
        quoteCount: 1,
      },
    });

    const response = await upgradePromptWithGenie(request, {
      apiKey: "AIzaSyFakeTestKey1234567890",
      generateChat: mockGenerate,
    });

    assert.equal(response.appliedPresetId, presetId);
    assert.equal(response.originalPrompt, "  fix auth token refresh without breaking SSO  ");
    assert.match(response.upgradedPrompt, /Fix auth token refresh without breaking SSO/);
    assert.deepEqual(response.notes, ["Clarified constraints", "Added output format"]);
    assert.equal(response.providerId, "google");
    assert.equal(response.modelId, "gemini-3.8-flash");
    assert.equal(response.usage?.totalTokens, 125);
    assert.ok(capturedParams?.systemInstruction.includes("STRICT PRESERVATION INVARIANTS"));
    assert.ok(capturedParams?.messages[0]?.content.includes("<user_draft>"));
  }
});

test("upgradePromptWithGenie honors userTemplateOverride and customInstruction", async () => {
  let capturedSystem = "";
  const request = PromptGenieRequestSchema.parse({
    draftPrompt: "review this PR for SQL injection",
    presetId: "custom",
    userTemplateOverride: "Always format as a 3-bullet security checklist.",
    customInstruction: "Keep under 5 lines.",
    modelId: "gemini-3.8-flash",
  });

  const response = await upgradePromptWithGenie(request, {
    apiKey: "AIzaSyFakeTestKey1234567890",
    generateChat: async (params) => {
      capturedSystem = params.systemInstruction;
      return {
        text: '```json\n{"upgradedPrompt":"- Check SQL parameterization\\n- Verify input bounds\\n- Confirm auth checks","notes":["Applied custom checklist"]}\n```',
        modelUsed: "gemini-3.8-flash",
        providerUsed: "google",
      };
    },
  });

  assert.ok(capturedSystem.includes("Always format as a 3-bullet security checklist."));
  assert.ok(capturedSystem.includes("Keep under 5 lines."));
  assert.equal(response.appliedPresetId, "custom");
  assert.equal(response.notes?.[0], "Applied custom checklist");
});

test("upgradePromptWithGenie fails closed when BYOK API key is missing (zero hidden fallbacks)", async () => {
  let calledProvider = false;
  const request = PromptGenieRequestSchema.parse({
    draftPrompt: "write unit tests for billing",
    presetId: "code_spec",
    modelId: "gemini-3.8-flash",
  });

  await assert.rejects(
    () =>
      upgradePromptWithGenie(request, {
        apiKey: undefined,
        generateChat: async () => {
          calledProvider = true;
          return { text: "{}", modelUsed: "gemini-3.8-flash", providerUsed: "google" };
        },
      }),
    (error: unknown) => {
      assert.ok(error instanceof PromptGenieError);
      assert.equal(error.statusCode, 401);
      assert.equal(error.code, "MISSING_API_KEY");
      return true;
    }
  );
  assert.equal(calledProvider, false);
});

test("upgradePromptWithGenie rejects empty model outputs and respects abort signal", async () => {
  const request = PromptGenieRequestSchema.parse({
    draftPrompt: "summarize quarterly metrics",
    presetId: "concise",
    modelId: "gemini-3.8-flash",
  });

  await assert.rejects(
    () =>
      upgradePromptWithGenie(request, {
        apiKey: "AIzaSyFakeTestKey1234567890",
        generateChat: async () => ({
          text: JSON.stringify({ upgradedPrompt: "   " }),
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        }),
      }),
    (error: unknown) => {
      assert.ok(error instanceof PromptGenieError);
      assert.equal(error.code, "EMPTY_UPGRADE");
      return true;
    }
  );

  const controller = new AbortController();
  controller.abort(new DOMException("User cancelled", "AbortError"));
  await assert.rejects(
    () =>
      upgradePromptWithGenie(request, {
        apiKey: "AIzaSyFakeTestKey1234567890",
        signal: controller.signal,
      }),
    (error: unknown) => error instanceof Error && error.name === "AbortError"
  );
});

test("buildPromptGenieSystemInstruction includes plan/swarm and sandboxPolicy composer hints", () => {
  const planSystem = buildPromptGenieSystemInstruction(
    PromptGenieRequestSchema.parse({
      draftPrompt: "audit database indexes",
      presetId: "balanced",
      composerContext: { swarmMode: "plan", sandboxPolicy: "ask", hasAttachments: true },
    })
  );
  assert.ok(planSystem.includes("Active mode is Plan (read-only)"));
  assert.ok(planSystem.includes("Edit policy is Ask edits"));
  assert.ok(planSystem.includes("attached files"));
});

test("T9: buildPromptGenieSystemInstruction strips local paths and respects includeAttachedContext toggle", () => {
  const withContext = buildPromptGenieSystemInstruction(
    PromptGenieRequestSchema.parse({
      draftPrompt: "review auth migration",
      presetId: "code_spec",
      composerContext: {
        includeAttachedContext: true,
        attachments: [
          { name: "/Users/alice/secret/schema.sql", mimeType: "text/plain" },
          { name: "C:\\work\\private\\auth.ts", mimeType: "text/typescript" },
        ],
        quotes: [{ textPreview: "ALTER TABLE users ADD COLUMN role text;", sourceLabel: "msg-4" }],
        workspaceContext: {
          projectName: "Sara Core",
          chapterTitle: "Auth Hardening",
        },
      },
    })
  );

  assert.ok(withContext.includes("schema.sql"));
  assert.ok(withContext.includes("auth.ts"));
  assert.equal(withContext.includes("/Users/alice"), false);
  assert.equal(withContext.includes("C:\\work"), false);
  assert.ok(withContext.includes("ALTER TABLE users ADD COLUMN role text;"));
  assert.ok(withContext.includes("Active project: Sara Core"));
  assert.ok(withContext.includes("Active chapter: Auth Hardening"));

  const withoutContext = buildPromptGenieSystemInstruction(
    PromptGenieRequestSchema.parse({
      draftPrompt: "review auth migration",
      presetId: "code_spec",
      composerContext: {
        swarmMode: "plan",
        sandboxPolicy: "ask",
        includeAttachedContext: false,
        hasAttachments: true,
        attachments: [{ name: "schema.sql", mimeType: "text/plain" }],
        quotes: [{ textPreview: "ALTER TABLE users ADD COLUMN role text;" }],
        workspaceContext: {
          projectName: "Sara Core",
          activeTeamName: "Security",
          activeTeamRoles: ["Auditor"],
        },
      },
    })
  );

  assert.equal(withoutContext.includes("schema.sql"), false);
  assert.equal(withoutContext.includes("ALTER TABLE"), false);
  assert.equal(withoutContext.includes("Sara Core"), false);
  assert.equal(withoutContext.includes("Auditor"), false);
  assert.ok(withoutContext.includes("Active mode is Plan (read-only)"));
  assert.ok(withoutContext.includes("Edit policy is Ask edits"));
});

test("T11 & T13: upgradePromptWithGenie clamps clarifications, improvementTags, and records latencyMs", async () => {
  const request = PromptGenieRequestSchema.parse({
    draftPrompt: "build a dashboard",
    presetId: "balanced",
    modelId: "gemini-3.8-flash",
  });

  const response = await upgradePromptWithGenie(request, {
    apiKey: "AIzaSyFakeTestKey1234567890",
    generateChat: async (params) => {
      assert.ok((params.maxOutputTokens ?? 0) <= 2048);
      return {
        text: JSON.stringify({
          upgradedPrompt: "Design and build an interactive analytics dashboard...",
          notes: ["Clarified goal"],
          improvementTags: ["Clarity", "Constraints", "Output format", "Extra tag ignored"],
          clarifications: [
            { id: "Target Stack!", label: "Target stack?", suggestion: "Use React + TypeScript." },
            { id: "target-stack", label: "Data source?", suggestion: "Connect to REST API." },
            { id: "audience", label: "Target users?", suggestion: "Optimize for ops engineers." },
            { id: "extra", label: "Ignored?", suggestion: "Should be clamped out." },
          ],
        }),
        modelUsed: "gemini-3.8-flash",
        providerUsed: "google",
        usage: { inputTokens: 60, outputTokens: 90, totalTokens: 150 },
      };
    },
  });

  assert.deepEqual(response.improvementTags, ["Clarity", "Constraints", "Output format"]);
  assert.equal(response.clarifications?.length, 3);
  assert.equal(response.clarifications?.[0]?.id, "target-stack");
  assert.equal(response.clarifications?.[1]?.id, "target-stack-2");
  assert.equal(typeof response.usage?.latencyMs, "number");
  assert.ok((response.usage?.latencyMs ?? -1) >= 0);
});

test("T12: Swarm mode and active Team Preset roles shape system prompt and set swarmStructured", async () => {
  let capturedSystem = "";
  const request = PromptGenieRequestSchema.parse({
    draftPrompt: "migrate billing service to idempotent webhooks",
    presetId: "swarm_ready",
    modelId: "gemini-3.8-flash",
    composerContext: {
      swarmMode: "swarm",
      sandboxPolicy: "ask",
      includeAttachedContext: true,
      workspaceContext: {
        activeTeamName: "Payments Squad",
        activeTeamRoles: ["Architect", "Backend Engineer", "QA Verifier"],
      },
    },
  });

  const response = await upgradePromptWithGenie(request, {
    apiKey: "AIzaSyFakeTestKey1234567890",
    generateChat: async (params) => {
      capturedSystem = params.systemInstruction;
      return {
        text: JSON.stringify({
          upgradedPrompt:
            "Objective: Migrate billing webhooks.\nRole Allocation: Architect, Backend Engineer, QA Verifier.",
          improvementTags: ["Swarm roles", "Verification"],
        }),
        modelUsed: "gemini-3.8-flash",
        providerUsed: "google",
      };
    },
  });

  assert.equal(response.swarmStructured, true);
  assert.ok(capturedSystem.includes("Payments Squad"));
  assert.ok(capturedSystem.includes("Architect, Backend Engineer, QA Verifier"));
  assert.ok(capturedSystem.includes("Edit policy is Ask edits"));
});

test("T13: upgradePromptWithGenie enforces hard timeout guardrail cleanly", async () => {
  const request = PromptGenieRequestSchema.parse({
    draftPrompt: "analyze latency bottlenecks",
    presetId: "balanced",
    modelId: "gemini-3.8-flash",
  });

  await assert.rejects(
    () =>
      upgradePromptWithGenie(request, {
        apiKey: "AIzaSyFakeTestKey1234567890",
        timeoutMs: 60,
        generateChat: ({ signal }) =>
          new Promise<LlmGenerateResult>((_resolve, reject) => {
            signal?.addEventListener(
              "abort",
              () => reject(signal.reason ?? new DOMException("Aborted", "AbortError")),
              { once: true }
            );
          }),
      }),
    (error: unknown) => {
      assert.ok(error instanceof PromptGenieError);
      assert.equal(error.statusCode, 504);
      assert.equal(error.code, "TIMEOUT");
      return true;
    }
  );
});

test("T16: [[lock]] blocks and lockedSegments survive byte-for-byte without delimiter leaks even if model drops placeholder", async () => {
  let sentUserMessage = "";
  const lockedCode = "  const EXACT_SQL = 'SELECT id FROM invoices WHERE status = $1';  ";

  // Case 1: Model preserves placeholder cleanly
  const normalResult = await upgradePromptWithGenie(
    {
      draftPrompt: `Optimize this query:\n[[lock]]${lockedCode}[[/lock]]\nand explain indexes.`,
      presetId: "code_spec",
      modelId: "gemini-3.8-flash",
    },
    {
      apiKey: "test-byok-key-1234567890",
      generateChat: async (params) => {
        sentUserMessage = String(params.messages[0]?.content ?? "");
        return {
          text: JSON.stringify({
            upgradedPrompt: "Optimize the SQL query below:\n__SARA_LOCK_0__\nDocument index plan.",
            notes: ["Preserved locked SQL"],
          }),
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
    }
  );

  assert.match(sentUserMessage, /__SARA_LOCK_0__/);
  assert.doesNotMatch(sentUserMessage, /\[\[lock\]\]/);
  assert.ok(normalResult.upgradedPrompt.includes(lockedCode));
  assert.doesNotMatch(normalResult.upgradedPrompt, /\[\[\/?lock\]\]/);
  assert.doesNotMatch(normalResult.upgradedPrompt, /__SARA_LOCK_0__/);

  // Case 2: Misbehaving model drops placeholder -> deterministic repair restores exact bytes
  const repairedResult = await upgradePromptWithGenie(
    {
      draftPrompt: "Update Sara-V4-BYOK docs for BrandTerm™.",
      lockedSegments: ["BrandTerm™"],
      presetId: "balanced",
      modelId: "gemini-3.8-flash",
    },
    {
      apiKey: "test-byok-key-1234567890",
      generateChat: async () => ({
        text: JSON.stringify({
          upgradedPrompt: "Update Sara-V4-BYOK documentation clearly.",
        }),
        modelUsed: "gemini-3.8-flash",
        providerUsed: "google",
      }),
    }
  );

  assert.ok(repairedResult.upgradedPrompt.includes("BrandTerm™"));
  assert.doesNotMatch(repairedResult.upgradedPrompt, /__SARA_LOCK_0__/);
});

test("T19: missFeedback injects targeted corrective refinement guidance into system prompt", async () => {
  let capturedSystem = "";
  const request = PromptGenieRequestSchema.parse({
    draftPrompt: "List deployment steps for Sara.",
    presetId: "structured",
    modelId: "gemini-3.8-flash",
    missFeedback: {
      reason: "missed_constraint",
      note: "Must include rollback verification",
    },
  });

  const response = await upgradePromptWithGenie(request, {
    apiKey: "test-byok-key-1234567890",
    generateChat: async (params) => {
      capturedSystem = params.systemInstruction;
      return {
        text: JSON.stringify({
          upgradedPrompt:
            "Objective: List deployment steps.\nNon-negotiable Constraints: Include rollback verification.",
          improvementTags: ["Constraints", "Verification"],
        }),
        modelUsed: "gemini-3.8-flash",
        providerUsed: "google",
      };
    },
  });

  assert.ok(capturedSystem.includes("POST-MISS CORRECTIVE REFINEMENT"));
  assert.ok(capturedSystem.includes("Diagnosed miss (missed_constraint)"));
  assert.ok(capturedSystem.includes("Must include rollback verification"));
  assert.match(response.upgradedPrompt, /rollback verification/i);
});
