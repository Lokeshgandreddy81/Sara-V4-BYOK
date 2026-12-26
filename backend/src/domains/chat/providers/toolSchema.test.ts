import assert from "node:assert/strict";
import test from "node:test";
import { toGeminiToolParameters, toPortableToolSchema } from "./toolSchema.js";

/** Walks every schema node (not property names) and returns the keywords used. */
function keywords(schema: unknown): Set<string> {
  const found = new Set<string>();
  const walk = (node: unknown, isPropertyMap: boolean) => {
    if (Array.isArray(node)) return node.forEach((entry) => walk(entry, false));
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node)) {
      if (!isPropertyMap) found.add(key);
      walk(value, !isPropertyMap && key === "properties");
    }
  };
  walk(schema, false);
  return found;
}

/** The keywords Gemini's function-declaration Schema accepts. */
const GEMINI_KEYWORDS = new Set([
  "type",
  "format",
  "description",
  "nullable",
  "enum",
  "properties",
  "required",
  "items",
  "anyOf",
  "minimum",
  "maximum",
]);

// Shapes taken from live public MCP servers (2026-12-17).
const noArguments = {
  type: "object",
  $schema: "https://json-schema.org/draft/2020-12/schema",
  properties: {},
};
const deepWikiAsk = {
  properties: {
    repoName: {
      anyOf: [{ type: "string" }, { items: { type: "string" }, type: "array" }],
      description: "GitHub repository or list of repositories (max 10) in owner/repo format.",
    },
    question: { description: "The question to ask about the repository.", type: "string" },
  },
  required: ["repoName", "question"],
  type: "object",
  additionalProperties: false,
};

// A Pydantic-generated schema, as FastMCP servers send it.
const pydanticStyle = {
  $schema: "http://json-schema.org/draft-07/schema#",
  $defs: {
    Priority: { enum: ["low", "high"], type: "string", title: "Priority" },
    Label: {
      type: "object",
      properties: { name: { type: "string" }, color: { type: ["string", "null"] } },
      required: ["name"],
    },
    Node: {
      type: "object",
      properties: {
        value: { type: "string" },
        children: { type: "array", items: { $ref: "#/$defs/Node" } },
      },
    },
  },
  type: "object",
  properties: {
    title: { type: "string", minLength: 1, maxLength: 200, pattern: "^\\S" },
    url: { type: "string", format: "uri" },
    due: { type: "string", format: "date-time" },
    priority: { $ref: "#/$defs/Priority", default: "low" },
    labels: { type: "array", items: { $ref: "#/$defs/Label" }, minItems: 1 },
    assignee: { anyOf: [{ type: "string" }, { type: "null" }], default: null },
    estimate: { type: "integer", enum: [1, 2, 3, 5, 8], exclusiveMinimum: 0 },
    kind: { const: "issue" },
    tags: { type: "array" },
    tree: { $ref: "#/$defs/Node" },
    remote: { $ref: "https://example.com/schema.json", description: "Remote shape" },
    default: { type: "boolean", description: "A parameter literally named default" },
    metadata: { type: "object", additionalProperties: true, properties: {} },
  },
  required: ["title", "missing_field", "default"],
};

test("portable schemas are plain top-level objects every provider accepts", () => {
  assert.deepEqual(toPortableToolSchema(noArguments), { type: "object", properties: {} });
  assert.deepEqual(toPortableToolSchema(undefined), { type: "object", properties: {} });
  assert.deepEqual(toPortableToolSchema({ properties: { q: { type: "string" } } }), {
    type: "object",
    properties: { q: { type: "string" } },
  });

  const portable = toPortableToolSchema(pydanticStyle);
  const used = keywords(portable);
  for (const meta of ["$schema", "$defs", "$ref", "definitions"]) assert.ok(!used.has(meta), meta);
  const properties = portable["properties"] as Record<string, Record<string, unknown>>;
  assert.deepEqual(properties["priority"], {
    enum: ["low", "high"],
    type: "string",
    title: "Priority",
    default: "low",
  });
  // A recursive ref is inlined until it repeats, then left open.
  const tree = properties["tree"] as { properties: { children: { items: unknown } } };
  assert.deepEqual(tree.properties.children.items, {});
  assert.deepEqual(properties["remote"], { description: "Remote shape" });
  // A required name that no property declares is dropped; a property named "default" stays.
  assert.deepEqual(portable["required"], ["title", "default"]);
  assert.ok(properties["default"]);
});

test("top-level unions become one object, so Anthropic and OpenAI accept them", () => {
  const portable = toPortableToolSchema({
    oneOf: [
      { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
      { type: "object", properties: { slug: { type: "string" } }, required: ["slug"] },
    ],
    allOf: [{ properties: { workspace: { type: "string" } }, required: ["workspace"] }],
  });
  assert.equal(portable["type"], "object");
  assert.equal(portable["oneOf"], undefined);
  assert.deepEqual(Object.keys(portable["properties"] as object).sort(), [
    "id",
    "slug",
    "workspace",
  ]);
  // Only allOf members are always required; either alternative may be the one supplied.
  assert.deepEqual(portable["required"], ["workspace"]);
});

test("tools without arguments send no Gemini parameters", () => {
  assert.equal(toGeminiToolParameters(noArguments), undefined);
  assert.equal(toGeminiToolParameters({ type: "object", properties: {}, required: [] }), undefined);
  assert.equal(toGeminiToolParameters(undefined), undefined);
});

test("Gemini parameters use only the keywords Gemini accepts", () => {
  for (const schema of [deepWikiAsk, pydanticStyle]) {
    const parameters = toGeminiToolParameters(schema);
    assert.ok(parameters);
    assert.equal(parameters["type"], "object");
    for (const keyword of keywords(parameters)) {
      assert.ok(GEMINI_KEYWORDS.has(keyword), `unexpected Gemini keyword ${keyword}`);
    }
  }
});

test("Gemini conversion keeps the meaning it can express", () => {
  const parameters = toGeminiToolParameters(pydanticStyle)!;
  const p = parameters["properties"] as Record<string, Record<string, unknown>>;
  assert.deepEqual(p["url"], { type: "string" });
  assert.deepEqual(p["due"], { type: "string", format: "date-time" });
  assert.deepEqual(p["priority"], { type: "string", enum: ["low", "high"] });
  assert.deepEqual(p["assignee"], { type: "string", nullable: true });
  assert.deepEqual(p["kind"], { type: "string", enum: ["issue"] });
  assert.deepEqual(p["estimate"], {
    type: "integer",
    description: "Allowed values: 1, 2, 3, 5, 8.",
  });
  assert.deepEqual(p["tags"], { type: "array", items: { type: "string" } });
  assert.deepEqual(p["labels"], {
    type: "array",
    items: {
      type: "object",
      properties: { name: { type: "string" }, color: { type: "string", nullable: true } },
      required: ["name"],
    },
  });
  // Gemini refuses an object that names no properties, so the model writes it as text.
  assert.deepEqual(p["metadata"], {
    type: "string",
    description: "A JSON object, written as text.",
  });
  assert.deepEqual(parameters["required"], ["title", "default"]);

  const deepWiki = toGeminiToolParameters(deepWikiAsk)!;
  assert.deepEqual((deepWiki["properties"] as Record<string, unknown>)["repoName"], {
    anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
    description: "GitHub repository or list of repositories (max 10) in owner/repo format.",
  });
});

test("type unions and nulls map to Gemini's nullable and anyOf", () => {
  const parameters = toGeminiToolParameters({
    type: "object",
    properties: {
      either: { type: ["string", "integer", "null"] },
      onlyNull: { type: "null" },
      maybeList: { anyOf: [{ type: "array", items: { type: "integer" } }, { type: "null" }] },
    },
  })!;
  const p = parameters["properties"] as Record<string, unknown>;
  assert.deepEqual(p["either"], {
    anyOf: [{ type: "string" }, { type: "integer" }],
    nullable: true,
  });
  assert.deepEqual(p["onlyNull"], { type: "string", nullable: true });
  assert.deepEqual(p["maybeList"], {
    type: "array",
    items: { type: "integer" },
    nullable: true,
  });
});

test("a huge or self-referencing schema is bounded instead of blowing up the turn", () => {
  const defs: Record<string, unknown> = {};
  for (let i = 0; i < 40; i += 1) {
    defs[`D${i}`] = {
      type: "object",
      properties: { a: { $ref: `#/$defs/D${i + 1}` }, b: { $ref: `#/$defs/D${i + 1}` } },
    };
  }
  defs["D40"] = { type: "string" };
  const schema = { $defs: defs, type: "object", properties: { root: { $ref: "#/$defs/D0" } } };
  const started = Date.now();
  const portable = toPortableToolSchema(schema);
  assert.ok(Date.now() - started < 2_000);
  assert.ok(JSON.stringify(portable).length < 2_000_000);
  assert.ok(toGeminiToolParameters(schema));
});
