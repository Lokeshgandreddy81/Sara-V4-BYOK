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

test("a connector's confirmation offers no 'Allow always'", () => {
  const html = renderToStaticMarkup(
    createElement(SessionPermissionDock, {
      request: {
        ...request,
        actionKind: "external_call" as const,
        title: "Gmail asks you to confirm",
        oneTime: true,
      },
      onDecision: () => {},
    })
  );
  assert.match(html, /A connector is asking/);
  assert.match(html, /Allow once/);
  assert.doesNotMatch(html, /Allow always/);
});

test("a connector's form renders its fields with Submit and Decline", () => {
  const html = renderToStaticMarkup(
    createElement(SessionPermissionDock, {
      request: {
        ...request,
        actionKind: "external_call" as const,
        title: "Linear needs some information",
        oneTime: true,
        form: {
          fields: [
            {
              name: "email",
              kind: "text" as const,
              format: "email" as const,
              required: true,
              title: "Work email",
            },
            { name: "seats", kind: "number" as const, integer: true, minimum: 1, required: false },
            {
              name: "team",
              kind: "choice" as const,
              multiple: false,
              required: true,
              options: [
                { value: "eng", label: "Engineering" },
                { value: "ops", label: "Operations" },
              ],
            },
            { name: "notify", kind: "boolean" as const, required: false, default: true },
          ],
        },
      },
      onDecision: () => {},
    })
  );
  assert.match(html, /data-testid="elicitation-form"/);
  assert.match(html, /type="email"/);
  assert.match(html, /type="number"[^>]*min="1"/);
  assert.match(html, /<option value="eng">Engineering<\/option>/);
  assert.match(html, /type="checkbox"[^>]*checked/);
  assert.match(html, />Submit</);
  assert.match(html, />Decline</);
  assert.doesNotMatch(html, /Allow once|Allow always/);
});
