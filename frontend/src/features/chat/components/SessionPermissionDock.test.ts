import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SessionPermissionDock } from "./SessionPermissionDock";

const request = {
  id: "perm-3",
  title: "Write file",
  actionKind: "workspace_write" as const,
  target: "db/migrations/0042.sql",
  summary: "Create the sessions migration",
};

test("the permission dock names the subagent that is asking", () => {
  const fromAgent = renderToStaticMarkup(
    createElement(SessionPermissionDock, {
      request: { ...request, subagentId: "writer", subagentName: "Schema migration" },
      onDecision: () => {},
    })
  );
  assert.match(
    fromAgent,
    /data-testid="session-permission-requester"[^>]*>Schema migration needs permission</
  );
  const fromSara = renderToStaticMarkup(
    createElement(SessionPermissionDock, { request, onDecision: () => {} })
  );
  assert.match(fromSara, /data-testid="session-permission-requester"[^>]*>Permission required</);
});
