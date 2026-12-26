import { CALL_CONNECTOR_TOOL_NAME } from "./connectorToolSearch.js";
import {
  isPlainRecord,
  type SwarmToolCall,
  type SwarmToolTurnDefinition,
} from "./swarmToolTurnAdapter.js";
import { lookupRegisteredToolCategory } from "./toolPermissionGate.js";

/*
 * Models often ask for a tool by almost the right name, or with almost the right arguments. What
 * can only mean one thing is put right here before it runs. Nothing else is guessed at: the model
 * is told what is wrong and what the tool takes.
 */

/** Reads the arguments a model wrote. A call that was cut off stays invalid. */
export function parseSwarmToolArguments(
  rawArguments: string
): Pick<SwarmToolCall, "input" | "inputError"> {
  const text = rawArguments.trim().replace(/^```(?:json)?\s*([^]*?)\s*```$/, "$1");
  if (!text) return { input: {} };
  const value = parseJson(text) ?? parseJson(tidyJson(text));
  // Some models encode the arguments twice.
  const input = typeof value === "string" ? parseJson(value) : value;
  return isPlainRecord(input) ? { input } : { input: {}, inputError: "invalid_arguments" };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Commas before a closing bracket, bare line breaks in text, and patterns such as "\d+". */
function tidyJson(text: string): string {
  return text.replace(/"(?:[^"\\]|\\[^])*"|,(?=\s*[}\]])/g, (token) =>
    token === ","
      ? ""
      : token.replace(/\\(u[\da-fA-F]{4}|[^])|\p{Cc}/gu, (part, escaped?: string) => {
          if (escaped === undefined) return JSON.stringify(part).slice(1, -1);
          if (escaped.length > 1 || '"\\/bfnrt'.includes(escaped)) return part;
          return escaped === "'" ? "'" : `\\\\${JSON.stringify(escaped).slice(1, -1)}`;
        })
  );
}

type KnownTool = Pick<SwarmToolTurnDefinition, "name" | "inputSchema">;

/** `readFile`, `read-file` and `read_file` are one name. */
const spelling = (name: string) => name.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

function findTool(name: string, tools: readonly KnownTool[]): KnownTool | undefined {
  const exact = tools.find((tool) => tool.name === name);
  if (exact) return exact;
  // Some models write the group that a tool was listed under: `functions.read_file`.
  const wanted = spelling(name.replace(/^(?:functions|default_api|tools)[.:/]/, ""));
  const matches = tools.filter((tool) => wanted && spelling(tool.name) === wanted);
  return matches.length === 1 ? matches[0] : undefined;
}

/** The call as Sara runs it. `tools` are all that may be called, listed for the model or not. */
export function repairToolCall(call: SwarmToolCall, tools: readonly KnownTool[]): SwarmToolCall {
  const tool = findTool(call.name, tools);
  if (!tool) return call;
  const repaired = {
    ...call,
    name: tool.name,
    input: fitArguments(call.input, tool.inputSchema),
  };
  const inner = unwrapConnectorCall(repaired);
  return inner === repaired ? repaired : repairToolCall(inner, tools);
}

/**
 * The call behind `call_connector_tool`, so that checks, approvals and the activity feed see the
 * tool that really runs. Returns the same object when there is nothing to unwrap.
 */
function unwrapConnectorCall(call: SwarmToolCall): SwarmToolCall {
  const { name, arguments: given, ...beside } = call.input;
  if (call.name !== CALL_CONNECTOR_TOOL_NAME || typeof name !== "string" || !name.trim()) {
    return call;
  }
  const inner = { ...call, name: name.trim() };
  if (given !== undefined && !isPlainRecord(given)) {
    return { ...inner, input: {}, inputError: "invalid_arguments" };
  }
  // Some models write the arguments next to the name.
  return { ...inner, input: { ...beside, ...given } };
}

function fitArguments(
  input: Record<string, unknown>,
  schema: Record<string, unknown>
): Record<string, unknown> {
  const properties = propertiesOf(schema);
  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => {
      const name = Object.hasOwn(properties, key)
        ? key
        : (Object.keys(properties).find(
            (known) => !Object.hasOwn(input, known) && spelling(known) === spelling(key)
          ) ?? key);
      return [name, Object.hasOwn(properties, name) ? fitValue(value, properties[name]) : value];
    })
  );
}

function fitValue(value: unknown, schema: unknown): unknown {
  if (!isPlainRecord(schema)) return value;
  const types = typesOf(schema);
  if (isOneOf(value, types)) {
    if (isPlainRecord(value)) return fitArguments(value, schema);
    if (Array.isArray(value)) return value.map((item) => fitValue(item, schema["items"]));
    return fitChoice(value, schema["enum"]);
  }
  if (typeof value === "string") {
    // The value itself was meant: "5", "true" or '["a", "b"]'.
    const text = /^(?:true|false)$/i.test(value) ? value.toLowerCase() : value;
    const meant = parseJson(text) ?? parseJson(tidyJson(text));
    if (meant !== undefined && isOneOf(meant, types)) return fitValue(meant, schema);
  }
  const isSingleItem =
    types.includes("array") && value !== null && isOneOf(value, typesOf(schema["items"]));
  return isSingleItem ? [fitValue(value, schema["items"])] : value;
}

function fitChoice(value: unknown, choices: unknown): unknown {
  if (typeof value !== "string" || !Array.isArray(choices) || choices.includes(value)) return value;
  const wanted = value.toLowerCase();
  return (
    choices.find((choice) => typeof choice === "string" && choice.toLowerCase() === wanted) ?? value
  );
}

function propertiesOf(schema: Record<string, unknown>): Record<string, unknown> {
  return isPlainRecord(schema["properties"]) ? schema["properties"] : {};
}

/** The JSON types a schema allows. Empty when it allows any, or says it in another way. */
function typesOf(schema: unknown): string[] {
  if (!isPlainRecord(schema)) return [];
  const variants = schema["anyOf"] ?? schema["oneOf"];
  if (Array.isArray(variants)) {
    const types = variants.map(typesOf);
    return types.every((type) => type.length > 0) ? [...new Set(types.flat())] : [];
  }
  return [schema["type"]].flat().filter((type) => typeof type === "string");
}

function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return Number.isInteger(value) ? "integer" : typeof value;
}

function isOneOf(value: unknown, types: readonly string[]): boolean {
  const type = typeOf(value);
  return (
    types.length === 0 || types.includes(type) || (type === "integer" && types.includes("number"))
  );
}

export interface ToolCallCheck {
  /** Why the call cannot work. It must not run. */
  refusal?: string;
  /** What to tell the model as well, if the tool fails. */
  advice?: string;
}

/** Looks for what a repaired call still has wrong. */
export function checkToolCall(call: SwarmToolCall, tools: readonly KnownTool[]): ToolCallCheck {
  const tool = tools.find((known) => known.name === call.name);
  if (call.inputError) {
    const usage = tool ? ` ${describeArguments(tool)}` : "";
    return { refusal: `Not run: the arguments are not a valid JSON object.${usage}` };
  }
  if (!tool) {
    // Sara has this tool but does not offer it here. Whatever runs the call says why.
    if (lookupRegisteredToolCategory(call.name)) return {};
    const closest = closestTools(call.name, tools);
    const hint = closest.length > 0 ? ` Did you mean ${closest.join(" or ")}?` : "";
    return { refusal: `Not run: there is no tool called "${call.name}".${hint}` };
  }

  const { input } = call;
  const properties = propertiesOf(tool.inputSchema);
  const missing = requiredOf(tool.inputSchema).filter((name) => input[name] === undefined);
  const mistyped = Object.keys(properties).filter(
    (name) => input[name] !== undefined && !isOneOf(input[name], typesOf(properties[name]))
  );
  if (missing.length + mistyped.length === 0) return {};
  const unknown = Object.keys(input).filter((name) => !Object.hasOwn(properties, name));
  const advice = [
    ...missing.map((name) => `"${name}" is missing.`),
    ...mistyped.map(
      (name) =>
        `"${name}" must be ${typesOf(properties[name]).join(" or ")}, not ${typeOf(input[name])}.`
    ),
    ...unknown.map((name) => `"${name}" is not an argument.`),
    describeArguments(tool),
  ].join(" ");
  // The tool may know the missing argument under the name the model used, so it gets to decide.
  return missing.length > 0 && unknown.length === 0
    ? { refusal: `Not run: ${advice}` }
    : { advice };
}

function requiredOf(schema: Record<string, unknown>): string[] {
  const required = schema["required"];
  return Array.isArray(required) ? required.filter((name) => typeof name === "string") : [];
}

function describeArguments(tool: KnownTool): string {
  const required = requiredOf(tool.inputSchema);
  const list = Object.entries(propertiesOf(tool.inputSchema)).map(([name, schema]) => {
    const choices = isPlainRecord(schema) && Array.isArray(schema["enum"]) ? schema["enum"] : [];
    const type =
      choices.length > 0
        ? choices.map((choice) => JSON.stringify(choice)).join(" | ")
        : typesOf(schema).join(" | ") || "any";
    return `${name}${required.includes(name) ? "" : "?"}: ${type}`;
  });
  return `${tool.name} takes { ${list.join(", ")} }.`.slice(0, 800);
}

function closestTools(name: string, tools: readonly KnownTool[]): string[] {
  const wanted = spelling(name);
  if (!wanted) return [];
  const distanceTo = (known: string) =>
    known.includes(wanted) || wanted.includes(known) ? 0 : editDistance(wanted, known);
  return tools
    .map((tool) => ({ name: tool.name, distance: distanceTo(spelling(tool.name)) }))
    .filter(({ distance }) => distance <= Math.max(2, wanted.length / 3))
    .sort((first, second) => first.distance - second.distance)
    .slice(0, 3)
    .map((tool) => tool.name);
}

export function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length]!;
}
