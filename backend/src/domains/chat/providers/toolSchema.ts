/**
 * Tool input schemas come from many places (Sara's own tools, skills, users' MCP servers) and
 * are written in full JSON Schema. Providers accept different subsets of it, and they reject the
 * whole request when one tool's schema falls outside that subset. These helpers turn any schema
 * into one each provider accepts, keeping as much of its meaning as the provider can express.
 */

type JsonObject = Record<string, unknown>;

const MAX_REF_DEPTH = 8;
/** Bounds the work of inlining refs, so a hostile or huge schema cannot blow up a turn. */
const MAX_SCHEMA_NODES = 4_000;

const META_KEYS = new Set([
  "$schema",
  "$id",
  "$comment",
  "$anchor",
  "$defs",
  "definitions",
  "$dynamicAnchor",
  "$dynamicRef",
  "$vocabulary",
]);
/** Keywords whose value is a single schema. */
const SCHEMA_VALUED = new Set([
  "items",
  "additionalProperties",
  "not",
  "contains",
  "propertyNames",
  "if",
  "then",
  "else",
  "additionalItems",
  "unevaluatedItems",
  "unevaluatedProperties",
]);
/** Keywords whose value is a list of schemas. */
const SCHEMA_LISTS = new Set(["anyOf", "oneOf", "allOf", "prefixItems"]);
/** Keywords whose value maps names to schemas. Their keys are names, never keywords. */
const SCHEMA_MAPS = new Set(["properties", "patternProperties", "dependentSchemas"]);

function isObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function resolveLocalRef(root: JsonObject, ref: string): JsonObject | undefined {
  if (!ref.startsWith("#/")) return undefined;
  let node: unknown = root;
  for (const raw of ref.slice(2).split("/")) {
    const key = decodeURIComponent(raw).replace(/~1/g, "/").replace(/~0/g, "~");
    if (!isObject(node)) return undefined;
    node = node[key];
  }
  return isObject(node) ? node : undefined;
}

function describedAny(siblings: JsonObject): JsonObject {
  return typeof siblings["description"] === "string"
    ? { description: siblings["description"] }
    : {};
}

/** Inlines local `$ref`s and drops meta keywords. Recursive or remote refs become `{}`. */
function inlineRefs(
  node: unknown,
  root: JsonObject,
  stack: readonly string[],
  budget: { nodes: number }
): unknown {
  if (!isObject(node)) return node;
  budget.nodes -= 1;
  if (budget.nodes < 0) return describedAny(node);
  const ref = node["$ref"];
  if (typeof ref === "string") {
    const { $ref: _ref, ...siblings } = node;
    const target =
      stack.includes(ref) || stack.length >= MAX_REF_DEPTH ? undefined : resolveLocalRef(root, ref);
    if (!target) return describedAny(siblings);
    return inlineRefs({ ...target, ...siblings }, root, [...stack, ref], budget);
  }
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(node)) {
    if (META_KEYS.has(key)) continue;
    if (SCHEMA_MAPS.has(key) && isObject(value)) {
      out[key] = Object.fromEntries(
        Object.entries(value).map(([name, schema]) => [
          name,
          inlineRefs(schema, root, stack, budget),
        ])
      );
    } else if (SCHEMA_LISTS.has(key) && Array.isArray(value)) {
      out[key] = value.map((schema) => inlineRefs(schema, root, stack, budget));
    } else if (SCHEMA_VALUED.has(key) && isObject(value)) {
      out[key] = inlineRefs(value, root, stack, budget);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** Folds top-level `allOf`/`anyOf`/`oneOf` into one object, which every provider requires. */
function flattenTopLevel(schema: JsonObject): JsonObject {
  const { allOf, anyOf, oneOf, ...base } = schema;
  const properties: JsonObject = isObject(base["properties"]) ? { ...base["properties"] } : {};
  const required = new Set(
    Array.isArray(base["required"])
      ? base["required"].filter((key): key is string => typeof key === "string")
      : []
  );
  const merge = (variants: unknown, mode: "all" | "any") => {
    if (!Array.isArray(variants)) return;
    let commonRequired: Set<string> | undefined;
    for (const variant of variants) {
      if (!isObject(variant)) continue;
      const flat = flattenTopLevel(variant);
      if (isObject(flat["properties"])) {
        for (const [name, value] of Object.entries(flat["properties"])) {
          if (!(name in properties)) properties[name] = value;
        }
      }
      const variantReq = new Set<string>(
        Array.isArray(flat["required"])
          ? flat["required"].filter((name): name is string => typeof name === "string")
          : []
      );
      if (mode === "all") {
        for (const name of variantReq) required.add(name);
      } else if (commonRequired === undefined) {
        commonRequired = variantReq;
      } else {
        const nextCommon = new Set<string>();
        for (const name of commonRequired) {
          if (variantReq.has(name)) nextCommon.add(name);
        }
        commonRequired = nextCommon;
      }
    }
    if (mode === "any" && commonRequired) {
      for (const name of commonRequired) required.add(name);
    }
  };
  merge(allOf, "all");
  // Fields required in every alternative remain required overall; branch-only fields stay optional.
  merge(anyOf, "any");
  merge(oneOf, "any");
  const requiredList = [...required].filter((name) => name in properties);
  return {
    ...base,
    type: "object",
    properties,
    ...(requiredList.length ? { required: requiredList } : { required: undefined }),
  };
}

function withoutUndefined(schema: JsonObject): JsonObject {
  return Object.fromEntries(Object.entries(schema).filter(([, value]) => value !== undefined));
}

/**
 * A schema every provider accepts as tool parameters: a plain top-level object with local refs
 * inlined and meta keywords removed. Nested JSON Schema stays as it is; Anthropic and
 * OpenAI-compatible APIs accept it.
 */
export function toPortableToolSchema(schema: unknown): JsonObject {
  if (!isObject(schema)) return { type: "object", properties: {} };
  const inlined = inlineRefs(schema, schema, [], { nodes: MAX_SCHEMA_NODES });
  return withoutUndefined(flattenTopLevel(isObject(inlined) ? inlined : {}));
}

const GEMINI_TYPES = new Set(["string", "number", "integer", "boolean", "array", "object"]);
const GEMINI_FORMATS: Record<string, Set<string>> = {
  string: new Set(["date-time", "enum"]),
  number: new Set(["float", "double"]),
  integer: new Set(["int32", "int64"]),
};
const MAX_GEMINI_DEPTH = 24;

function inferType(node: JsonObject): string {
  if (isObject(node["properties"])) return "object";
  if (node["items"] !== undefined || node["prefixItems"] !== undefined) return "array";
  return "string";
}

function mergeAllOf(node: JsonObject): JsonObject {
  const { allOf, ...rest } = node;
  if (!Array.isArray(allOf)) return node;
  const merged: JsonObject = { ...rest };
  for (const part of allOf) {
    if (!isObject(part)) continue;
    const flat = mergeAllOf(part);
    for (const [key, value] of Object.entries(flat)) {
      if (key === "properties" && isObject(value)) {
        merged["properties"] = {
          ...(isObject(merged["properties"]) ? merged["properties"] : {}),
          ...value,
        };
      } else if (key === "required" && Array.isArray(value)) {
        merged["required"] = [
          ...new Set([...(Array.isArray(merged["required"]) ? merged["required"] : []), ...value]),
        ];
      } else if (!(key in merged)) {
        merged[key] = value;
      }
    }
  }
  return merged;
}

function geminiDescription(node: JsonObject, extra?: string): JsonObject {
  const description = [typeof node["description"] === "string" ? node["description"] : "", extra]
    .filter(Boolean)
    .join(" ");
  return description ? { description } : {};
}

/** Converts one JSON Schema node to the OpenAPI subset Gemini's function declarations accept. */
function toGeminiSchema(input: unknown, depth: number): JsonObject {
  if (!isObject(input) || depth > MAX_GEMINI_DEPTH) return { type: "string" };
  const node = mergeAllOf(input);

  const alternatives = [
    ...(Array.isArray(node["anyOf"]) ? node["anyOf"] : []),
    ...(Array.isArray(node["oneOf"]) ? node["oneOf"] : []),
  ].filter(isObject);
  if (alternatives.length > 0) {
    const nonNull = alternatives.filter((variant) => variant["type"] !== "null");
    const nullable = nonNull.length < alternatives.length || node["nullable"] === true;
    const { anyOf: _anyOf, oneOf: _oneOf, ...rest } = node;
    if (nonNull.length === 0) return { type: "string", nullable: true, ...geminiDescription(rest) };
    if (nonNull.length === 1) {
      const single = toGeminiSchema({ ...rest, ...nonNull[0] }, depth + 1);
      return {
        ...single,
        ...geminiDescription(rest),
        ...(nullable ? { nullable: true } : {}),
      };
    }
    return {
      anyOf: nonNull.map((variant) => toGeminiSchema(variant, depth + 1)),
      ...geminiDescription(rest),
      ...(nullable ? { nullable: true } : {}),
    };
  }

  let nullable = node["nullable"] === true;
  let type = node["type"];
  if (Array.isArray(type)) {
    const types = type.filter((entry): entry is string => typeof entry === "string");
    nullable ||= types.includes("null");
    const concrete = types.filter((entry) => entry !== "null");
    if (concrete.length > 1) {
      return {
        anyOf: concrete.map((entry) => toGeminiSchema({ ...node, type: entry }, depth + 1)),
        ...geminiDescription(node),
        ...(nullable ? { nullable: true } : {}),
      };
    }
    type = concrete[0];
  }
  if (type === "null") return { type: "string", nullable: true, ...geminiDescription(node) };
  const resolvedType = typeof type === "string" && GEMINI_TYPES.has(type) ? type : inferType(node);

  const values =
    "const" in node ? [node["const"]] : Array.isArray(node["enum"]) ? node["enum"] : undefined;
  let enumHint: string | undefined;
  const out: JsonObject = { type: resolvedType };
  if (values) {
    if (values.includes(null)) nullable = true;
    const concrete = values.filter((value) => value !== null);
    if (resolvedType === "string" && concrete.every((value) => typeof value === "string")) {
      if (concrete.length) out["enum"] = concrete;
    } else if (concrete.length) {
      // Gemini accepts enum only on strings; keep the allowed values as guidance instead.
      enumHint = `Allowed values: ${concrete.map((value) => JSON.stringify(value)).join(", ")}.`;
    }
  }
  Object.assign(out, geminiDescription(node, enumHint));
  if (nullable) out["nullable"] = true;

  const format = node["format"];
  if (typeof format === "string" && GEMINI_FORMATS[resolvedType]?.has(format)) {
    out["format"] = format;
  }
  if (resolvedType === "number" || resolvedType === "integer") {
    if (typeof node["minimum"] === "number") out["minimum"] = node["minimum"];
    if (typeof node["maximum"] === "number") out["maximum"] = node["maximum"];
  }
  if (resolvedType === "array") {
    const items = isObject(node["items"])
      ? node["items"]
      : Array.isArray(node["prefixItems"]) && isObject(node["prefixItems"][0])
        ? node["prefixItems"][0]
        : { type: "string" };
    out["items"] = toGeminiSchema(items, depth + 1);
  }
  if (resolvedType === "object" && isObject(node["properties"])) {
    const properties = Object.fromEntries(
      Object.entries(node["properties"]).map(([name, schema]) => [
        name,
        toGeminiSchema(schema, depth + 1),
      ])
    );
    if (Object.keys(properties).length > 0) {
      out["properties"] = properties;
      const required = Array.isArray(node["required"])
        ? node["required"].filter(
            (name): name is string => typeof name === "string" && name in properties
          )
        : [];
      if (required.length) out["required"] = [...new Set(required)];
    }
  }
  // Gemini has rejected whole requests over an object that names no properties, so the model
  // writes one as JSON text. `repairToolCall` reads that back into the object the tool expects.
  if (resolvedType === "object" && !out["properties"] && depth > 0) {
    return {
      ...out,
      type: "string",
      ...geminiDescription(node, "A JSON object, written as text."),
    };
  }
  return out;
}

/**
 * Gemini function-declaration `parameters` for a tool, or `undefined` when the tool takes no
 * arguments: Gemini rejects an object schema whose `properties` is empty.
 */
export function toGeminiToolParameters(schema: unknown): JsonObject | undefined {
  const converted = toGeminiSchema(toPortableToolSchema(schema), 0);
  if (!isObject(converted["properties"]) || Object.keys(converted["properties"]).length === 0) {
    return undefined;
  }
  return { ...converted, type: "object" };
}
