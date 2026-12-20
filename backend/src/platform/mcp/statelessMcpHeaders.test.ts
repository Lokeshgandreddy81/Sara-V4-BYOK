import test from "node:test";
import assert from "node:assert/strict";
import {
  MCP_ACCEPT_HEADER,
  MCP_PROTOCOL_VERSION_2026,
  buildStatelessMcpHeaders,
  isStatelessMcpProtocolVersion,
  parseMcpProtocolVersion,
} from "./statelessMcpHeaders.js";

test("buildStatelessMcpHeaders emits 2026-07-28 stateless routing headers", () => {
  const headers = buildStatelessMcpHeaders({
    method: "tools/call",
    name: "github_create_issue",
    extraHeaders: { Authorization: "Bearer test-token" },
  });

  assert.equal(headers["MCP-Protocol-Version"], MCP_PROTOCOL_VERSION_2026);
  assert.equal(headers["Mcp-Method"], "tools/call");
  assert.equal(headers["Mcp-Name"], "github_create_issue");
  assert.equal(headers["Accept"], MCP_ACCEPT_HEADER);
  assert.equal(headers["Content-Type"], "application/json");
  assert.equal(headers["Authorization"], "Bearer test-token");
  assert.equal(headers["Mcp-Session-Id"], undefined);
});

test("buildStatelessMcpHeaders omits Mcp-Name when not provided and preserves sessionId when set", () => {
  const headers = buildStatelessMcpHeaders({
    method: "tools/list",
    sessionId: "sess-123",
  });

  assert.equal(headers["Mcp-Method"], "tools/list");
  assert.equal(headers["Mcp-Name"], undefined);
  assert.equal(headers["Mcp-Session-Id"], "sess-123");
});

test("buildStatelessMcpHeaders rejects empty method and CRLF injection", () => {
  assert.throws(() => buildStatelessMcpHeaders({ method: "   " }));
  assert.throws(() =>
    buildStatelessMcpHeaders({
      method: "tools/call\r\nX-Injected: 1",
    }),
  );
  assert.throws(() =>
    buildStatelessMcpHeaders({
      method: "tools/call",
      extraHeaders: { "X-Custom": "ok\nInjected: bad" },
    }),
  );
});

test("isStatelessMcpProtocolVersion and parseMcpProtocolVersion validate protocol dates", () => {
  assert.equal(isStatelessMcpProtocolVersion("2026-07-28"), true);
  assert.equal(isStatelessMcpProtocolVersion("2026-11-01"), true);
  assert.equal(isStatelessMcpProtocolVersion("2025-03-26"), false);
  assert.equal(isStatelessMcpProtocolVersion("invalid"), false);
  assert.equal(isStatelessMcpProtocolVersion(undefined), false);

  assert.equal(
    parseMcpProtocolVersion({ "mcp-protocol-version": "2026-07-28" }),
    "2026-07-28",
  );
  assert.equal(
    parseMcpProtocolVersion({ "MCP-Protocol-Version": ["2026-07-28", "2025-03-26"] }),
    "2026-07-28",
  );
});
