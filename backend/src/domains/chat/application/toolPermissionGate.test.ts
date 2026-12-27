import test from "node:test";
import assert from "node:assert/strict";
import {
  AUTO_PERMISSION_RULES,
  buildLayeredPermissionPolicy,
  classifyToolAction,
  createPolicyFromRules,
  createRunPermissionCoordinator,
  evaluatePolicy,
  evaluatePolicyAll,
  evaluatePolicyLayers,
  fallbackPolicy,
  listPendingRunPermissions,
  matchWildcard,
  overridePolicy,
  resolvePermissionDecision,
  resolveRunPermission,
  type PermissionRule,
} from "./toolPermissionGate.js";
import {
  canonicalizeToolCall,
  computeToolCallSignature,
  createDoomLoopGuard,
} from "./doomLoopGuard.js";
import {
  FLASHCARDS_TOOL_NAMES,
  TEACHING_PRACTICE_TOOL_NAMES,
  type ChatPermissionRequest,
} from "@charan-interiors/contracts";
import { CODING_CHALLENGE_TOOL_NAMES } from "./codingChallengesTools.js";
import { SUGGEST_CONNECTOR_TOOL } from "./connectorSuggestion.js";
import { DEBUG_LAB_TOOL_NAMES } from "./debugLabTools.js";
import { SQL_LAB_TOOL_NAMES } from "./sqlLabTools.js";
import { TEACHBACK_TOOL_NAMES } from "./teachbackTools.js";

test("matchWildcard supports prefix, suffix, globstar, trailing space args, and separator normalization", () => {
  assert.equal(matchWildcard("src/app.ts", "*"), true);
  assert.equal(matchWildcard("src/app.ts", "src/*"), true);
  assert.equal(matchWildcard("src/nested/app.ts", "*.ts"), true);
  assert.equal(matchWildcard("src/nested/app.ts", "src/**/*.ts"), true);
  assert.equal(matchWildcard("src/app.ts", "src/**/*.ts"), true);
  assert.equal(matchWildcard("other/app.ts", "src/**/*.ts"), false);

  assert.equal(matchWildcard(".env", "**/.env*"), true);
  assert.equal(matchWildcard("backend/.env.local", "**/.env*"), true);
  assert.equal(matchWildcard("src/env.ts", "**/.env*"), false);

  assert.equal(matchWildcard("git status", "git status *"), true);
  assert.equal(matchWildcard("git status --short", "git status *"), true);
  assert.equal(matchWildcard("git push", "git status *"), false);

  assert.equal(matchWildcard("src\\domain\\file.ts", "src/domain/*.ts"), true);
  assert.equal(matchWildcard("README.md", "readme.md", true), true);
  assert.equal(matchWildcard("README.md", "readme.md", false), process.platform === "win32");
});

test("policy layers enforce last-match-wins override, higher-precedence deny, and fallback approvals", () => {
  const defaults: PermissionRule[] = [
    { action: "read_only", resource: "*", effect: "allow" },
    { action: "workspace_write", resource: "*", effect: "ask" },
    { action: "sandbox_exec", resource: "*", effect: "ask" },
  ];
  const agentRole: PermissionRule[] = [
    { action: "workspace_write", resource: "docs/*", effect: "allow" },
    { action: "workspace_write", resource: "docs/locked.md", effect: "deny" },
    { action: "sandbox_exec", resource: "npm test*", effect: "allow" },
  ];
  const denyOverrides: PermissionRule[] = [
    { action: "workspace_write", resource: "**/.env*", effect: "deny" },
    { action: "sandbox_exec", resource: "rm -rf *", effect: "deny" },
  ];
  const sessionApprovals: PermissionRule[] = [
    { action: "workspace_write", resource: "src/index.ts", effect: "allow" },
    { action: "workspace_write", resource: "docs/locked.md", effect: "allow" },
    { action: "workspace_write", resource: ".env", effect: "allow" },
  ];

  const layers = { defaults, agentRole, denyOverrides, sessionApprovals };

  assert.equal(evaluatePolicyLayers(layers, "read_only", "package.json").effect, "allow");
  assert.equal(evaluatePolicyLayers(layers, "workspace_write", "docs/guide.md").effect, "allow");

  // Higher-precedence deny in agentRole or denyOverrides beats both lower allow and session fallback allow.
  assert.equal(evaluatePolicyLayers(layers, "workspace_write", "docs/locked.md").effect, "deny");
  assert.equal(evaluatePolicyLayers(layers, "workspace_write", ".env").effect, "deny");
  assert.equal(evaluatePolicyLayers(layers, "sandbox_exec", "rm -rf /").effect, "deny");

  // Session fallback settles "ask" -> "allow" only for approved resources, leaving unapproved resources as "ask".
  assert.equal(evaluatePolicyLayers(layers, "workspace_write", "src/index.ts").effect, "allow");
  assert.equal(evaluatePolicyLayers(layers, "workspace_write", "src/other.ts").effect, "ask");

  // Unmatched actions fail closed to "ask".
  const policy = buildLayeredPermissionPolicy(layers);
  assert.equal(evaluatePolicy(policy, "unknown_action", "target").effect, "ask");
  assert.equal(
    evaluatePolicyAll(policy, "workspace_write", ["docs/guide.md", "docs/locked.md"]),
    "deny"
  );
  assert.equal(
    evaluatePolicyAll(policy, "workspace_write", ["docs/guide.md", "src/other.ts"]),
    "ask"
  );
  assert.equal(
    evaluatePolicyAll(policy, "workspace_write", ["docs/guide.md", "src/index.ts"]),
    "allow"
  );

  // Direct composable operators: fallback never overrides deny/allow, override is last-match-wins.
  const composed = fallbackPolicy(
    overridePolicy(
      createPolicyFromRules([{ action: "workspace_write", resource: "*", effect: "ask" }]),
      [{ action: "workspace_write", resource: "secret/*", effect: "deny" }]
    ),
    createPolicyFromRules([{ action: "workspace_write", resource: "*", effect: "allow" }])
  );
  assert.equal(evaluatePolicy(composed, "workspace_write", "secret/key.txt").effect, "deny");
  assert.equal(evaluatePolicy(composed, "workspace_write", "public/a.txt").effect, "allow");

  // Case-insensitive path check for Windows-style paths regardless of host OS.
  const winPolicy = createPolicyFromRules([
    { action: "read_only", resource: "C:/Workspace/*.env", effect: "deny" },
  ]);
  assert.equal(evaluatePolicy(winPolicy, "read_only", "c:\\workspace\\SECRET.ENV").effect, "deny");
});

test("classifyToolAction maps read-only, write, bash, MCP/network, and project/chapter tools accurately", () => {
  const readTools: Array<[string, Record<string, unknown>, string]> = [
    ["Read", { path: "README.md" }, "README.md"],
    ["read_file", { path: "src/index.ts" }, "src/index.ts"],
    ["list_files", { path: "src" }, "src"],
    ["search_files", { query: "router", path: "backend" }, "backend"],
    ["list_documents", {}, "attached_documents"],
    ["search_documents", { query: "deposit", document: "Lease.pdf" }, "Lease.pdf"],
    ["read_document_pages", { document: "Lease.pdf", startPage: 3 }, "Lease.pdf"],
    ["Glob", { pattern: "**/*.ts" }, "**/*.ts"],
    ["grep", { pattern: "TODO", path: "src" }, "src"],
    ["Skill", { skill: "design-critique" }, "design-critique"],
    ["read_skill", { skill: "code-review" }, "code-review"],
    ["web_search", { query: "vitest node test" }, "vitest node test"],
    ["load_ui_schema", { schema: "composite_presentation" }, "composite_presentation"],
    ["read_scratch", { path: "notes.md" }, "notes.md"],
    ["list_scratch", { fromAgentId: "analyst-1" }, "analyst-1"],
    ["swarm_board_read", {}, "swarm_board"],
  ];

  for (const [toolName, input, expectedResource] of readTools) {
    const classified = classifyToolAction(toolName, input);
    assert.equal(classified.action, "read_only", `Expected read_only for ${toolName}`);
    assert.equal(classified.sandboxScope, "read_only");
    assert.equal(classified.resource, expectedResource);
    assert.ok(classified.summary.length > 0);
  }

  for (const [toolName, input, expectedResource] of [
    ["Write", { path: "src/new.ts", content: "hi" }, "src/new.ts"],
    ["Edit", { file_path: "src/app.ts" }, "src/app.ts"],
    ["write_scratch", { path: "draft.md", content: "ok" }, "draft.md"],
    ["SendUserFile", { path: "report.pdf" }, "report.pdf"],
  ] as const) {
    const classified = classifyToolAction(toolName, input);
    assert.equal(classified.action, "workspace_write");
    assert.equal(classified.actionKind, "workspace_write");
    assert.equal(classified.sandboxScope, "workspace");
    assert.equal(classified.resource, expectedResource);
  }

  const bash = classifyToolAction("Bash", { command: "  npm test -- --watch  " });
  assert.equal(bash.action, "sandbox_exec");
  assert.equal(bash.actionKind, "sandbox_exec");
  assert.equal(bash.sandboxScope, "workspace");
  assert.equal(bash.resource, "npm test -- --watch");

  const mcp = classifyToolAction("mcp_github_create_issue", { title: "Bug" });
  assert.equal(mcp.action, "external_call");
  assert.equal(mcp.actionKind, "external_call");
  assert.equal(mcp.sandboxScope, "external");
  assert.equal(mcp.resource, "mcp_github_create_issue");

  const browser = classifyToolAction("browser_navigate", { url: "https://example.com/docs" });
  assert.equal(browser.action, "external_call");
  assert.equal(browser.actionKind, "external_call");
  assert.equal(browser.sandboxScope, "external");
  assert.equal(browser.resource, "https://example.com/docs");

  const projectMut = classifyToolAction("project_update", { projectId: "proj-42" });
  assert.equal(projectMut.action, "project_mutation");
  assert.equal(projectMut.actionKind, "project_mutation");
  assert.equal(projectMut.sandboxScope, "workspace");
  assert.equal(projectMut.resource, "proj-42");

  const chapterMut = classifyToolAction("chapter_edit", { chapterId: "chap-7" });
  assert.equal(chapterMut.action, "chapter_mutation");
  assert.equal(chapterMut.actionKind, "chapter_mutation");
  assert.equal(chapterMut.sandboxScope, "workspace");
  assert.equal(chapterMut.resource, "chap-7");

  const projectRead = classifyToolAction("project_health", { projectId: "proj-42" });
  assert.equal(projectRead.action, "read_only");
  assert.equal(projectRead.sandboxScope, "read_only");
});

test("studying with Sara never asks for permission", async () => {
  const coordinator = createRunPermissionCoordinator({ runId: "run-study", ownerId: "user-1" });
  try {
    for (const tool of [
      ...TEACHING_PRACTICE_TOOL_NAMES,
      ...FLASHCARDS_TOOL_NAMES,
      ...TEACHBACK_TOOL_NAMES,
      ...CODING_CHALLENGE_TOOL_NAMES,
      ...DEBUG_LAB_TOOL_NAMES,
      ...SQL_LAB_TOOL_NAMES,
      SUGGEST_CONNECTOR_TOOL,
      "publish_artifact",
    ]) {
      assert.deepEqual(await coordinator.evaluateToolCall(tool, {}), { decision: "allow" }, tool);
    }
  } finally {
    coordinator.dispose();
  }
});

test("grading asks first where it may start programs on the server", (t) => {
  const before = process.env["SARA_CODING_PROCESS_RUNNER"];
  t.after(() => {
    if (before === undefined) delete process.env["SARA_CODING_PROCESS_RUNNER"];
    else process.env["SARA_CODING_PROCESS_RUNNER"] = before;
  });
  process.env["SARA_CODING_PROCESS_RUNNER"] = "enabled";
  assert.equal(classifyToolAction("grade_coding_submission").action, "sandbox_exec");
  assert.equal(classifyToolAction("grade_debug_patch").action, "sandbox_exec");
  assert.equal(classifyToolAction("quiz").action, "orchestration_control");
});

test("classifyToolAction treats run_workflow as code execution (sandbox_exec)", () => {
  const classified = classifyToolAction("run_workflow", {
    Description: "Audit the repository",
    Script: "print('hi')",
  });
  assert.equal(classified.action, "sandbox_exec");
  assert.equal(classified.actionKind, "sandbox_exec");
  assert.equal(classified.sandboxScope, "workspace");
  assert.equal(classified.resource, "Audit the repository");
  assert.match(classified.summary, /Run Python workflow/);
});

test("classifyToolAction requires user approval for scheduled workflow creation (schedule)", () => {
  const classified = classifyToolAction("schedule", {
    Prompt: "Nightly audit",
    CronExpression: "0 2 * * *",
  });
  assert.notEqual(classified.action, "orchestration_control");
  assert.equal(classified.action, "workspace_write");
  assert.equal(classified.actionKind, "workspace_write");
  assert.equal(classified.sandboxScope, "workspace");
  assert.match(classified.summary, /Schedule workflow/);
});

test("createRunPermissionCoordinator handles allow, deny, ask suspension, session remember, and owner checks", async () => {
  const emitted: ChatPermissionRequest[] = [];
  const coordinator = createRunPermissionCoordinator({
    runId: "run-perm-001",
    ownerId: "user-alice",
    rules: [
      { action: "workspace_write", resource: "**/.env*", effect: "deny" },
      { action: "external_call", resource: "mcp_github_*", effect: "allow" },
    ],
    onAskPermission: (req) => {
      emitted.push(req);
    },
  });

  try {
    // 1. Default read-only allow and rule-based external allow
    assert.deepEqual(await coordinator.evaluateToolCall("Read", { path: "src/app.ts" }), {
      decision: "allow",
    });
    assert.deepEqual(
      await coordinator.evaluateToolCall("mcp_github_list_issues", { repo: "peers/journal" }),
      { decision: "allow" }
    );
    assert.equal(emitted.length, 0);

    // 2. Policy deny does not emit a prompt
    const denied = await coordinator.evaluateToolCall("Write", {
      path: "config/.env",
      content: "SECRET=1",
    });
    assert.equal(denied.decision, "deny");
    assert.equal(emitted.length, 0);

    // 3. Interactive "ask" suspends until owner resolves ("once")
    const oncePromise = coordinator.evaluateToolCall("Write", {
      path: "src/once.ts",
      content: "export const x = 1;",
    });
    assert.equal(emitted.length, 1);
    const req1 = emitted[0]!;
    assert.match(req1.id, /^[a-z0-9][a-z0-9_-]{0,48}$/);
    assert.equal(req1.actionKind, "workspace_write");
    assert.equal(req1.sandboxScope, "workspace");
    assert.equal(req1.target, "src/once.ts");
    assert.ok(req1.title.length > 0 && req1.summary.length > 0);

    // Wrong owner or unknown run/permission returns unauthorized / not_found
    assert.equal(
      resolveRunPermission({
        runId: "run-perm-001",
        ownerId: "user-mallory",
        permissionId: req1.id,
        approved: true,
      }),
      "unauthorized"
    );
    assert.equal(
      resolveRunPermission({
        runId: "missing-run",
        ownerId: "user-alice",
        permissionId: req1.id,
        approved: true,
      }),
      "not_found"
    );
    assert.equal(
      resolveRunPermission({
        runId: "run-perm-001",
        ownerId: "user-alice",
        permissionId: "perm-missing",
        approved: true,
      }),
      "not_found"
    );

    // Valid owner resolves once
    assert.equal(
      resolvePermissionDecision({
        runId: "run-perm-001",
        ownerId: "user-alice",
        permissionId: req1.id,
        approved: true,
        rememberScope: "once",
      }),
      "resolved"
    );
    assert.deepEqual(await oncePromise, { decision: "allow" });

    // Resolving an already-settled prompt returns not_found
    assert.equal(
      resolveRunPermission({
        runId: "run-perm-001",
        ownerId: "user-alice",
        permissionId: req1.id,
        approved: true,
      }),
      "not_found"
    );

    // Next call to src/once.ts still prompts because rememberScope was "once"
    const secondOncePromise = coordinator.evaluateToolCall("Write", {
      path: "src/once.ts",
      content: "export const x = 2;",
    });
    assert.equal(emitted.length, 2);
    const req2 = emitted[1]!;
    assert.equal(
      resolveRunPermission({
        runId: "run-perm-001",
        ownerId: "user-alice",
        permissionId: req2.id,
        approved: false,
      }),
      "resolved"
    );
    const declined = await secondOncePromise;
    assert.equal(declined.decision, "deny");

    // 4. Interactive "ask" with rememberScope: "session" avoids re-prompting for exact resource
    //    and safely avoids wildcard expansion on commands containing `*`.
    const bashPromise = coordinator.evaluateToolCall("Bash", { command: "echo *" });
    assert.equal(emitted.length, 3);
    const req3 = emitted[2]!;
    assert.equal(req3.actionKind, "sandbox_exec");
    assert.equal(
      resolveRunPermission({
        runId: "run-perm-001",
        ownerId: "user-alice",
        permissionId: req3.id,
        approved: true,
        rememberScope: "session",
      }),
      "resolved"
    );
    assert.deepEqual(await bashPromise, { decision: "allow" });

    // Re-running identical command does NOT prompt again
    assert.deepEqual(await coordinator.evaluateToolCall("Bash", { command: "echo *" }), {
      decision: "allow",
    });
    assert.equal(emitted.length, 3);

    // Different command still prompts (no wildcard glob leak from `echo *`)
    const otherBashPromise = coordinator.evaluateToolCall("Bash", { command: "echo /etc/passwd" });
    assert.equal(emitted.length, 4);
    resolveRunPermission({
      runId: "run-perm-001",
      ownerId: "user-alice",
      permissionId: emitted[3]!.id,
      approved: false,
    });
    assert.equal((await otherBashPromise).decision, "deny");
  } finally {
    coordinator.dispose();
  }

  assert.equal(
    resolveRunPermission({
      runId: "run-perm-001",
      ownerId: "user-alice",
      permissionId: "any",
      approved: true,
    }),
    "not_found"
  );
});

test("createRunPermissionCoordinator handles abort signal, timeout safety, missing ask handler, and dispose", async () => {
  // Missing onAskPermission fails closed
  const headless = createRunPermissionCoordinator({
    runId: "run-headless-1",
    ownerId: "user-1",
  });
  const headlessRes = await headless.evaluateToolCall("Bash", { command: "ls" });
  assert.equal(headlessRes.decision, "deny");
  headless.dispose();

  // AbortSignal pre-aborted & mid-flight abort
  const emitted: ChatPermissionRequest[] = [];
  const abortable = createRunPermissionCoordinator({
    runId: "run-abort-1",
    ownerId: "user-1",
    approvalTimeoutMs: 5_000,
    onAskPermission: (req) => emitted.push(req),
  });

  const preAborted = new AbortController();
  preAborted.abort();
  const preRes = await abortable.evaluateToolCall(
    "Bash",
    { command: "pwd" },
    { signal: preAborted.signal }
  );
  assert.equal(preRes.decision, "deny");
  assert.equal(emitted.length, 0);

  const inFlight = new AbortController();
  const pendingPromise = abortable.evaluateToolCall(
    "Bash",
    { command: "pwd" },
    { signal: inFlight.signal }
  );
  assert.equal(emitted.length, 1);
  inFlight.abort();
  const abortRes = await pendingPromise;
  assert.equal(abortRes.decision, "deny");
  assert.equal(
    resolveRunPermission({
      runId: "run-abort-1",
      ownerId: "user-1",
      permissionId: emitted[0]!.id,
      approved: true,
    }),
    "not_found"
  );
  abortable.dispose();

  // Timeout safety
  const timed = createRunPermissionCoordinator({
    runId: "run-timeout-1",
    ownerId: "user-1",
    approvalTimeoutMs: 25,
    onAskPermission: () => {},
  });
  const timedRes = await timed.evaluateToolCall("Write", { path: "a.txt", content: "1" });
  assert.equal(timedRes.decision, "deny");
  assert.match(timedRes.reason, /timed out/i);
  timed.dispose();

  // Dispose settles any active pending wait
  const disposable = createRunPermissionCoordinator({
    runId: "run-dispose-1",
    ownerId: "user-1",
    onAskPermission: () => {},
  });
  const waitOnDispose = disposable.evaluateToolCall("Write", { path: "b.txt", content: "2" });
  disposable.dispose();
  const disposedRes = await waitOnDispose;
  assert.equal(disposedRes.decision, "deny");
});

test("doomLoopGuard canonicalizes arguments, blocks repetitive calls and consecutive errors, and resets cleanly", () => {
  // Canonicalization & hash equivalence
  const sig1 = computeToolCallSignature("search_files", {
    a: 1,
    b: 2,
    nested: { z: true, a: "ok" },
    ignored: undefined,
  });
  const sig2 = computeToolCallSignature("search_files", {
    nested: { a: "ok", z: true },
    b: 2,
    a: 1,
  });
  assert.equal(sig1, sig2);
  assert.equal(
    canonicalizeToolCall("Read", { b: 2, a: 1 }),
    canonicalizeToolCall("Read", { a: 1, b: 2 })
  );
  assert.notEqual(
    computeToolCallSignature("Read", { path: "a.ts" }),
    computeToolCallSignature("Write", { path: "a.ts" })
  );

  // Blocks once identical calls reach maxIdenticalCalls (default 3)
  const guard = createDoomLoopGuard();
  for (let i = 0; i < 3; i += 1) {
    const input =
      i % 2 === 0 ? { path: "README.md", startLine: 1 } : { startLine: 1, path: "README.md" };
    assert.equal(guard.checkBeforeExecute("Read", input).blocked, false);
    guard.recordResult("Read", input, false);
  }
  assert.deepEqual(guard.getStats("Read", { path: "README.md", startLine: 1 }), {
    count: 3,
    consecutiveErrors: 0,
  });
  assert.equal(guard.getConsecutiveStreak().count, 3);

  const blockedByCount = guard.checkBeforeExecute("Read", { startLine: 1, path: "README.md" });
  assert.equal(blockedByCount.blocked, true);
  assert.match(blockedByCount.reason ?? "", /inspect|another approach/i);

  // Different args are not blocked
  assert.equal(
    guard.checkBeforeExecute("Read", { path: "README.md", startLine: 50 }).blocked,
    false
  );

  // Blocks once consecutive identical failing calls reach maxConsecutiveErrors (default 2)
  const errorGuard = createDoomLoopGuard({ maxIdenticalCalls: 5, maxConsecutiveErrors: 2 });
  assert.equal(errorGuard.checkBeforeExecute("Bash", { command: "npm test" }).blocked, false);
  errorGuard.recordResult("Bash", { command: "npm test" }, true);
  assert.equal(errorGuard.checkBeforeExecute("Bash", { command: "npm test" }).blocked, false);
  errorGuard.recordResult("Bash", { command: "npm test" }, true);

  const blockedByErrors = errorGuard.checkBeforeExecute("Bash", { command: "npm test" });
  assert.equal(blockedByErrors.blocked, true);
  assert.match(blockedByErrors.reason ?? "", /failed 2 consecutive/i);
  assert.match(blockedByErrors.reason ?? "", /inspect|different tool|approach/i);

  // Success resets consecutiveErrors streak
  const recoveryGuard = createDoomLoopGuard({ maxIdenticalCalls: 4, maxConsecutiveErrors: 2 });
  recoveryGuard.recordResult("Bash", { command: "npm build" }, true);
  recoveryGuard.recordResult("Bash", { command: "npm build" }, false);
  assert.equal(recoveryGuard.checkBeforeExecute("Bash", { command: "npm build" }).blocked, false);
  assert.equal(recoveryGuard.getStats("Bash", { command: "npm build" }).consecutiveErrors, 0);

  recoveryGuard.recordResult("Bash", { command: "npm build" }, true);
  assert.equal(recoveryGuard.checkBeforeExecute("Bash", { command: "npm build" }).blocked, false);
  recoveryGuard.recordResult("Bash", { command: "npm build" }, true);
  assert.equal(recoveryGuard.checkBeforeExecute("Bash", { command: "npm build" }).blocked, true);

  recoveryGuard.reset();
  assert.equal(recoveryGuard.checkBeforeExecute("Bash", { command: "npm build" }).blocked, false);
  assert.equal(recoveryGuard.getConsecutiveStreak().count, 0);
});

test("AUTO_PERMISSION_RULES allows project, chapter, and bulk mutations without onAskPermission", async () => {
  const coordinator = createRunPermissionCoordinator({
    runId: "auto-scoped-mutations-1",
    ownerId: "user-1",
    rules: AUTO_PERMISSION_RULES,
  });

  try {
    for (const [toolName, input] of [
      ["project_update", { projectId: "proj-1", title: "Renamed" }],
      ["chapter_update", { chapterId: "chap-1", title: "Edited" }],
      ["bulk_update", { target: "chapters", count: 3 }],
    ] as const) {
      const outcome = await coordinator.evaluateToolCall(
        toolName,
        input as unknown as Record<string, unknown>
      );
      assert.equal(outcome.decision, "allow", `Expected ${toolName} to be allowed in auto mode`);
    }
  } finally {
    coordinator.dispose();
  }
});

test("listPendingRunPermissions filters by ownerId/runId and resolveRunPermission supports authenticatedBySession", async () => {
  const askedA: ChatPermissionRequest[] = [];
  const askedB: ChatPermissionRequest[] = [];
  const coordA = createRunPermissionCoordinator({
    runId: "inbox-run-a",
    ownerId: "owner-a",
    steerToken: "secret-a",
    onAskPermission: (req) => askedA.push(req),
  });
  const coordB = createRunPermissionCoordinator({
    runId: "inbox-run-b",
    ownerId: "owner-b",
    steerToken: "secret-b",
    onAskPermission: (req) => askedB.push(req),
  });

  try {
    const pendingA = coordA.evaluateToolCall("Bash", { command: "npm test" });
    const pendingB = coordB.evaluateToolCall("Bash", { command: "ls" });
    assert.equal(askedA.length, 1);
    assert.equal(askedB.length, 1);

    const listA = listPendingRunPermissions("owner-a");
    assert.equal(listA.length, 1);
    assert.equal(listA[0]?.runId, "inbox-run-a");
    assert.equal(listA[0]?.permissionId, askedA[0]!.id);
    assert.equal(listA[0]?.target, "npm test");

    assert.equal(listPendingRunPermissions("owner-a", "inbox-run-b").length, 0);

    // Wrong steerToken is still rejected even with authenticatedBySession: true
    assert.equal(
      resolveRunPermission({
        runId: "inbox-run-a",
        ownerId: "owner-a",
        steerToken: "wrong-token",
        authenticatedBySession: true,
        permissionId: askedA[0]!.id,
        approved: true,
      }),
      "unauthorized"
    );

    // Signed-in owner without steerToken can resolve via authenticatedBySession
    assert.equal(
      resolveRunPermission({
        runId: "inbox-run-a",
        ownerId: "owner-a",
        authenticatedBySession: true,
        permissionId: askedA[0]!.id,
        approved: true,
        rememberScope: "session",
      }),
      "resolved"
    );
    assert.equal((await pendingA).decision, "allow");

    // Non-owner cannot resolve
    assert.equal(
      resolveRunPermission({
        runId: "inbox-run-b",
        ownerId: "owner-a",
        authenticatedBySession: true,
        permissionId: askedB[0]!.id,
        approved: true,
      }),
      "unauthorized"
    );
    coordB.dispose();
    assert.equal((await pendingB).decision, "deny");
  } finally {
    coordA.dispose();
    coordB.dispose();
  }
});

test("a connector's own mid-call question asks the user every time and is never remembered", async () => {
  const emitted: ChatPermissionRequest[] = [];
  const coordinator = createRunPermissionCoordinator({
    runId: "run-confirm-001",
    ownerId: "user-alice",
    // Even an allow-everything rule must not answer a connector's question for the user.
    rules: [{ action: "external_call", resource: "*", effect: "allow" }],
    onAskPermission: (req) => {
      emitted.push(req);
    },
  });
  try {
    const ask = () =>
      coordinator.confirmServerAction({
        server: "Gmail",
        tool: "send_message",
        message: "Send this email to dana@example.com?",
      });
    const first = ask();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0]!.title, "Gmail asks you to confirm");
    assert.equal(emitted[0]!.summary, "Send this email to dana@example.com?");
    assert.equal(emitted[0]!.target, "Gmail: send_message");
    coordinator.resolvePermissionDecision({
      permissionId: emitted[0]!.id,
      approved: true,
      rememberScope: "session",
    });
    assert.equal(await first, true);

    // "Remember for the session" does not carry over: the next question is asked again.
    const second = ask();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(emitted.length, 2);
    coordinator.resolvePermissionDecision({ permissionId: emitted[1]!.id, approved: false });
    assert.equal(await second, false);
  } finally {
    coordinator.dispose();
  }

  const headless = createRunPermissionCoordinator({ runId: "run-confirm-002", ownerId: "u" });
  assert.equal(
    await headless.confirmServerAction({ server: "Gmail", tool: "send_message", message: "?" }),
    false,
    "with no one to ask, the answer is no"
  );
  headless.dispose();
});

test("a connector's form reaches the user, and only answers that fit the form go back", async () => {
  const emitted: ChatPermissionRequest[] = [];
  const coordinator = createRunPermissionCoordinator({
    runId: "run-form-001",
    ownerId: "user-alice",
    onAskPermission: (req) => {
      emitted.push(req);
    },
  });
  try {
    const answer = coordinator.requestServerForm({
      server: "Linear",
      tool: "create_issue",
      message: "Which team should own this issue?",
      fields: [
        {
          name: "team",
          kind: "choice",
          multiple: false,
          required: true,
          options: [
            { value: "eng", label: "Engineering" },
            { value: "ops", label: "Operations" },
          ],
        },
      ],
    });
    await new Promise((resolve) => setImmediate(resolve));
    const request = emitted[0]!;
    assert.equal(request.title, "Linear needs some information");
    assert.equal(request.oneTime, true);
    assert.equal(request.form?.fields[0]?.name, "team");
    assert.ok(request.details?.some((line) => /Never enter passwords/.test(line)));

    // An answer that doesn't fit leaves the request open for another try.
    assert.equal(
      coordinator.resolvePermissionDecision({
        permissionId: request.id,
        approved: true,
        formValues: { team: "finance" },
      }),
      "invalid_form"
    );
    assert.equal(
      coordinator.resolvePermissionDecision({
        permissionId: request.id,
        approved: true,
        formValues: { team: "eng", extra: "dropped" },
      }),
      "resolved"
    );
    assert.deepEqual(await answer, { action: "accept", content: { team: "eng" } });

    const declined = coordinator.requestServerForm({
      server: "Linear",
      tool: "create_issue",
      message: "?",
      fields: [{ name: "note", kind: "text", required: false }],
    });
    await new Promise((resolve) => setImmediate(resolve));
    coordinator.resolvePermissionDecision({ permissionId: emitted[1]!.id, approved: false });
    assert.deepEqual(await declined, { action: "decline" });
  } finally {
    coordinator.dispose();
  }
});

test("in Auto mode Sara's tools need no prompt, but a connector's own question still reaches the user", async () => {
  const toUser: ChatPermissionRequest[] = [];
  const coordinator = createRunPermissionCoordinator({
    runId: "run-auto-001",
    ownerId: "user-alice",
    rules: [{ action: "external_call", resource: "*", effect: "allow" }],
    onAskServer: (req) => {
      toUser.push(req);
    },
  });
  try {
    assert.equal(coordinator.interactive, false, "tool calls are not asked about");
    assert.deepEqual(await coordinator.evaluateToolCall("mcp_gmail_send_message", {}), {
      decision: "allow",
    });
    assert.equal(toUser.length, 0);

    const confirmed = coordinator.confirmServerAction({
      server: "Gmail",
      tool: "send_message",
      message: "Send this email?",
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(toUser.length, 1);
    assert.equal(toUser[0]!.oneTime, true);
    assert.equal(toUser[0]!.needsUser, true);
    coordinator.resolvePermissionDecision({ permissionId: toUser[0]!.id, approved: true });
    assert.equal(await confirmed, true);
  } finally {
    coordinator.dispose();
  }
});

test("knowledge grounding lookup tools are classified as read_only and auto-allowed under default rules", async () => {
  const coordinator = createRunPermissionCoordinator({
    runId: "run-knowledge-grounding-001",
    ownerId: "user-alice",
  });
  try {
    assert.deepEqual(
      await coordinator.evaluateToolCall("lookup_roadmap_node", { topic: "Docker" }),
      { decision: "allow" }
    );
    assert.deepEqual(
      await coordinator.evaluateToolCall("lookup_benchmark_data", { query: "Claude" }),
      { decision: "allow" }
    );
    assert.deepEqual(await coordinator.evaluateToolCall("memory_search", { query: "postgres" }), {
      decision: "allow",
    });
    assert.deepEqual(
      await coordinator.evaluateToolCall("search_project_knowledge", { query: "architecture" }),
      { decision: "allow" }
    );
    assert.deepEqual(await coordinator.evaluateToolCall("list_plugin_workflows", {}), {
      decision: "allow",
    });
    assert.deepEqual(
      await coordinator.evaluateToolCall("run_plugin_workflow", {
        pluginId: "web-research",
        target: "React 19",
      }),
      { decision: "allow" }
    );
    assert.deepEqual(
      await coordinator.evaluateToolCall("run_custom_workflow", {
        workflowId: "wf-1",
        target: "Release notes",
      }),
      { decision: "allow" }
    );
    assert.deepEqual(
      await coordinator.evaluateToolCall("compare_roadmaps", { leftId: "a", rightId: "b" }),
      { decision: "allow" }
    );
    assert.deepEqual(
      await coordinator.evaluateToolCall("memory_save", { content: "Prefer concise diffs." }),
      { decision: "allow" }
    );
    assert.deepEqual(await coordinator.evaluateToolCall("memory_delete", { id: "mem_1" }), {
      decision: "allow",
    });
  } finally {
    coordinator.dispose();
  }
});

for (const mode of ["ask", "auto"] as const) {
  test(`in ${mode} mode a command asks about each site that the user has not allowed yet`, async () => {
    const runId = `sites-${mode}`;
    const asked: ChatPermissionRequest[] = [];
    const answers: Array<{ approved: boolean; rememberScope?: "session" }> = [];
    const onAsk = (request: ChatPermissionRequest) => {
      asked.push(request);
      const answer = answers.shift()!;
      queueMicrotask(() =>
        resolveRunPermission({ runId, ownerId: "user-a", permissionId: request.id, ...answer })
      );
    };
    const coordinator = createRunPermissionCoordinator({
      runId,
      ownerId: "user-a",
      onAskServer: onAsk,
      ...(mode === "ask" ? { onAskPermission: onAsk } : { rules: AUTO_PERMISSION_RULES }),
    });
    const run = async (command: string, sites?: string[]) =>
      (await coordinator.evaluateToolCall("Bash", { command, ...(sites ? { sites } : {}) }))
        .decision;
    try {
      answers.push({ approved: false });
      assert.equal(await run("git clone x", ["https://GitHub.com/a"]), "deny");
      assert.equal(asked[0]!.target, "github.com");
      assert.equal(asked[0]!.summary, "Reach github.com with: git clone x");
      assert.equal(asked[0]!.sandboxScope, "external");
      assert.equal(asked[0]!.needsUser, true);
      assert.equal(coordinator.hasAllowedSites(["github.com"]), false);

      // Once means once.
      answers.push({ approved: true }, { approved: true, rememberScope: "session" });
      assert.equal(await run("git clone x", ["github.com"]), "allow");
      assert.equal(coordinator.hasAllowedSites(["github.com"]), true);
      assert.equal(await run("git clone x", ["github.com"]), "allow");
      assert.equal(asked.length, 3);

      // From now on neither the command nor its site needs a question, but a second site does.
      assert.equal(await run("git clone x", ["github.com"]), "allow");
      assert.equal(asked.length, 3);
      answers.push({ approved: false });
      assert.equal(await run("git clone x", ["github.com", "example.com"]), "deny");
      assert.equal(asked.length, 4);
      assert.equal(coordinator.hasAllowedSites(["github.com", "example.com"]), false);

      // Packages come without one, as far as the command itself does.
      if (mode === "auto") assert.equal(await run("npm install", ["registry.npmjs.org"]), "allow");
      assert.equal(await run("curl x", ["127.0.0.1"]), "deny");
      assert.equal(asked.length, 4);
    } finally {
      coordinator.dispose();
    }
  });
}

test("a command cannot reach a site when nobody can be asked, or when a rule forbids it", async () => {
  const input = { command: "curl https://example.com", sites: ["example.com"] };
  const alone = createRunPermissionCoordinator({
    runId: "sites-alone",
    ownerId: "user-a",
    rules: AUTO_PERMISSION_RULES,
  });
  const forbidden = createRunPermissionCoordinator({
    runId: "sites-forbidden",
    ownerId: "user-a",
    rules: AUTO_PERMISSION_RULES,
    denyRules: [{ action: "sandbox_network", resource: "example.com", effect: "deny" }],
    onAskPermission: () => assert.fail("Nothing to ask"),
  });
  try {
    assert.equal((await alone.evaluateToolCall("Bash", input)).decision, "deny");
    assert.deepEqual(await forbidden.evaluateToolCall("Bash", input), {
      decision: "deny",
      reason: "Commands may not reach example.com.",
    });
  } finally {
    alone.dispose();
    forbidden.dispose();
  }
});
