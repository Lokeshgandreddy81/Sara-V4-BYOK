import assert from "node:assert/strict";
import test from "node:test";
import type { ReactElement, ReactNode } from "react";
import { SubagentApprovalBar } from "./SubagentApprovalBar";
import type { PermissionDecision } from "../state/permissionGate";

const request = {
  id: "perm-writer-1",
  title: "Write file",
  actionKind: "workspace_write" as const,
  target: "db/migrations/0042_sessions.sql",
  summary: "Create the sessions migration",
  subagentId: "agent-writer",
  subagentName: "Schema migration",
};

function findByTestId(node: ReactNode, testId: string): ReactElement | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findByTestId(child as ReactNode, testId);
      if (found) return found;
    }
    return null;
  }
  const element = node as ReactElement<Record<string, unknown>>;
  if (element.props?.["data-testid"] === testId) return element;
  return findByTestId(element.props?.children as ReactNode, testId);
}

test("each button answers the request the bar shows, so a newer request is never resolved by mistake", () => {
  const calls: Array<[PermissionDecision, string | undefined]> = [];
  const tree = SubagentApprovalBar({
    request,
    onDecision: (decision, permissionId) => calls.push([decision, permissionId]),
  });

  for (const testId of ["subagent-approval-allow", "subagent-approval-deny"]) {
    const button = findByTestId(tree, testId) as ReactElement<{ onClick: () => void }> | null;
    assert.ok(button, `${testId} is rendered`);
    button.props.onClick();
  }

  assert.deepEqual(calls, [
    ["approve_once", "perm-writer-1"],
    ["decline", "perm-writer-1"],
  ]);
});
