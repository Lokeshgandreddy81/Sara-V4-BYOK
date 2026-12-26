import React from "react";
import type { ChatElicitationField, ChatElicitationValue } from "@charan-interiors/contracts";
import { useElicitationForm } from "../state/useElicitationForm";
import { ElicitationFormFields } from "./ElicitationFormFields";

interface ElicitationFormPanelProps {
  fields: readonly ChatElicitationField[];
  onSubmit: (values: Record<string, ChatElicitationValue>) => void;
  onDecline: () => void;
  disabled?: boolean;
  /** Smaller buttons for the inbox and agent rows. */
  compact?: boolean;
}

/**
 * A connector's form with its own Submit and Decline, for the places that show a pending
 * request outside the main prompt: the approvals inbox and an agent's approval bar.
 */
export const ElicitationFormPanel: React.FC<ElicitationFormPanelProps> = ({
  fields,
  onSubmit,
  onDecline,
  disabled = false,
  compact = false,
}) => {
  const form = useElicitationForm(fields, onSubmit);
  const size = compact ? "px-2 py-1 text-[11px]" : "px-2.5 py-1 text-[12px]";
  return (
    <form
      className="flex w-full flex-col gap-2"
      data-testid="elicitation-form-panel"
      onSubmit={(event) => {
        event.preventDefault();
        form.submit();
      }}
    >
      <ElicitationFormFields fields={fields} values={form.values} onChange={form.setValue} />
      <p className="text-[11px] text-[var(--text-muted,#808080)]">
        Never enter passwords, keys or tokens here.
      </p>
      {form.problem ? (
        <p role="alert" className="text-[12px] text-rose-700">
          {form.problem}
        </p>
      ) : null}
      <div className="flex items-center justify-end gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={onDecline}
          className={`rounded-md font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 ${size}`}
        >
          Decline
        </button>
        <button
          type="submit"
          disabled={disabled}
          className={`rounded-md bg-[var(--text-strong,#171717)] font-medium text-[var(--surface-base,#ffffff)] disabled:opacity-50 ${size}`}
        >
          Submit
        </button>
      </div>
    </form>
  );
};
