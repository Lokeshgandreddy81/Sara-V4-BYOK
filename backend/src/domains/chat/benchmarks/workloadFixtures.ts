import type { ProviderId } from "@charan-interiors/contracts";

export type BenchmarkMode = "direct" | "auto" | "swarm";

export type BenchmarkWorkloadCategory =
  | "direct_qa"
  | "multi_angle_synthesis"
  | "workspace_evidence"
  | "unpriced_custom_model"
  | "steering_control"
  | "cancel_control";

export interface BenchmarkLatencyProfile {
  /** Simulated time to first byte / first evidence event (ms on fake clock). */
  ttfbMs: number;
  /** Simulated generation time per output token (ms on fake clock). */
  msPerOutputToken: number;
  /** Maximum deterministic seeded jitter added per provider call (ms). */
  jitterMs: number;
}

export interface BenchmarkWorkloadFixture {
  id: string;
  title: string;
  category: BenchmarkWorkloadCategory;
  prompt: string;
  /** Catalog model ID or "custom-model" for unpriced custom-model benchmarks. */
  model: string;
  providerId: ProviderId;
  customModel?: string;
  customProvider?: ProviderId;
  effort: "Low" | "Medium" | "High";
  /** Keywords that must appear in the final output for the outcome to be accepted. */
  expectedKeywords: readonly string[];
  /** Deterministic mocked response body per mode (or default across modes). */
  mockOutputByMode: Record<BenchmarkMode, string>;
  /** Deterministic mocked token usage per call. */
  mockUsage: {
    inputTokens: number;
    outputTokens: number;
  };
  latencyProfile: BenchmarkLatencyProfile;
  /** Optional deterministic steering probe for steering latency measurement. */
  steeringProbe?: {
    note: string;
    deliveryDelayMs: number;
    expectedKeyword: string;
  };
  /** Optional deterministic cancel probe for cancellation latency measurement. */
  cancelProbe?: {
    abortAfterMs: number;
    settlementDelayMs: number;
  };
}

export const BENCHMARK_MODE_TO_SWARM_MODE: Record<BenchmarkMode, "off" | "auto" | "swarm"> = {
  direct: "off",
  auto: "auto",
  swarm: "swarm",
};

/**
 * Fixed offline workload corpus for reproducible Direct vs. Auto vs. Swarm benchmarking.
 * Uses real catalog model IDs for priced workloads and an explicitly unpriced custom model
 * for unpriced-rate tracking. Never invents prices or limits.
 */
export const OFFLINE_BENCHMARK_WORKLOADS: readonly BenchmarkWorkloadFixture[] = [
  {
    id: "qa-fast-lookup",
    title: "Concise architecture lookup",
    category: "direct_qa",
    prompt: "Explain how SQLite WAL mode prevents readers from blocking writers.",
    model: "claude-sonnet-5.5",
    providerId: "anthropic",
    effort: "Low",
    expectedKeywords: ["wal", "readers", "writers"],
    mockOutputByMode: {
      direct:
        "SQLite WAL mode appends writes to a write-ahead log so readers do not block writers.",
      auto: "SQLite WAL mode appends writes to a write-ahead log so readers do not block writers.",
      swarm:
        "Verified conclusion: SQLite WAL mode appends writes to a write-ahead log so readers do not block writers.",
    },
    mockUsage: { inputTokens: 420, outputTokens: 110 },
    latencyProfile: { ttfbMs: 120, msPerOutputToken: 2, jitterMs: 15 },
  },
  {
    id: "synthesis-migration-plan",
    title: "Multi-angle database migration tradeoff analysis",
    category: "multi_angle_synthesis",
    prompt: "Compare dual-write vs. expand-contract migrations for zero-downtime schema rollouts.",
    model: "claude-sonnet-5.5",
    providerId: "anthropic",
    effort: "Medium",
    expectedKeywords: ["expand-contract", "rollback", "backfill"],
    mockOutputByMode: {
      direct: "Use expand-contract with an online backfill; dual-write complicates rollback.",
      auto: "Expand-contract isolates schema steps, supports safe backfill, and keeps rollback clean.",
      swarm:
        "Architecture + Risk synthesis: expand-contract avoids dual-write drift, verifies backfill integrity, and preserves instant rollback.",
    },
    mockUsage: { inputTokens: 1_200, outputTokens: 340 },
    latencyProfile: { ttfbMs: 180, msPerOutputToken: 2.5, jitterMs: 25 },
  },
  {
    id: "workspace-evidence-audit",
    title: "Grounded workspace audit with evidence citation",
    category: "workspace_evidence",
    prompt: "Audit the permission gate and verify how once vs. session approvals are scoped.",
    model: "gpt-6.2-sol",
    providerId: "openai",
    effort: "Medium",
    expectedKeywords: ["once", "session", "run"],
    mockOutputByMode: {
      direct: "Approvals support once and session scopes bound to the active run.",
      auto: "Evidence check: toolPermissionGate scopes once per action and session to the current run.",
      swarm:
        "Evidence-backed audit: toolPermissionGate enforces once per tool call and scopes session approvals strictly to the active run.",
    },
    mockUsage: { inputTokens: 1_850, outputTokens: 410 },
    latencyProfile: { ttfbMs: 160, msPerOutputToken: 2.2, jitterMs: 20 },
  },
  {
    id: "unpriced-custom-endpoint",
    title: "Custom unpriced model workload",
    category: "unpriced_custom_model",
    prompt: "Summarize retry backoff invariants for transient 5xx provider failures.",
    model: "custom-model",
    providerId: "openai",
    customModel: "bench-unpriced-v1",
    customProvider: "openai",
    effort: "Low",
    expectedKeywords: ["retry", "5xx", "backoff"],
    mockOutputByMode: {
      direct: "Transient 5xx responses retry once with bounded backoff and respect AbortSignal.",
      auto: "Transient 5xx responses retry once with bounded backoff and respect AbortSignal.",
      swarm:
        "Verified: transient 5xx responses retry once with bounded backoff and respect AbortSignal.",
    },
    mockUsage: { inputTokens: 640, outputTokens: 160 },
    latencyProfile: { ttfbMs: 140, msPerOutputToken: 2, jitterMs: 10 },
  },
  {
    id: "steering-mid-run",
    title: "Mid-run steering injection latency probe",
    category: "steering_control",
    prompt: "Review deployment checklist and incorporate live operator steering notes.",
    model: "claude-sonnet-5.5",
    providerId: "anthropic",
    effort: "Medium",
    expectedKeywords: ["canary", "rollback"],
    mockOutputByMode: {
      direct: "Deployment checklist updated with canary verification and rollback threshold.",
      auto: "Deployment checklist updated with canary verification and rollback threshold.",
      swarm:
        "Steered specialist applied canary verification and rollback threshold before synthesis.",
    },
    mockUsage: { inputTokens: 980, outputTokens: 240 },
    latencyProfile: { ttfbMs: 150, msPerOutputToken: 2, jitterMs: 15 },
    steeringProbe: {
      note: "Require canary verification before full rollout.",
      deliveryDelayMs: 45,
      expectedKeyword: "canary",
    },
  },
  {
    id: "cancel-active-run",
    title: "Active run cancellation latency probe",
    category: "cancel_control",
    prompt: "Run an exhaustive multi-file audit that will be cancelled mid-flight.",
    model: "gpt-6.2-sol",
    providerId: "openai",
    effort: "High",
    expectedKeywords: [],
    mockOutputByMode: {
      direct: "",
      auto: "",
      swarm: "",
    },
    mockUsage: { inputTokens: 500, outputTokens: 40 },
    latencyProfile: { ttfbMs: 200, msPerOutputToken: 3, jitterMs: 10 },
    cancelProbe: {
      abortAfterMs: 90,
      settlementDelayMs: 25,
    },
  },
];

export function evaluateWorkloadAcceptance(
  fixture: BenchmarkWorkloadFixture,
  outputText: string,
  cancelled: boolean
): boolean {
  if (fixture.cancelProbe) {
    return cancelled;
  }
  const normalized = outputText.toLowerCase();
  if (!normalized.trim()) return false;
  return fixture.expectedKeywords.every((kw) => normalized.includes(kw.toLowerCase()));
}
