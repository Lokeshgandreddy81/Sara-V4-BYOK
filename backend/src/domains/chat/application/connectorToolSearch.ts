import { searchDeferredMcpTools } from "../../../platform/mcp/deferredToolSearch.js";
import type { McpToolBinding } from "./subagentExternalAdapters.js";
import { sanitizeTraceSegment } from "./toolTrace.js";

/*
 * A model reads the list of its tools on every step, so only the connected services that fit are
 * listed tool by tool. The model finds the tools of the others with one tool and calls them with a
 * second one. These two stay the same for the whole run, which keeps the provider's cached prompt.
 */

export const FIND_CONNECTOR_TOOLS_NAME = "find_connector_tools";
export const CALL_CONNECTOR_TOOL_NAME = "call_connector_tool";
export const CONNECTOR_SEARCH_TOOL_NAMES: ReadonlySet<string> = new Set([
  FIND_CONNECTOR_TOOLS_NAME,
  CALL_CONNECTOR_TOOL_NAME,
]);

/** How many matches are shown with their arguments, and how many more by name. */
const MAX_DESCRIBED_MATCHES = 5;
const MAX_NAMED_MATCHES = 20;
const MAX_DESCRIBED_CHARS = 24_000;
const MAX_NAMED_SERVICES = 20;

type ConnectorTool = Pick<McpToolBinding, "definition" | "origin" | "isUnlisted">;
type ToolDefinition = McpToolBinding["definition"];

const serviceOf = (tool: ConnectorTool) =>
  sanitizeTraceSegment(tool.origin?.server ?? "", { maxLength: 40 }) ?? "another service";

/** "GitHub (412 tools), Stripe (120 tools)" */
function describeServices(tools: readonly ConnectorTool[]): string {
  const counts = new Map<string, number>();
  for (const tool of tools) counts.set(serviceOf(tool), (counts.get(serviceOf(tool)) ?? 0) + 1);
  const services = [...counts].map(([name, count]) => `${name} (${count} tools)`);
  const more = services.length - MAX_NAMED_SERVICES;
  return `${services.slice(0, MAX_NAMED_SERVICES).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

/** The two tools that reach the unlisted ones. None when every connector tool is listed. */
export function connectorSearchTools(tools: readonly ConnectorTool[]): ToolDefinition[] {
  const unlisted = tools.filter((tool) => tool.isUnlisted);
  if (unlisted.length === 0) return [];
  return [
    {
      name: FIND_CONNECTOR_TOOLS_NAME,
      description: `Finds tools of the user's connected services that have too many to list here: ${describeServices(unlisted)}. Search before you say that something cannot be done with one of them. Returns the best matches and the arguments they take.`,
      input_schema: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description:
              'The service and what to do there, in words its tools would use, such as "github create issue".',
          },
        },
        required: ["query"],
      },
    },
    {
      name: CALL_CONNECTOR_TOOL_NAME,
      description: `Runs a tool that ${FIND_CONNECTOR_TOOLS_NAME} returned.`,
      input_schema: {
        type: "object",
        properties: {
          name: { type: "string", description: "The name of the tool, exactly as returned." },
          arguments: {
            type: "object",
            description: "The arguments of that tool, as described in the search result.",
          },
        },
        required: ["name"],
      },
    },
  ];
}

/** What the model is shown of the user's connectors: the listed tools, and the way to the rest. */
export function listConnectorTools(tools: readonly ConnectorTool[]): ToolDefinition[] {
  return [
    ...tools.filter((tool) => !tool.isUnlisted).map((tool) => tool.definition),
    ...connectorSearchTools(tools),
  ];
}

/** Runs `find_connector_tools`. */
export function findConnectorTools(
  input: Record<string, unknown>,
  tools: readonly ConnectorTool[]
): { content: string; isError?: boolean } {
  const query = typeof input["query"] === "string" ? input["query"].trim().slice(0, 200) : "";
  const byName = new Map(tools.map((tool) => [tool.definition.name, tool]));
  const matches = searchDeferredMcpTools(
    tools.map(({ definition, origin }) => ({
      name: definition.name,
      description: definition.description,
      ...(origin ? { serverId: origin.server } : {}),
    })),
    query,
    MAX_DESCRIBED_MATCHES + MAX_NAMED_MATCHES
  ).flatMap(({ tool }) => byName.get(tool.name) ?? []);
  if (matches.length === 0) {
    return {
      content: `No tool matches "${query}". The connected services are ${describeServices(tools)}. Try the name of a service, or other words for the task.`,
    };
  }

  const described: string[] = [];
  let chars = 0;
  for (const { definition, ...tool } of matches.slice(0, MAX_DESCRIBED_MATCHES)) {
    const text = [
      `${definition.name} (${serviceOf({ definition, ...tool })})`,
      definition.description,
      `Arguments: ${JSON.stringify(definition.input_schema)}`,
    ].join("\n");
    chars += text.length;
    if (described.length > 0 && chars > MAX_DESCRIBED_CHARS) break;
    described.push(text);
  }
  const named = matches.slice(described.length).map((tool) => tool.definition.name);
  return {
    content: [
      `The best matches for "${query}" among ${tools.length} tools. Run one with ${CALL_CONNECTOR_TOOL_NAME}.`,
      ...described,
      ...(named.length > 0
        ? [`Also similar. Search for one by its name to see what it takes: ${named.join(", ")}.`]
        : []),
    ].join("\n\n"),
  };
}
