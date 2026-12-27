import { toAbortError } from "./agentLoopResilience.js";
import { GENERATE_IMAGE_TOOL_NAME } from "./imageGeneration.js";
import { GATED_BROWSER_TOOL_NAMES, READ_ONLY_WORKSPACE_TOOL_NAMES } from "./subagentToolPolicy.js";
import { RUN_SCRIPT_TOOL_NAME } from "./toolScript.js";

// The tools that use what the calls of one step share: the chat's files, or the browser.
const LOOKING: ReadonlySet<string> = new Set([
  "Read",
  "Glob",
  "Grep",
  "SendUserFile",
  ...READ_ONLY_WORKSPACE_TOOL_NAMES,
]);
/** Commands, pictures and agents take long, so several of them still run side by side. */
const WORKING: ReadonlySet<string> = new Set([
  "Bash",
  "BashSession",
  RUN_SCRIPT_TOOL_NAME,
  GENERATE_IMAGE_TOOL_NAME,
  "Subagent",
  "invoke_subagent",
  "send_message",
  "swarm",
  "run_workflow",
]);
const CHANGING: ReadonlySet<string> = new Set([
  "Write",
  "Edit",
  "ApplyPatch",
  ...GATED_BROWSER_TOOL_NAMES,
]);

/** A call's place among the calls that were made together with it. */
export interface ToolPlace {
  /** Whether a call that has to end first is still running. */
  isBlocked: () => boolean;
  /** Resolves once no such call is left. Rejects if `signal` aborts before that. */
  reached: (signal: AbortSignal) => Promise<void>;
  /** Lets the calls behind it go on. */
  leave: () => void;
}

/**
 * Keeps calls that use the same files in the order in which the model made them: a command finds
 * the file written just before it, and two edits of a file do not undo each other. Calls that only
 * look run side by side, and so do those that only work. Calls that use no files wait for nothing.
 */
export function createToolOrder(): (toolName: string) => ToolPlace {
  const open = new Map<Promise<void>, ReadonlySet<string>>();
  return (toolName) => {
    const kind = [LOOKING, WORKING, CHANGING].find((names) => names.has(toolName));
    const before = kind
      ? [...open].filter(([, other]) => other !== kind || kind === CHANGING).map(([call]) => call)
      : [];
    let end = () => {};
    const ended = new Promise<void>((resolve) => {
      end = resolve;
    });
    if (kind) open.set(ended, kind);
    return {
      isBlocked: () => before.some((call) => open.has(call)),
      reached: (signal) =>
        new Promise((resolve, reject) => {
          const stop = () => reject(toAbortError(signal));
          if (signal.aborted) stop();
          else signal.addEventListener("abort", stop, { once: true });
          void Promise.all(before).then(() => resolve());
        }),
      leave: () => {
        open.delete(ended);
        end();
      },
    };
  };
}
