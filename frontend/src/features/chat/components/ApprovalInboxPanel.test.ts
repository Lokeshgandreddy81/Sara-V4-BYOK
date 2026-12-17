import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { WorkspaceApprovalItem } from "@charan-interiors/contracts";
import { ApprovalInboxPanel } from "./ApprovalInboxPanel";
import { formatApprovalDestination, formatApprovalSpend } from "../state/approvalInbox";

const PERMISSION_ITEM: WorkspaceApprovalItem = {
  id: "perm:run-1:perm-1",
  kind: "permission",
  conversationId: "conv-1",
  conversationTitle: "Fix build",
  projectId: "proj-1",
  runId: "run-1",
  subagentId: "sub-1",
  requester: "Researcher",
  title: "Run sandbox command",
  summary: "Execute npm test in workspace",
  affectedResources: ["npm test"],
  action: "sandbox_exec",
  resource: "npm test",
  target: "npm test",
  providerId: "anthropic",
  modelId: "claude-sonnet-5.5",
  spend: {
    usage: { inputTokens: 1000, outputTokens: 250, totalTokens: 1250 },
    pricingStatus: "estimated",
    estimatedCostUsd: 0.0042,
  },
  permissionId: "perm-1",
  createdAt: 2000,
  deepLink: "/chat?conversation=conv-1&run=run-1&child=sub-1",
};

const PATCH_ITEM: WorkspaceApprovalItem = {
  id: "patch:sub-2:digest",
  kind: "patch_review",
  conversationId: "conv-2",
  conversationTitle: "Refactor auth",
  projectId: null,
  runId: "run-2",
  subagentId: "sub-2",
  requester: "Implementer",
  title: "Review 2 changed files",
  affectedResources: ["src/auth.ts", "src/auth.test.ts"],
  totalFilesCount: 2,
  digest: "a".repeat(64),
  verificationPassed: true,
  createdAt: 1000,
  deepLink: "/chat?conversation=conv-2&run=run-2&child=sub-2",
};

test("formatApprovalSpend and formatApprovalDestination never invent unrecorded values", () => {
  assert.equal(formatApprovalSpend(undefined), "Unpriced");
  assert.equal(formatApprovalSpend({ pricingStatus: "unpriced" }), "Unpriced");
  assert.equal(
    formatApprovalSpend({ usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } }),
    "15 tok · Unpriced"
  );
  assert.equal(
    formatApprovalSpend({
      usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
      estimatedCostUsd: 0.0025,
    }),
    "~$0.0025 · 150 tok"
  );
  assert.equal(formatApprovalSpend({ billedCostUsd: 0.01 }), "$0.0100 billed");

  assert.equal(
    formatApprovalDestination({ providerId: "openai", modelId: "gpt-5" }),
    "openai · gpt-5"
  );
  assert.equal(formatApprovalDestination({}), "Unknown provider");
});

test("ApprovalInboxPanel renders grouped permission and patch review items and hides when empty", () => {
  assert.equal(renderToStaticMarkup(createElement(ApprovalInboxPanel, { approvals: [] })), "");

  const html = renderToStaticMarkup(
    createElement(ApprovalInboxPanel, {
      approvals: [PERMISSION_ITEM, PATCH_ITEM],
    })
  );

  assert.match(html, /Approvals/);
  assert.match(html, /All.*2/);
  assert.match(html, /Permissions.*1/);
  assert.match(html, /Patches.*1/);
  assert.match(html, /Run sandbox command/);
  assert.match(html, /Approve once/);
  assert.match(html, /Approve for run/);
  assert.match(html, /Deny/);
  assert.match(html, /anthropic · claude-sonnet-5\.5/);
  assert.match(html, /~\$0\.0042 · 1,250 tok/);

  assert.match(html, /Review 2 changed files/);
  assert.match(html, /src\/auth\.ts/);
  assert.match(html, /Accept all/);
  assert.match(html, /Reject/);
  assert.match(html, /Unknown provider/);
  assert.match(html, /Unpriced/);
  assert.match(html, /role="group"[^>]*aria-label="Approval kind filter"/);
  assert.match(html, /aria-label="Pending approvals"/);
  assert.match(html, /tabindex="0"[^>]*data-testid="approval-item-permission"/);
});

test("a connector's form is filled in from the inbox, with no 'Approve for run'", () => {
  const formItem: WorkspaceApprovalItem = {
    ...PERMISSION_ITEM,
    title: "Linear needs some information",
    oneTime: true,
    form: {
      fields: [{ name: "note", kind: "text", required: true, title: "Note" }],
    },
  };
  const html = renderToStaticMarkup(
    createElement(ApprovalInboxPanel, { approvals: [formItem], onResolvePermission: () => {} })
  );
  assert.match(html, /data-testid="elicitation-form-panel"/);
  assert.match(html, />Note</);
  assert.match(html, />Submit</);
  assert.doesNotMatch(html, /Approve once|Approve for run/);

  const confirmation = renderToStaticMarkup(
    createElement(ApprovalInboxPanel, {
      approvals: [{ ...PERMISSION_ITEM, oneTime: true }],
      onResolvePermission: () => {},
    })
  );
  assert.match(confirmation, /Approve once/);
  assert.doesNotMatch(confirmation, /Approve for run/);
});
