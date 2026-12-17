import React from "react";
import type { ChatElicitationField, ChatElicitationValue } from "@charan-interiors/contracts";
import type { ElicitationValues } from "../state/elicitationValues";

const INPUT_CLASS =
  "w-full rounded-[6px] bg-[var(--surface-base,#ffffff)] px-2.5 py-1.5 text-[16px] sm:text-[13px] font-[440] text-[var(--text-strong,#161616)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.16)] outline-none focus:shadow-[inset_0_0_0_1px_var(--text-strong,#161616)]";

const TEXT_INPUT_TYPE: Record<string, string> = {
  email: "email",
  uri: "url",
  date: "date",
  "date-time": "datetime-local",
};

interface ElicitationFormFieldsProps {
  fields: readonly ChatElicitationField[];
  values: ElicitationValues;
  onChange: (name: string, value: ChatElicitationValue | undefined) => void;
}

/** Renders a connector's form: text, number, yes/no and choice fields, as the MCP spec allows. */
export const ElicitationFormFields: React.FC<ElicitationFormFieldsProps> = ({
  fields,
  values,
  onChange,
}) => (
  <div className="flex flex-col gap-3" data-testid="elicitation-form">
    {fields.map((field) => {
      const id = `elicitation-${field.name}`;
      const label = (
        <span className="text-[12.5px] font-[530] text-[var(--text-strong,#161616)]">
          {field.title ?? field.name}
          {field.required ? (
            <span className="text-[var(--text-muted,#808080)]" aria-hidden="true">
              {" "}
              *
            </span>
          ) : null}
        </span>
      );
      const hint = field.description ? (
        <span className="text-[12px] font-[440] text-[var(--text-muted,#808080)]">
          {field.description}
        </span>
      ) : null;
      const value = values[field.name];

      if (field.kind === "boolean") {
        return (
          <label key={field.name} htmlFor={id} className="flex items-start gap-2">
            <input
              id={id}
              type="checkbox"
              checked={value === true}
              onChange={(event) => onChange(field.name, event.target.checked)}
              className="mt-0.5"
            />
            <span className="flex flex-col gap-0.5">
              {label}
              {hint}
            </span>
          </label>
        );
      }

      if (field.kind === "choice" && field.multiple) {
        const picked = Array.isArray(value) ? value : [];
        return (
          <fieldset key={field.name} className="flex flex-col gap-1">
            <legend className="mb-1">{label}</legend>
            {hint}
            {field.options.map((option) => (
              <label key={option.value} className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={picked.includes(option.value)}
                  onChange={(event) =>
                    onChange(
                      field.name,
                      event.target.checked
                        ? [...picked, option.value]
                        : picked.filter((v) => v !== option.value)
                    )
                  }
                />
                {option.label}
              </label>
            ))}
          </fieldset>
        );
      }

      return (
        <label key={field.name} htmlFor={id} className="flex flex-col gap-1">
          {label}
          {hint}
          {field.kind === "choice" ? (
            <select
              id={id}
              required={field.required}
              value={typeof value === "string" ? value : ""}
              onChange={(event) => onChange(field.name, event.target.value || undefined)}
              className={INPUT_CLASS}
            >
              <option value="">Choose…</option>
              {field.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          ) : field.kind === "number" ? (
            <input
              id={id}
              type="number"
              inputMode={field.integer ? "numeric" : "decimal"}
              required={field.required}
              step={field.integer ? 1 : "any"}
              min={field.minimum}
              max={field.maximum}
              value={typeof value === "number" ? String(value) : ""}
              onChange={(event) => {
                const raw = event.target.value;
                onChange(field.name, raw === "" ? undefined : Number(raw));
              }}
              className={`${INPUT_CLASS} tabular-nums`}
            />
          ) : (
            <input
              id={id}
              type={(field.format && TEXT_INPUT_TYPE[field.format]) ?? "text"}
              required={field.required}
              autoComplete="off"
              minLength={field.minLength}
              maxLength={field.maxLength}
              value={typeof value === "string" ? value : ""}
              onChange={(event) => onChange(field.name, event.target.value)}
              className={INPUT_CLASS}
            />
          )}
        </label>
      );
    })}
  </div>
);
