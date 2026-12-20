/**
 * MCP 2026-07-28 Stateless Streamable HTTP Header Builder
 *
 * Emits required protocol routing headers (`MCP-Protocol-Version`, `Mcp-Method`,
 * `Mcp-Name`, `Accept`) for stateless Streamable HTTP MCP servers and guards
 * against CRLF header injection.
 */

export const MCP_PROTOCOL_VERSION_2026 = "2026-07-28";
export const MCP_ACCEPT_HEADER = "application/json, text/event-stream";

export interface StatelessMcpHeaderOptions {
  method: string;
  name?: string;
  protocolVersion?: string;
  sessionId?: string;
  extraHeaders?: Record<string, string>;
}

const CRLF_PATTERN = /[\r\n]/;

function assertSafeHeaderValue(field: string, value: string): string {
  const trimmed = value.trim();
  if (CRLF_PATTERN.test(trimmed)) {
    throw new Error(`Invalid CRLF characters in MCP header "${field}".`);
  }
  return trimmed;
}

export function buildStatelessMcpHeaders(
  options: StatelessMcpHeaderOptions,
): Record<string, string> {
  const method = assertSafeHeaderValue("Mcp-Method", options.method);
  if (!method) {
    throw new Error("Mcp-Method header value must be non-empty.");
  }

  const protocolVersion = assertSafeHeaderValue(
    "MCP-Protocol-Version",
    options.protocolVersion ?? MCP_PROTOCOL_VERSION_2026,
  );

  const headers: Record<string, string> = {};

  if (options.extraHeaders) {
    for (const [rawKey, rawVal] of Object.entries(options.extraHeaders)) {
      const key = assertSafeHeaderValue("header-name", rawKey);
      const val = assertSafeHeaderValue(key, rawVal);
      if (key) {
        headers[key] = val;
      }
    }
  }

  headers["Accept"] = MCP_ACCEPT_HEADER;
  headers["Content-Type"] = "application/json";
  headers["MCP-Protocol-Version"] = protocolVersion;
  headers["Mcp-Method"] = method;

  if (options.name !== undefined && options.name.trim().length > 0) {
    headers["Mcp-Name"] = assertSafeHeaderValue("Mcp-Name", options.name);
  }

  if (options.sessionId !== undefined && options.sessionId.trim().length > 0) {
    headers["Mcp-Session-Id"] = assertSafeHeaderValue("Mcp-Session-Id", options.sessionId);
  }

  return headers;
}

export function isStatelessMcpProtocolVersion(version: string | undefined): boolean {
  if (!version) return false;
  const trimmed = version.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  return trimmed >= MCP_PROTOCOL_VERSION_2026;
}

export function parseMcpProtocolVersion(
  headers: Record<string, string | string[] | undefined>,
): string | undefined {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === "mcp-protocol-version") {
      if (Array.isArray(value)) {
        return value[0]?.trim() || undefined;
      }
      return value?.trim() || undefined;
    }
  }
  return undefined;
}
