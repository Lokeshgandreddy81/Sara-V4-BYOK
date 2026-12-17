import type { ChatElicitationField, ChatElicitationValue } from "@charan-interiors/contracts";

/**
 * MCP form elicitation: turns a server's `requestedSchema` into form fields Sara can show, and
 * checks the user's answers against it before anything goes back to the server. The spec allows
 * only flat objects of primitive fields; anything else is refused rather than guessed at.
 */

// The MCP reference server's own sample form has 13 fields.
const MAX_FIELDS = 24;
const MAX_OPTIONS = 50;
const MAX_TEXT_LENGTH = 2_000;
const MAX_LABEL_LENGTH = 200;
const TEXT_FORMATS = new Set(["email", "uri", "date", "date-time"]);

function label(value: unknown): string | undefined {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, MAX_LABEL_LENGTH)
    : undefined;
}

function finite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function count(value: unknown): number | undefined {
  const n = finite(value);
  return n !== undefined && Number.isInteger(n) && n >= 0 ? n : undefined;
}

/** `enum` with optional `enumNames`, or `oneOf`/`anyOf` of `{ const, title }`. */
function readOptions(
  spec: Record<string, unknown>
): Array<{ value: string; label: string }> | null {
  const titled = Array.isArray(spec["oneOf"]) ? spec["oneOf"] : spec["anyOf"];
  if (Array.isArray(titled)) {
    const options = titled.map((entry) => {
      const option = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : {};
      return typeof option["const"] === "string"
        ? { value: option["const"], label: label(option["title"]) ?? option["const"] }
        : null;
    });
    return options.every((option) => option !== null) ? options : null;
  }
  if (!Array.isArray(spec["enum"])) return null;
  const names = Array.isArray(spec["enumNames"]) ? spec["enumNames"] : [];
  if (!spec["enum"].every((value) => typeof value === "string")) return null;
  return (spec["enum"] as string[]).map((value, index) => ({
    value,
    label: label(names[index]) ?? value,
  }));
}

function parseField(name: string, raw: unknown, required: boolean): ChatElicitationField | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const spec = raw as Record<string, unknown>;
  const base = {
    name,
    required,
    ...(label(spec["title"]) ? { title: label(spec["title"])! } : {}),
    ...(label(spec["description"]) ? { description: label(spec["description"])! } : {}),
  };
  const type = spec["type"];

  if (type === "array") {
    const items =
      spec["items"] && typeof spec["items"] === "object"
        ? (spec["items"] as Record<string, unknown>)
        : {};
    const options = readOptions(items);
    if (!options?.length || options.length > MAX_OPTIONS) return null;
    const defaults = Array.isArray(spec["default"])
      ? spec["default"].filter((value): value is string => typeof value === "string")
      : undefined;
    return {
      ...base,
      kind: "choice",
      multiple: true,
      options,
      ...(count(spec["minItems"]) !== undefined ? { minItems: count(spec["minItems"])! } : {}),
      ...(count(spec["maxItems"]) !== undefined ? { maxItems: count(spec["maxItems"])! } : {}),
      ...(defaults?.length ? { default: defaults } : {}),
    };
  }
  if (type === "string" || (type === undefined && (spec["enum"] || spec["oneOf"]))) {
    const options = readOptions(spec);
    if (options) {
      if (!options.length || options.length > MAX_OPTIONS) return null;
      return {
        ...base,
        kind: "choice",
        multiple: false,
        options,
        ...(typeof spec["default"] === "string" ? { default: spec["default"] } : {}),
      };
    }
    if (type !== "string") return null;
    const format = typeof spec["format"] === "string" ? spec["format"] : undefined;
    if (format && !TEXT_FORMATS.has(format)) return null;
    const maxLength = Math.min(count(spec["maxLength"]) ?? MAX_TEXT_LENGTH, MAX_TEXT_LENGTH);
    return {
      ...base,
      kind: "text",
      ...(format ? { format: format as "email" | "uri" | "date" | "date-time" } : {}),
      ...(count(spec["minLength"]) !== undefined ? { minLength: count(spec["minLength"])! } : {}),
      maxLength,
      ...(typeof spec["default"] === "string" ? { default: spec["default"] } : {}),
    };
  }
  if (type === "number" || type === "integer") {
    return {
      ...base,
      kind: "number",
      integer: type === "integer",
      ...(finite(spec["minimum"]) !== undefined ? { minimum: finite(spec["minimum"])! } : {}),
      ...(finite(spec["maximum"]) !== undefined ? { maximum: finite(spec["maximum"])! } : {}),
      ...(finite(spec["default"]) !== undefined ? { default: finite(spec["default"])! } : {}),
    };
  }
  if (type === "boolean") {
    return {
      ...base,
      kind: "boolean",
      ...(typeof spec["default"] === "boolean" ? { default: spec["default"] } : {}),
    };
  }
  return null;
}

/** The form fields for a `requestedSchema`, or null when Sara cannot show it faithfully. */
export function parseElicitationSchema(schema: unknown): ChatElicitationField[] | null {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return null;
  const s = schema as Record<string, unknown>;
  if (s["type"] !== undefined && s["type"] !== "object") return null;
  const properties = s["properties"];
  if (!properties || typeof properties !== "object" || Array.isArray(properties)) return null;
  const entries = Object.entries(properties as Record<string, unknown>);
  if (entries.length === 0 || entries.length > MAX_FIELDS) return null;
  const required = new Set(
    Array.isArray(s["required"])
      ? s["required"].filter((name): name is string => typeof name === "string")
      : []
  );
  const fields: ChatElicitationField[] = [];
  for (const [name, raw] of entries) {
    const field = parseField(name, raw, required.has(name));
    // One field Sara can't show means the form can't be answered honestly.
    if (!field) return null;
    fields.push(field);
  }
  return fields;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function checkText(
  field: Extract<ChatElicitationField, { kind: "text" }>,
  value: string
): string | null {
  if (field.minLength !== undefined && value.length < field.minLength) {
    return `must be at least ${field.minLength} characters`;
  }
  if (value.length > (field.maxLength ?? MAX_TEXT_LENGTH)) return "is too long";
  if (!value) return null;
  switch (field.format) {
    case "email":
      return EMAIL_RE.test(value) ? null : "must be an email address";
    case "uri":
      try {
        new URL(value);
        return null;
      } catch {
        return "must be a URL";
      }
    case "date":
      return DATE_RE.test(value) && !Number.isNaN(Date.parse(value)) ? null : "must be a date";
    case "date-time":
      return Number.isNaN(Date.parse(value)) ? "must be a date and time" : null;
    default:
      return null;
  }
}

/**
 * Checks the user's answers against the form. Returns the content to send back, keeping only
 * the form's own fields, or the first problem found.
 */
export function validateElicitationValues(
  fields: readonly ChatElicitationField[],
  values: Record<string, unknown>
): { ok: true; content: Record<string, ChatElicitationValue> } | { ok: false; error: string } {
  const content: Record<string, ChatElicitationValue> = {};
  for (const field of fields) {
    const name = field.title ?? field.name;
    const value = values[field.name];
    const empty =
      value === undefined ||
      value === null ||
      value === "" ||
      (Array.isArray(value) && value.length === 0);
    if (empty) {
      if (field.required) return { ok: false, error: `${name} is required.` };
      continue;
    }
    switch (field.kind) {
      case "text": {
        if (typeof value !== "string") return { ok: false, error: `${name} must be text.` };
        const problem = checkText(field, value);
        if (problem) return { ok: false, error: `${name} ${problem}.` };
        content[field.name] = value;
        break;
      }
      case "number": {
        if (typeof value !== "number" || !Number.isFinite(value)) {
          return { ok: false, error: `${name} must be a number.` };
        }
        if (field.integer && !Number.isInteger(value)) {
          return { ok: false, error: `${name} must be a whole number.` };
        }
        if (field.minimum !== undefined && value < field.minimum) {
          return { ok: false, error: `${name} must be at least ${field.minimum}.` };
        }
        if (field.maximum !== undefined && value > field.maximum) {
          return { ok: false, error: `${name} must be at most ${field.maximum}.` };
        }
        content[field.name] = value;
        break;
      }
      case "boolean":
        if (typeof value !== "boolean") return { ok: false, error: `${name} must be yes or no.` };
        content[field.name] = value;
        break;
      case "choice": {
        const allowed = new Set(field.options.map((option) => option.value));
        if (field.multiple) {
          if (
            !Array.isArray(value) ||
            !value.every((v) => typeof v === "string" && allowed.has(v))
          ) {
            return { ok: false, error: `${name} has a choice that isn't offered.` };
          }
          const picked = [...new Set(value as string[])];
          if (field.minItems !== undefined && picked.length < field.minItems) {
            return { ok: false, error: `Pick at least ${field.minItems} for ${name}.` };
          }
          if (field.maxItems !== undefined && picked.length > field.maxItems) {
            return { ok: false, error: `Pick at most ${field.maxItems} for ${name}.` };
          }
          content[field.name] = picked;
        } else {
          if (typeof value !== "string" || !allowed.has(value)) {
            return { ok: false, error: `${name} has a choice that isn't offered.` };
          }
          content[field.name] = value;
        }
        break;
      }
    }
  }
  return { ok: true, content };
}
