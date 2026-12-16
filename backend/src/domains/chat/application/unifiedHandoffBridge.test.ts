import assert from "node:assert/strict";
import test from "node:test";
import {
  TYPED_HANDOFF_LIMITS,
  TypedHandoffContractSchema,
  type TypedHandoffContract,
} from "@charan-interiors/contracts";
import { EvidenceLedger } from "./evidenceLedger.js";
import type { SubagentRecord } from "./subagentPrimitives.js";
import {
  buildBatchConvergenceBrief,
  buildStructuredHandoffBlock,
  normalizeHandoffIds,
  validateAndRepairHandoffContract,
} from "./unifiedHandoffBridge.js";
import { resolveSameProviderFallbackModel } from "./swarmModelTier.js";

function makeRecord(
  overrides: Partial<SubagentRecord> & { conversationId: string }
): SubagentRecord {
  return {
    parentConversationId: "parent-1",
    parentAgentId: null,
    typeName: "research",
    role: "Auditor",
    modelTier: "inherit",
    resolvedModel: "claude-sonnet-4-6",
    workspaceMode: "inherit",
    workspaceDir: "/tmp/test",
    status: "completed",
    depth: 1,
    startedAt: 1_000,
    updatedAt: 2_000,
    descendantIds: [],
    logs: [],
    ...overrides,
  };
}

test("normalizeHandoffIds deduplicates and allows up to 8 upstream subagents", () => {
  const ids = normalizeHandoffIds([
    "sub-1",
    "sub-2",
    "sub-1",
    "sub-3",
    "sub-4",
    "sub-5",
    "sub-6",
    "sub-7",
    "sub-8",
    "sub-9",
  ]);
  assert.equal(ids.length, 8);
  assert.deepEqual(ids, ["sub-1", "sub-2", "sub-3", "sub-4", "sub-5", "sub-6", "sub-7", "sub-8"]);
});

test("buildStructuredHandoffBlock preserves 4 settled findings and flags 2 failed specialists as partial gaps", () => {
  const records = new Map<string, SubagentRecord>([
    [
      "sub-1",
      makeRecord({ conversationId: "sub-1", role: "API Auditor", summary: "SSE replay works." }),
    ],
    [
      "sub-2",
      makeRecord({ conversationId: "sub-2", role: "BYOK Auditor", summary: "Keys encrypted." }),
    ],
    [
      "sub-3",
      makeRecord({ conversationId: "sub-3", role: "DB Modeler", summary: "Locks verified." }),
    ],
    [
      "sub-4",
      makeRecord({
        conversationId: "sub-4",
        role: "UX Architect",
        summary: "No jank at 6+ panes.",
      }),
    ],
    [
      "sub-5",
      makeRecord({
        conversationId: "sub-5",
        role: "Chaos Reviewer",
        status: "failed",
        error: "Provider rate limit reached (429)",
      }),
    ],
    ["sub-6", makeRecord({ conversationId: "sub-6", role: "Cost Analyst", status: "killed" })],
  ]);

  const partial = buildStructuredHandoffBlock({
    handoffIds: ["sub-1", "sub-2", "sub-3", "sub-4", "sub-5", "sub-6"],
    getRecord: (id) => records.get(id),
    allowPartial: true,
  });

  assert.equal(partial.ok, true);
  assert.equal(partial.resolvedIds.length, 4);
  assert.equal(partial.missingIds.length, 2);
  assert.match(partial.context, /API Auditor/);
  assert.match(partial.context, /Partial Handoff Coverage Gap/);
  assert.match(partial.context, /Chaos Reviewer/);

  const strict = buildStructuredHandoffBlock({
    handoffIds: ["sub-1", "sub-5"],
    getRecord: (id) => records.get(id),
    allowPartial: false,
  });
  assert.equal(strict.ok, false);
});

test("buildBatchConvergenceBrief summarizes completed attribution and explicit failure gaps", () => {
  const records: SubagentRecord[] = [
    makeRecord({
      conversationId: "sub-1",
      role: "API Auditor",
      summary: "SSE + Last-Event-ID verified.",
    }),
    makeRecord({
      conversationId: "sub-2",
      role: "BYOK Auditor",
      summary: "Per-user envelope encryption.",
    }),
    makeRecord({
      conversationId: "sub-3",
      role: "Chaos Reviewer",
      status: "failed",
      error: "429 burst",
    }),
  ];

  const brief = buildBatchConvergenceBrief(records);
  assert.match(brief, /Completed \(2\/3\)/);
  assert.match(brief, /Coverage Gaps \/ Failed \(1\)/);
  assert.match(brief, /API Auditor/);
  assert.match(brief, /Chaos Reviewer \(failed\): 429 burst/);
  assert.match(brief, /never invent findings for specialists that did not complete/i);
});

test("resolveSameProviderFallbackModel selects a verified sibling model on the same provider", () => {
  const fallback = resolveSameProviderFallbackModel({
    currentModelId: "claude-opus-4-6",
    provider: "anthropic",
  });
  assert.ok(fallback);
  assert.notEqual(fallback, "claude-opus-4-6");

  const customFallback = resolveSameProviderFallbackModel({
    currentModelId: "custom-model",
    provider: "custom",
  });
  assert.equal(customFallback, null);
});

function makeContract(overrides: Partial<TypedHandoffContract> = {}): TypedHandoffContract {
  return {
    goal: "Audit session handling",
    findings: ["Session tokens rotate hourly via the refresh middleware."],
    verifiedFacts: [],
    openQuestions: [],
    artifacts: [],
    citations: [],
    confidence: "medium",
    nextOwner: "Lead",
    ...overrides,
  };
}

test("handoff validation drops citations the evidence ledger cannot back", () => {
  const ledger = new EvidenceLedger(0, () => 0);
  const ok = ledger.register({
    slotIndex: 0,
    capabilityId: "workspace_files",
    toolName: "read_file",
    sourceLabel: "src/auth.ts",
    excerpt: "rotate()",
    status: "ok",
  });
  const failed = ledger.register({
    slotIndex: 0,
    capabilityId: "workspace_files",
    toolName: "read_file",
    sourceLabel: "src/missing.ts",
    excerpt: "",
    status: "empty",
  });

  const result = validateAndRepairHandoffContract(
    makeContract({ citations: [ok.id, failed.id, "ev_s7_1", "[1]"] }),
    { evidenceLedger: ledger }
  );

  assert.deepEqual(result.contract.citations, [ok.id, "[1]"]);
  assert.equal(result.repaired, true);
});

test("vague handoffs are repaired from verified facts, or flagged and downgraded", () => {
  const repairedFromFacts = validateAndRepairHandoffContract(
    makeContract({ findings: ["Done."], verifiedFacts: ["[ev_s0_1] auth.ts: rotate()"] })
  );
  assert.deepEqual(repairedFromFacts.contract.findings, ["Verified: [ev_s0_1] auth.ts: rotate()"]);

  const fullQuestions = ["q1", "q2", "q3", "q4"];
  const ungrounded = validateAndRepairHandoffContract(
    makeContract({ findings: ["ok"], confidence: "high", openQuestions: fullQuestions }),
    { strictGrounding: true }
  );
  assert.equal(ungrounded.valid, false);
  assert.equal(ungrounded.contract.confidence, "low");
  // The grounding warning survives clamping even when open questions were already full.
  assert.match(ungrounded.contract.openQuestions[0] ?? "", /lacked grounded findings/);
  assert.equal(ungrounded.contract.openQuestions.length, TYPED_HANDOFF_LIMITS.openQuestions);
});

test("validated handoff contracts always fit the persisted swarm schema", () => {
  const long = "x".repeat(2_000);
  const result = validateAndRepairHandoffContract(
    makeContract({
      goal: long,
      nextOwner: long,
      findings: Array.from({ length: 20 }, () => long),
      verifiedFacts: Array.from({ length: 20 }, () => long),
      artifacts: Array.from({ length: 40 }, () => long),
      citations: Array.from({ length: 40 }, () => long),
    })
  );

  assert.equal(TypedHandoffContractSchema.safeParse(result.contract).success, true);
  assert.equal(result.contract.findings.length, TYPED_HANDOFF_LIMITS.findings);
});

test("strict grounding rejects only handoffs with nothing grounded, and never silently", () => {
  const records = new Map<string, SubagentRecord>([
    ["vague", makeRecord({ conversationId: "vague", role: "Vague", summary: "Done." })],
    [
      "analysis",
      makeRecord({
        conversationId: "analysis",
        role: "Analyst",
        summary: "Token refresh happens in middleware before every authenticated route.",
      }),
    ],
    [
      "cited",
      makeRecord({
        conversationId: "cited",
        role: "Cited",
        summary: "Done.",
        evidence: [
          {
            citation: "[1]",
            path: "src/auth.ts",
            startLine: 10,
            endLine: 12,
            verified: true,
          },
        ],
      }),
    ],
  ]);
  const getRecord = (id: string) => records.get(id);

  const partial = buildStructuredHandoffBlock({
    handoffIds: ["vague", "analysis", "cited"],
    getRecord,
    strictGrounding: true,
  });
  assert.equal(partial.ok, true);
  if (!partial.ok) return;
  assert.deepEqual(partial.resolvedIds, ["analysis", "cited"]);
  assert.deepEqual(Object.keys(partial.contracts), ["analysis", "cited"]);
  assert.match(partial.missingIds.join(" "), /Vague \(ungrounded handoff rejected/);
  assert.match(partial.context, /ungrounded handoff rejected/);
  assert.match(partial.contracts["cited"]!.findings[0] ?? "", /^Verified: \[1\]/);

  const strict = buildStructuredHandoffBlock({
    handoffIds: ["vague"],
    getRecord,
    allowPartial: false,
    strictGrounding: true,
  });
  assert.equal(strict.ok, false);
});
