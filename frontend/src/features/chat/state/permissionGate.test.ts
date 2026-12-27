import assert from "node:assert/strict";
import test from "node:test";
import type { ChatPermissionActionKind } from "@charan-interiors/contracts";
import { resolveActiveRunPermission } from "../../../app/api/chatApi";
import {
  buildPermissionDecisionPrompt,
  formatPermissionActionKindLabel,
  parseChatPermissionRequest,
  shouldAutoApprovePermission,
} from "./permissionGate";

test("parseChatPermissionRequest validates required fields and bounds optional details", () => {
  const parsed = parseChatPermissionRequest({
    type: "permission",
    id: "perm-1",
    title: "Overwrite Project Plan",
    actionKind: "project_mutation",
    target: "Studio Build",
    summary: "Updates 3 timeline phases.",
    details: ["Phase 1 -> Oct 12", "Phase 2 -> Nov 4"],
    sandboxScope: "workspace",
    effort: "High",
  });
  assert.deepEqual(parsed, {
    id: "perm-1",
    title: "Overwrite Project Plan",
    actionKind: "project_mutation",
    target: "Studio Build",
    summary: "Updates 3 timeline phases.",
    details: ["Phase 1 -> Oct 12", "Phase 2 -> Nov 4"],
    sandboxScope: "workspace",
    effort: "High",
  });

  assert.equal(parseChatPermissionRequest({ type: "status", summary: "noop" }), null);
  assert.equal(
    parseChatPermissionRequest({
      type: "permission",
      id: "bad/id",
      title: "X",
      actionKind: "project_mutation",
      target: "T",
      summary: "S",
    }),
    null
  );
  assert.equal(
    parseChatPermissionRequest({
      type: "permission",
      id: "perm-2",
      title: "X",
      actionKind: "unknown_kind",
      target: "T",
      summary: "S",
    }),
    null
  );
});

test("shouldAutoApprovePermission honors policy and per-thread approved action kinds", () => {
  const threadKinds = new Set(["project_mutation"] as const);
  const decide = (
    policy: "ask" | "auto",
    actionKind: ChatPermissionActionKind,
    needsUser = false
  ) => shouldAutoApprovePermission(policy, threadKinds, { actionKind, needsUser });
  assert.equal(decide("ask", "project_mutation"), true);
  assert.equal(decide("ask", "chapter_mutation"), false);
  assert.equal(decide("auto", "bulk_mutation"), true);
  // Some questions are the user's alone, in every mode.
  assert.equal(decide("ask", "project_mutation", true), false);
  assert.equal(decide("auto", "bulk_mutation", true), false);
});

test("formatPermissionActionKindLabel and buildPermissionDecisionPrompt produce crisp labels", () => {
  assert.equal(formatPermissionActionKindLabel("bulk_mutation"), "Bulk mutation");
  const request = {
    id: "perm-3",
    title: "Delete Chapter 4",
    actionKind: "chapter_mutation" as const,
    target: "Chapter 4",
    summary: "Permanently deletes chapter summary and notes.",
  };
  assert.match(buildPermissionDecisionPrompt(request, "approve_once"), /Approved \(once\)/);
  assert.match(buildPermissionDecisionPrompt(request, "approve_thread"), /for this thread/);
  assert.match(buildPermissionDecisionPrompt(request, "decline"), /^Declined/);
});

test("resolveActiveRunPermission posts payload with X-Chat-Run-Token and handles resolved vs unavailable", async () => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{
    url: RequestInfo | URL;
    method: string;
    headers: Headers;
    body: unknown;
  }> = [];

  try {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({
        url: input,
        method: init?.method ?? "GET",
        headers: new Headers(init?.headers),
        body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
      });
      return new Response(JSON.stringify({ ok: true, status: "resolved", approved: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    const resolvedOutcome = await resolveActiveRunPermission(
      {
        runId: "run/1",
        permissionId: "perm/2",
        approved: true,
        rememberScope: "session",
        steerToken: "steer-secret-1",
        expectedUserId: "user-123",
      },
      async () => "access-token-abc"
    );

    assert.equal(resolvedOutcome, "resolved");
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.url, "/api/chat/runs/run%2F1/permissions/perm%2F2");
    assert.equal(requests[0]?.method, "POST");
    assert.equal(requests[0]?.headers.get("Authorization"), "Bearer access-token-abc");
    assert.equal(requests[0]?.headers.get("X-Expected-User-Id"), "user-123");
    assert.equal(requests[0]?.headers.get("X-Chat-Run-Token"), "steer-secret-1");
    assert.equal(requests[0]?.headers.get("Content-Type"), "application/json");
    assert.deepEqual(requests[0]?.body, { approved: true, rememberScope: "session" });

    const withoutOptionalHeaders = await resolveActiveRunPermission(
      {
        runId: "run-2",
        permissionId: "perm-3",
        approved: false,
        steerToken: null,
      },
      async () => "access-token-abc"
    );
    assert.equal(withoutOptionalHeaders, "resolved");
    assert.equal(requests[1]?.headers.get("X-Chat-Run-Token"), null);
    assert.equal(requests[1]?.headers.get("X-Expected-User-Id"), null);
    assert.deepEqual(requests[1]?.body, { approved: false });

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: false, status: "not_found" }), {
        status: 404,
      })) as typeof fetch;
    assert.equal(
      await resolveActiveRunPermission(
        { runId: "run-2", permissionId: "perm-3", approved: true },
        async () => "access-token-abc"
      ),
      "unavailable"
    );

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: true, status: "pending" }), {
        status: 200,
      })) as typeof fetch;
    assert.equal(
      await resolveActiveRunPermission(
        { runId: "run-2", permissionId: "perm-3", approved: true },
        async () => "access-token-abc"
      ),
      "unavailable"
    );

    globalThis.fetch = (async () => {
      throw new Error("network down");
    }) as typeof fetch;
    assert.equal(
      await resolveActiveRunPermission(
        { runId: "run-2", permissionId: "perm-3", approved: true },
        async () => "access-token-abc"
      ),
      "unavailable"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("resolveActiveRunPermission returns unavailable when unauthenticated without calling fetch", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    return new Response(JSON.stringify({ status: "resolved" }), { status: 200 });
  }) as typeof fetch;

  try {
    assert.equal(
      await resolveActiveRunPermission({
        runId: "run-unauth",
        permissionId: "perm-unauth",
        approved: true,
        steerToken: "tok",
        expectedUserId: "user-1",
      }),
      "unavailable"
    );
    assert.equal(
      await resolveActiveRunPermission(
        {
          runId: "run-unauth",
          permissionId: "perm-unauth",
          approved: true,
        },
        async () => null
      ),
      "unavailable"
    );
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("parseChatPermissionRequest keeps the requesting subagent so the UI can show it there", () => {
  const base = {
    type: "permission",
    id: "perm-sub",
    title: "Write file",
    actionKind: "workspace_write",
    target: "db/migrations/0042.sql",
    summary: "Create the sessions migration",
  };
  const fromAgent = parseChatPermissionRequest({
    ...base,
    subagentId: "  conv-child-7 ",
    subagentName: "  Schema   migration ",
  });
  assert.equal(fromAgent?.subagentId, "conv-child-7");
  assert.equal(fromAgent?.subagentName, "Schema migration");

  const fromSara = parseChatPermissionRequest(base);
  assert.equal(fromSara?.subagentId, undefined);
  assert.equal(fromSara?.subagentName, undefined);

  // A name without an id cannot be routed to a row, so it is dropped.
  const nameOnly = parseChatPermissionRequest({ ...base, subagentName: "Ghost" });
  assert.equal(nameOnly?.subagentName, undefined);
  assert.equal(
    parseChatPermissionRequest({ ...base, subagentId: "x".repeat(500) })?.subagentId?.length,
    200
  );
});

test("connector forms and one-time prompts pass through; a malformed form drops the prompt", () => {
  const base = {
    type: "permission",
    id: "perm-form1",
    title: "Linear needs some information",
    actionKind: "external_call",
    target: "Linear: create_issue",
    summary: "Which team?",
    oneTime: true,
  };
  const parsed = parseChatPermissionRequest({
    ...base,
    form: {
      fields: [
        {
          name: "team",
          kind: "choice",
          multiple: false,
          required: true,
          options: [{ value: "eng", label: "Engineering" }],
        },
      ],
    },
  });
  assert.equal(parsed?.oneTime, true);
  assert.equal(parsed?.form?.fields[0]?.kind, "choice");
  assert.equal(
    parseChatPermissionRequest({ ...base, form: { fields: [{ name: "x", kind: "file" }] } }),
    null
  );
});
