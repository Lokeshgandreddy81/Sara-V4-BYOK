import type { ChatElicitationField, ChatElicitationValue } from "@charan-interiors/contracts";

export type ElicitationValues = Record<string, ChatElicitationValue | undefined>;

/** The starting answers: each field's default, or empty. */
export function initialElicitationValues(
  fields: readonly ChatElicitationField[]
): ElicitationValues {
  const values: ElicitationValues = {};
  for (const field of fields) {
    if (field.default !== undefined) values[field.name] = field.default;
    else if (field.kind === "boolean") values[field.name] = false;
  }
  return values;
}

/**
 * The first problem with the answers, checked before they are sent. The server-side check is
 * the one that counts; this only saves the user a round trip.
 */
export function elicitationProblem(
  fields: readonly ChatElicitationField[],
  values: ElicitationValues
): string | null {
  for (const field of fields) {
    const label = field.title ?? field.name;
    const value = values[field.name];
    const empty =
      value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
    if (empty) {
      if (field.required) return `${label} is required.`;
      continue;
    }
    if (field.kind === "number" && typeof value === "number") {
      if (field.integer && !Number.isInteger(value)) return `${label} must be a whole number.`;
      if (field.minimum !== undefined && value < field.minimum) {
        return `${label} must be at least ${field.minimum}.`;
      }
      if (field.maximum !== undefined && value > field.maximum) {
        return `${label} must be at most ${field.maximum}.`;
      }
    }
    if (field.kind === "text" && typeof value === "string") {
      if (field.minLength !== undefined && value.length < field.minLength) {
        return `${label} must be at least ${field.minLength} characters.`;
      }
    }
    if (field.kind === "choice" && field.multiple && Array.isArray(value)) {
      if (field.minItems !== undefined && value.length < field.minItems) {
        return `Pick at least ${field.minItems} for ${label}.`;
      }
      if (field.maxItems !== undefined && value.length > field.maxItems) {
        return `Pick at most ${field.maxItems} for ${label}.`;
      }
    }
  }
  return null;
}

/** The answers to send: empty optional fields left out, datetime-local made a full timestamp. */
export function elicitationSubmission(
  fields: readonly ChatElicitationField[],
  values: ElicitationValues
): Record<string, ChatElicitationValue> {
  const out: Record<string, ChatElicitationValue> = {};
  for (const field of fields) {
    const value = values[field.name];
    if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) {
      continue;
    }
    if (field.kind === "text" && field.format === "date-time" && typeof value === "string") {
      const parsed = new Date(value);
      out[field.name] = Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
    } else {
      out[field.name] = value;
    }
  }
  return out;
}
