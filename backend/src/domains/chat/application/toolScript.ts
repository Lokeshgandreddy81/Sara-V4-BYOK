import { runScript } from "../../../platform/sandbox/scriptRunner.js";
import type { ProviderToolExecutionContext } from "./providerToolLoop.js";
import type { ToolLoopResult } from "./swarmToolTurnAdapter.js";
import { isMcpToolName } from "./subagentToolPolicy.js";

export const RUN_SCRIPT_TOOL_NAME = "run_script";

/**
 * The tools that a script may call: those whose result it can work with. Tools that talk to the
 * user, start agents, or cost money per call are left to the model itself.
 */
const SCRIPT_TOOL_NAMES: ReadonlySet<string> = new Set([
  "Read",
  "Write",
  "Edit",
  "ApplyPatch",
  "Glob",
  "Grep",
  "Bash",
  "web_search",
  "web_fetch",
  "search_documents",
  "read_document_pages",
  "memory_search",
  "search_project_knowledge",
  "lookup_roadmap_node",
  "lookup_benchmark_data",
  "find_connector_tools",
  "call_connector_tool",
]);

const isScriptTool = (name: string) => SCRIPT_TOOL_NAMES.has(name) || isMcpToolName(name);

/** The definition of `run_script` for a run with these tools. Null when none can be scripted. */
export function runScriptDefinition(toolNames: Iterable<string>) {
  if (process.env["TOOL_SCRIPTS_ENABLED"]?.trim().toLowerCase() === "false") return null;
  const callable = [...toolNames].filter(isScriptTool);
  if (callable.length === 0) return null;
  const named = callable.filter((name) => !name.startsWith("mcp_"));
  if (callable.length > named.length) named.push("every mcp_ tool");
  return {
    name: RUN_SCRIPT_TOOL_NAME,
    description: [
      "Runs a short JavaScript program that calls your other tools. You get back only what it returns or prints, so use it to go through many calls or long results: to filter, count, compare or join them without reading them all.",
      "`await tools.Name({ ... })` takes the arguments of that tool and gives its result as text, which may be JSON to parse. It throws when the tool fails. `Promise.all` runs calls side by side.",
      `It can call ${named.join(", ")}. It has no files, network or packages of its own, and sees no pictures. The user is asked about each call as usual.`,
    ].join("\n"),
    input_schema: {
      type: "object",
      properties: {
        code: {
          type: "string",
          description:
            "The body of an async function, in plain JavaScript. End with return, such as: const page = await tools.web_fetch({ url }); return page.match(/\\$\\d+/g);",
        },
      },
      required: ["code"],
    },
  };
}

/** Runs `run_script`. Each call goes through the loop, which checks it and asks for approval. */
export async function executeRunScript(
  input: Record<string, unknown>,
  context: Pick<ProviderToolExecutionContext, "callTool" | "withoutToolSlot"> | undefined,
  signal: AbortSignal | undefined
): Promise<ToolLoopResult> {
  const code = typeof input["code"] === "string" ? input["code"] : "";
  if (!code.trim()) return { content: "Error: code is required.", isError: true };
  if (!context) return { content: "Error: Scripts cannot run here.", isError: true };
  // The script only waits, so its place goes to the tools that it calls.
  const { value, log, error } = await context.withoutToolSlot(() =>
    runScript(code, {
      signal,
      callTool: async (name, toolInput, callSignal) => {
        const result = await context.callTool(
          { name, input: toolInput },
          { signal: callSignal, isAllowed: isScriptTool }
        );
        if (result.isError) throw new Error(result.content.replace(/^Error: /, ""));
        return result.content;
      },
    })
  );
  const printed = log.trim() ? `Printed:\n${log.trim()}` : "";
  if (error) {
    return { content: [`Error: ${error}`, printed].filter(Boolean).join("\n\n"), isError: true };
  }
  if (!printed) return { content: value || "(The script returned nothing.)" };
  return { content: value ? `${printed}\n\nReturned:\n${value}` : printed };
}
