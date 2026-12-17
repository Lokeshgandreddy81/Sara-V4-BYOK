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

test("an agent's connector form is filled in on its bar and answers that exact request", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const formRequest = {
    ...request,
    actionKind: "external_call" as const,
    title: "Linear needs some information",
    oneTime: true,
    form: {
      fields: [
        {
          name: "team",
          kind: "choice" as const,
          multiple: false,
          required: true,
          options: [{ value: "eng", label: "Engineering" }],
        },
      ],
    },
  };
  const html = renderToStaticMarkup(
    createElement(SubagentApprovalBar, { request: formRequest, onDecision: () => {} })
  );
  assert.match(html, /data-testid="elicitation-form-panel"/);
  assert.match(html, /<option value="eng">Engineering<\/option>/);
  assert.match(html, />Submit</);
  assert.doesNotMatch(html, /Allow once/);

  // The panel hands its answers to the bar's request, by id.
  const calls: unknown[][] = [];
  const tree = SubagentApprovalBar({
    request: formRequest,
    onDecision: (...args) => calls.push(args),
  }) as ReactElement<{ children: ReactNode }>;
  const panel = (tree.props.children as ReactNode[]).find(
    (child) =>
      Boolean(child) &&
      typeof child === "object" &&
      (child as ReactElement<{ onSubmit?: unknown }>).props?.onSubmit !== undefined
  ) as ReactElement<{ onSubmit: (v: unknown) => void; onDecline: () => void }>;
  panel.props.onSubmit({ team: "eng" });
  panel.props.onDecline();
  assert.deepEqual(calls, [
    ["approve_once", "perm-writer-1", { team: "eng" }],
    ["decline", "perm-writer-1"],
  ]);
});
