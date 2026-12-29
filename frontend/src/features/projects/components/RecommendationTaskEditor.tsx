import React, { useState } from "react";
import { Check, X } from "lucide-react";
import type { ComparisonTablePayload } from "@charan-interiors/contracts";
import type { ProjectTask } from "./projectTypes";

type Recommendation = NonNullable<ComparisonTablePayload["recommendation"]>;

export interface RecommendationTaskEditorProps {
  recommendation: Recommendation;
  projectName: string;
  onSave: (task: ProjectTask) => void;
  onCancel: () => void;
}

export const RecommendationTaskEditor: React.FC<RecommendationTaskEditorProps> = ({
  recommendation,
  projectName,
  onSave,
  onCancel,
}) => {
  const [title, setTitle] = useState(recommendation.optionId);
  const [description, setDescription] = useState(recommendation.rationale);
  const [estimatedDays, setEstimatedDays] = useState(1);

  const save = () => {
    if (!title.trim() || !Number.isFinite(estimatedDays)) return;
    onSave({
      id:
        globalThis.crypto?.randomUUID?.() ??
        `task-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      title: title.trim(),
      ...(description.trim() ? { description: description.trim() } : {}),
      status: "planned",
      estimatedDays: Math.min(365, Math.max(1, Math.round(estimatedDays || 1))),
      delayDays: 0,
    });
  };

  return (
    <section
      aria-labelledby="recommendation-task-heading"
      className="mx-auto mb-2 mt-4 w-[calc(100%-2rem)] max-w-3xl rounded-2xl border border-neutral-300 bg-neutral-50 p-4 shadow-sm"
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 id="recommendation-task-heading" className="font-serif text-base text-neutral-900">
            Save recommendation as a task
          </h2>
          <p className="mt-1 text-xs text-neutral-500">
            Review the details before adding it to {projectName}.
          </p>
        </div>
        <button
          type="button"
          aria-label="Cancel recommendation task"
          onClick={onCancel}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)]"
        >
          <X size={15} />
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-xs font-medium text-neutral-600">
          Task title
          <input
            aria-label="Recommendation task title"
            type="text"
            autoComplete="off"
            maxLength={200}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="min-h-11 min-w-0 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-base text-[var(--text-strong,#161616)] outline-none focus:border-[var(--border-strong,rgba(0,0,0,0.28))] focus:ring-2 focus:ring-[var(--border-weak,rgba(0,0,0,0.16))] sm:min-h-0 sm:text-sm"
          />
        </label>
        <label className="grid gap-1 text-xs font-medium text-neutral-600">
          Estimated duration{" "}
          <span className="font-normal text-neutral-500">
            Calendar days · starting value is editable
          </span>
          <input
            aria-label="Recommendation task duration in calendar days"
            type="number"
            autoComplete="off"
            min={1}
            max={365}
            step={1}
            value={estimatedDays}
            onChange={(event) => setEstimatedDays(Number(event.target.value))}
            className="min-h-11 min-w-0 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-base text-[var(--text-strong,#161616)] outline-none focus:border-[var(--border-strong,rgba(0,0,0,0.28))] focus:ring-2 focus:ring-[var(--border-weak,rgba(0,0,0,0.16))] sm:min-h-0 sm:text-sm"
          />
        </label>
        <label className="grid gap-1 text-xs font-medium text-neutral-600 sm:col-span-2">
          Details{" "}
          <span className="font-normal text-neutral-500">From the recommendation rationale</span>
          <textarea
            aria-label="Recommendation task details"
            autoComplete="off"
            maxLength={2_000}
            rows={3}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className="min-h-11 min-w-0 resize-y rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-base text-[var(--text-strong,#161616)] outline-none focus:border-[var(--border-strong,rgba(0,0,0,0.28))] focus:ring-2 focus:ring-[var(--border-weak,rgba(0,0,0,0.16))] sm:min-h-0 sm:text-sm"
          />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!title.trim() || !Number.isFinite(estimatedDays)}
          onClick={save}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-neutral-900 px-4 py-2 text-xs font-medium text-white hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Check size={13} /> Save task to project
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-4 py-2 text-xs font-medium text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#ededed)]"
        >
          Cancel
        </button>
      </div>
    </section>
  );
};
