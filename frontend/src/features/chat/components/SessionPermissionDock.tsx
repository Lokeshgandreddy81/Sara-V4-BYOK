import React from "react";
import { ShieldAlert } from "lucide-react";
import type { ChatElicitationValue, ChatPermissionRequest } from "@charan-interiors/contracts";
import { ElicitationFormFields } from "./ElicitationFormFields";
import { useElicitationForm } from "../state/useElicitationForm";
import {
  OpenCodeQuestionCard,
  OPENCODE_QUESTION_CONTRAST_BTN,
  OPENCODE_QUESTION_GHOST_BTN,
  OPENCODE_QUESTION_NEUTRAL_BTN,
} from "./intelligent-ui/OpenCodeQuestionCard";
import { formatPermissionActionKindLabel, type PermissionDecision } from "../state/permissionGate";

interface SessionPermissionDockProps {
  request: ChatPermissionRequest;
  activeEffort?: string;
  /** `formValues` accompanies an approval only when the request carries a connector's form. */
  onDecision: (
    decision: PermissionDecision,
    formValues?: Record<string, ChatElicitationValue>
  ) => void;
}

const SANDBOX_LABELS: Record<NonNullable<ChatPermissionRequest["sandboxScope"]>, string> = {
  workspace: "Workspace",
  read_only: "Read-only",
  external: "External",
};

/**
 * OpenCode-aligned permission prompt (`dock-prompt[data-kind="permission"]`) rendered inside
 * the morphed composer slot whenever Sara proposes a consequential mutation or external action.
 */
export const SessionPermissionDock: React.FC<SessionPermissionDockProps> = ({
  request,
  activeEffort,
  onDecision,
}) => {
  const form = request.form;
  const answers = useElicitationForm(form?.fields, (formValues) =>
    onDecision("approve_once", formValues)
  );
  const submitForm = answers.submit;
  const actionLabel = formatPermissionActionKindLabel(request.actionKind);
  const sandboxLabel = request.sandboxScope ? SANDBOX_LABELS[request.sandboxScope] : "Workspace";
  const effortLabel = request.effort || activeEffort;
  const metaParts = [actionLabel, sandboxLabel, effortLabel ? `Effort: ${effortLabel}` : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <section
      aria-label="Permission required"
      data-testid="session-permission-dock"
      data-slot="permission-prompt"
      className="pointer-events-auto mx-auto w-full max-w-[44rem]"
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
        const inField =
          event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement;
        if (inField) return;
        if (event.key === "Escape") {
          event.preventDefault();
          onDecision("decline");
        } else if (form) {
          return;
        } else if (event.key === "y" || event.key === "Y") {
          event.preventDefault();
          onDecision("approve_once");
        } else if (!request.oneTime && (event.key === "a" || event.key === "A")) {
          event.preventDefault();
          onDecision("approve_thread");
        }
      }}
    >
      <OpenCodeQuestionCard
        footer={
          <>
            <button
              type="button"
              aria-keyshortcuts="Escape"
              onClick={() => onDecision("decline")}
              className={OPENCODE_QUESTION_GHOST_BTN}
            >
              {form ? "Decline" : "Deny"}
            </button>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {form ? (
                <button
                  type="button"
                  onClick={submitForm}
                  className={OPENCODE_QUESTION_CONTRAST_BTN}
                >
                  Submit
                </button>
              ) : (
                <>
                  {/* A connector's own question is answered once and never remembered. */}
                  {request.oneTime ? null : (
                    <button
                      type="button"
                      aria-keyshortcuts="a"
                      onClick={() => onDecision("approve_thread")}
                      className={OPENCODE_QUESTION_NEUTRAL_BTN}
                    >
                      Allow always
                    </button>
                  )}
                  <button
                    type="button"
                    aria-keyshortcuts="y"
                    onClick={() => onDecision("approve_once")}
                    className={OPENCODE_QUESTION_CONTRAST_BTN}
                  >
                    Allow once
                  </button>
                </>
              )}
            </div>
          </>
        }
      >
        <div className="flex flex-col gap-1">
          <div className="flex min-h-[24px] flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[13px] font-[440] text-[var(--text-weak,#5c5c5c)]">
              <ShieldAlert
                size={14}
                strokeWidth={1.8}
                className="shrink-0 text-[var(--text-muted,#808080)]"
                aria-hidden="true"
              />
              <span data-testid="session-permission-requester">
                {request.subagentName
                  ? `${request.subagentName} needs permission`
                  : request.oneTime
                    ? "A connector is asking"
                    : "Permission required"}
              </span>
            </div>
            {metaParts && (
              <span className="text-[12px] font-[440] text-[var(--text-muted,#808080)] tabular-nums">
                {metaParts}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-baseline gap-2 pt-0.5">
            <h4 className="text-[13px] font-[530] leading-[1.4] tracking-[-0.04px] text-[var(--text-strong,#161616)]">
              {request.title}
            </h4>
            {request.target ? (
              <code className="rounded-[5px] bg-[var(--surface-raised,#fafafa)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--text-strong,#161616)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.10)] [overflow-wrap:anywhere]">
                {request.target}
              </code>
            ) : null}
          </div>

          {request.summary ? (
            <p className="text-[13px] font-[440] leading-[1.5] text-[var(--text-weak,#5c5c5c)] [overflow-wrap:anywhere]">
              {request.summary}
            </p>
          ) : null}
        </div>

        {form ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submitForm();
            }}
            className="flex flex-col gap-2"
          >
            <ElicitationFormFields
              fields={form.fields}
              values={answers.values}
              onChange={answers.setValue}
            />
            {answers.problem ? (
              <p role="alert" className="text-[12.5px] font-[440] text-rose-700">
                {answers.problem}
              </p>
            ) : null}
            {/* Lets Enter in a text field submit the form. */}
            <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
          </form>
        ) : null}

        {request.details && request.details.length > 0 && (
          <div className="flex flex-col gap-1 rounded-[6px] bg-[var(--surface-raised,#fafafa)] px-2.5 py-2 text-[12px] font-[440] leading-[1.4] text-[var(--text-weak,#5c5c5c)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)]">
            {request.details.map((detail, idx) => (
              <div key={`${detail}-${idx}`} className="[overflow-wrap:anywhere]">
                {detail}
              </div>
            ))}
          </div>
        )}
      </OpenCodeQuestionCard>
    </section>
  );
};
