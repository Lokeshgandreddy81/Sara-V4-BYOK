import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Plus,
  Redo2,
  Trophy,
  Undo2,
  X,
} from "lucide-react";
import type {
  ChartVisualPayload,
  ComparisonTablePayload,
  ComparisonWorkspaceCell,
  ComparisonWorkspaceCriterion,
  ComparisonWorkspaceEvidence,
} from "@charan-interiors/contracts";
import { ChartVisualRenderer } from "../components/intelligent-ui/ChartVisualRenderer.js";
import {
  useComparisonWorkspace,
  type ComparisonWorkspaceAction,
  type ComparisonWorkspaceData,
  type ComparisonWorkspaceOption,
} from "./comparisonWorkspaceState.js";
import { comparisonCellText } from "./comparisonCellText.js";

type RankedOption = ComparisonWorkspaceOption & { score: number | null };

export function buildComparisonChartPayload(
  options: ComparisonWorkspaceOption[],
  criteria: ComparisonWorkspaceCriterion[],
  cells: ComparisonWorkspaceCell[]
): ChartVisualPayload | null {
  if (options.length < 2) return null;
  const cellByKey = new Map(
    cells.map((cell) => [`${cell.optionId}\u0000${cell.criterionId}`, cell])
  );
  const series = criteria.flatMap((criterion) => {
    const scores = options.map(
      (option) => cellByKey.get(`${option.id}\u0000${criterion.id}`)?.score
    );
    return scores.every(
      (score): score is number => typeof score === "number" && Number.isFinite(score)
    )
      ? [{ label: criterion.name, values: scores }]
      : [];
  });
  if (series.length === 0) return null;
  return {
    type: "chart",
    chartType: "bar",
    title: "Estimated scores by option",
    xAxisLabels: options.map((option) => option.name),
    series,
  };
}

export const ComparisonWorkspaceSkeleton: React.FC = () => (
  <section
    data-testid="comparison-workspace-skeleton"
    role="status"
    aria-label="Preparing comparison workspace"
    className="my-4 w-full space-y-4 p-4 text-neutral-900 sm:p-5"
  >
    <header className="space-y-2">
      <div className="h-5 w-48 animate-pulse motion-reduce:animate-none rounded bg-neutral-200" />
      <div className="h-3 w-64 max-w-full animate-pulse motion-reduce:animate-none rounded bg-neutral-100" />
    </header>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {[0, 1, 2].map((item) => (
        <div key={item} className="space-y-2 rounded-xl bg-neutral-50 p-3">
          <div className="h-3 w-20 animate-pulse motion-reduce:animate-none rounded bg-neutral-200" />
          <div className="h-2 w-full animate-pulse motion-reduce:animate-none rounded bg-neutral-100" />
        </div>
      ))}
    </div>
    <div className="divide-y divide-neutral-100">
      {[0, 1, 2].map((row) => (
        <div key={row} className="grid grid-cols-3 gap-3 p-3">
          {[0, 1, 2].map((column) => (
            <div
              key={column}
              className="h-3 animate-pulse motion-reduce:animate-none rounded bg-neutral-100"
            />
          ))}
        </div>
      ))}
    </div>
  </section>
);

export function cellHasSourcedEvidence(
  cell: ComparisonWorkspaceCell,
  evidence: ComparisonWorkspaceEvidence[]
): boolean {
  const evidenceById = new Map(evidence.map((item) => [item.id, item]));
  return (cell.evidenceIds ?? []).some((id) => {
    const item = evidenceById.get(id);
    return item !== undefined && item.confidence !== "unsourced";
  });
}

export function cellNeedsUnsourcedBadge(
  cell: ComparisonWorkspaceCell,
  evidence: ComparisonWorkspaceEvidence[]
): boolean {
  return cell.score !== undefined && !cellHasSourcedEvidence(cell, evidence);
}

export function getRecommendationEvidence(
  data: ComparisonWorkspaceData
): ComparisonWorkspaceEvidence[] {
  const optionId = data.recommendation?.optionId;
  if (!optionId) return [];
  const evidenceById = new Map(data.evidence.map((item) => [item.id, item]));
  const linkedIds = new Set<string>();
  for (const cell of data.cells) {
    if (cell.optionId !== optionId) continue;
    for (const id of cell.evidenceIds ?? []) linkedIds.add(id);
  }
  return [...linkedIds].flatMap((id) => {
    const item = evidenceById.get(id);
    return item ? [item] : [];
  });
}

export function rankComparisonOptions(
  options: ComparisonWorkspaceOption[],
  criteria: ComparisonWorkspaceCriterion[],
  cells: ComparisonWorkspaceCell[]
): RankedOption[] {
  const cellByKey = new Map(
    cells.map((cell) => [`${cell.optionId}\u0000${cell.criterionId}`, cell])
  );

  return options
    .map((option) => {
      let weightedScore = 0;
      let totalWeight = 0;

      for (const criterion of criteria) {
        const score = cellByKey.get(`${option.id}\u0000${criterion.id}`)?.score;
        const weight = criterion.weight ?? 1;
        if (score === undefined || weight <= 0) continue;
        weightedScore += weight * score;
        totalWeight += weight;
      }

      return { ...option, score: totalWeight > 0 ? weightedScore / totalWeight : null };
    })
    .sort((left, right) => {
      if (left.score === null) return right.score === null ? 0 : 1;
      if (right.score === null) return -1;
      return right.score - left.score;
    });
}

export function createUniqueComparisonId(name: string, existingIds: Iterable<string>): string {
  const taken = new Set(existingIds);
  const base =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "item";
  if (!taken.has(base)) return base;
  let index = 2;
  while (taken.has(`${base}-${index}`)) {
    index += 1;
  }
  return `${base}-${index}`;
}

export function nextSortOptionIndex(
  currentIndex: number,
  key: string,
  count: number
): number | null {
  if (count <= 0) return null;
  if (key === "ArrowDown") return currentIndex < 0 ? 0 : (currentIndex + 1) % count;
  if (key === "ArrowUp") return currentIndex <= 0 ? count - 1 : currentIndex - 1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export function parseValidCellScore(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10) return null;
  return parsed;
}

export function workspaceToComparisonPayload(
  data: ComparisonWorkspaceData
): ComparisonTablePayload {
  const ranked = rankComparisonOptions(data.options, data.criteria, data.cells);
  const cellByKey = new Map(
    data.cells.map((cell) => [`${cell.optionId}\u0000${cell.criterionId}`, cell])
  );
  const winner = ranked[0]?.score !== null ? ranked[0] : undefined;

  return {
    type: "comparison_table",
    title: data.title?.trim() || "Compare options",
    columns: data.criteria.map((criterion) => ({
      key: criterion.id,
      header: criterion.name,
    })),
    rows: ranked.map((option) => ({
      criterion: option.name,
      ...Object.fromEntries(
        data.criteria.map((criterion) => [
          criterion.id,
          cellByKey.get(`${option.id}\u0000${criterion.id}`)?.value ??
            option.values[criterion.id] ??
            "",
        ])
      ),
    })),
    criteria: data.criteria.map((criterion) => ({ ...criterion })),
    cells: data.cells.map((cell) => ({
      ...cell,
      ...(cell.evidenceIds ? { evidenceIds: [...cell.evidenceIds] } : {}),
    })),
    evidence: data.evidence.map((item) => ({ ...item })),
    ...(winner
      ? {
          recommendation: {
            optionId: winner.name,
            rationale:
              data.recommendation?.rationale ??
              `Top weighted score (${winner.score?.toFixed(1)}/10).`,
          },
        }
      : data.recommendation
        ? { recommendation: { ...data.recommendation } }
        : {}),
  };
}

export function workspaceToMarkdownSummary(data: ComparisonWorkspaceData): string {
  const ranked = rankComparisonOptions(data.options, data.criteria, data.cells);
  const cellByKey = new Map(
    data.cells.map((cell) => [`${cell.optionId}\u0000${cell.criterionId}`, cell])
  );
  const title = data.title?.trim() || "Compare options";
  const winner = ranked[0]?.score !== null ? ranked[0] : undefined;
  const headers = [
    "Option",
    ...data.criteria.map((c) => (c.unit ? `${c.name} (${c.unit})` : c.name)),
    "Weighted score",
  ];
  const lines: string[] = [`# ${title}`];
  if (winner && winner.score !== null) {
    lines.push("", `Best match: **${winner.name}** (${winner.score.toFixed(1)}/10)`);
  }
  lines.push(
    "",
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...ranked.map((option) => {
      const cells = data.criteria.map((criterion) => {
        const cell = cellByKey.get(`${option.id}\u0000${criterion.id}`);
        const value = cell ? String(cell.value) : String(option.values[criterion.id] ?? "—");
        return cell?.score !== undefined ? `${value} (${cell.score}/10)` : value;
      });
      const scoreText = option.score === null ? "—" : option.score.toFixed(1);
      return `| ${[option.name, ...cells, scoreText].join(" | ")} |`;
    }),
    "",
    `Weights: ${data.criteria.map((c) => `${c.name} ${(c.weight ?? 1).toFixed(1)}/10`).join(", ")}`
  );
  return lines.join("\n");
}

const focusRingNeutral =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-700 focus-visible:ring-offset-2";

export interface ComparisonWorkspaceProps {
  onSaveSnapshot?: (snapshot: {
    title: string;
    payload: ComparisonTablePayload;
    markdown: string;
  }) => Promise<void> | void;
  onAskFollowUp?: (prompt: string) => void;
}

export const ComparisonWorkspace: React.FC<ComparisonWorkspaceProps> = ({
  onSaveSnapshot,
  onAskFollowUp,
} = {}) => {
  const { state, dispatch } = useComparisonWorkspace();
  const { data } = state;
  const headingId = useId();
  const addOptionPanelId = useId();
  const addCriterionPanelId = useId();
  const addOptionInputId = useId();
  const addCriterionInputId = useId();
  const tableScrollHintId = useId();
  const addCriterionUnitId = useId();
  const addOptionTriggerRef = useRef<HTMLButtonElement>(null);
  const addCriterionTriggerRef = useRef<HTMLButtonElement>(null);
  const addOptionInputRef = useRef<HTMLInputElement>(null);
  const addCriterionInputRef = useRef<HTMLInputElement>(null);

  const [view, setView] = useState<"table" | "chart">("table");
  const [statusMessage, setStatusMessage] = useState("");
  const [copyFeedback, setCopyFeedback] = useState<"idle" | "copied" | "failed">("idle");
  const [saveFeedback, setSaveFeedback] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [activeAddForm, setActiveAddForm] = useState<"option" | "criterion" | null>(null);
  const [newOptionName, setNewOptionName] = useState("");
  const [newCriterionName, setNewCriterionName] = useState("");
  const [newCriterionUnit, setNewCriterionUnit] = useState("");

  const rankedOptions = useMemo(
    () => rankComparisonOptions(data.options, data.criteria, data.cells),
    [data.options, data.criteria, data.cells]
  );
  const bestOptionId = rankedOptions[0]?.score === null ? undefined : rankedOptions[0]?.id;
  const visibleOptions = useMemo(() => {
    if (!state.sort) return rankedOptions;
    const { criterionId, direction } = state.sort;
    const cellByKey = new Map(
      data.cells.map((cell) => [`${cell.optionId}\u0000${cell.criterionId}`, cell])
    );
    return [...rankedOptions].sort((left, right) => {
      const leftCell = cellByKey.get(`${left.id}\u0000${criterionId}`);
      const rightCell = cellByKey.get(`${right.id}\u0000${criterionId}`);
      const leftValue = leftCell?.value ?? left.values[criterionId] ?? "";
      const rightValue = rightCell?.value ?? right.values[criterionId] ?? "";
      const comparison =
        typeof leftValue === "number" && typeof rightValue === "number"
          ? leftValue - rightValue
          : typeof leftCell?.score === "number" && typeof rightCell?.score === "number"
            ? leftCell.score - rightCell.score
            : String(leftValue).localeCompare(String(rightValue), undefined, {
                numeric: true,
                sensitivity: "base",
              });
      return direction === "asc" ? comparison : -comparison;
    });
  }, [rankedOptions, state.sort, data.cells]);
  const evidenceById = useMemo(
    () => new Map(data.evidence.map((item) => [item.id, item])),
    [data.evidence]
  );
  const recommendationEvidence = useMemo(() => getRecommendationEvidence(data), [data]);
  const cellByKey = useMemo(
    () => new Map(data.cells.map((cell) => [`${cell.optionId}\u0000${cell.criterionId}`, cell])),
    [data.cells]
  );
  const recommendationEvidenceGaps = useMemo(() => {
    const optionId = data.recommendation?.optionId;
    if (!optionId) return [];
    return data.criteria.flatMap((criterion) => {
      const cell = cellByKey.get(`${optionId}\u0000${criterion.id}`);
      return !cell || !cellHasSourcedEvidence(cell, data.evidence) ? [criterion.name] : [];
    });
  }, [data, cellByKey]);
  const chartPayload = useMemo(
    () => buildComparisonChartPayload(visibleOptions, data.criteria, data.cells),
    [visibleOptions, data.criteria, data.cells]
  );

  useEffect(() => {
    if (activeAddForm === "option") {
      addOptionInputRef.current?.focus();
    } else if (activeAddForm === "criterion") {
      addCriterionInputRef.current?.focus();
    }
  }, [activeAddForm]);

  if (data.criteria.length === 0 || data.options.length === 0) return null;

  const canRemoveCriterion = data.criteria.length > 1;
  const canRemoveOption = data.options.length > 1;

  const closeAddForm = (returnTo: "option" | "criterion" | null) => {
    setActiveAddForm(null);
    if (returnTo === "option") {
      addOptionTriggerRef.current?.focus();
    } else if (returnTo === "criterion") {
      addCriterionTriggerRef.current?.focus();
    }
  };

  const comparisonViewToggle = chartPayload ? (
    <div className="comparison-view-toggle" role="group" aria-label="Comparison view">
      {(["table", "chart"] as const).map((mode) => (
        <button
          key={mode}
          type="button"
          aria-pressed={view === mode}
          onClick={() => {
            setView(mode);
            setStatusMessage(`Showing ${mode} view.`);
          }}
        >
          {mode === "table" ? "Table" : "Chart"}
        </button>
      ))}
    </div>
  ) : null;

  const comparisonContent =
    view === "chart" && chartPayload ? (
      <section data-testid="comparison-score-chart" aria-label="Estimated comparison scores">
        <p className="mb-2 text-xs leading-5 text-neutral-500">
          Model-assigned estimates from 1 to 10. Criteria without a numeric score are omitted.
        </p>
        <ChartVisualRenderer data={chartPayload} compactLabels />
      </section>
    ) : (
      <>
        <div
          className={`comparison-workspace-table-frame ${focusRingNeutral}`}
          role="region"
          aria-label="Options by criteria"
          aria-describedby={tableScrollHintId}
          tabIndex={0}
        >
          <table className="comparison-workspace-table">
            <thead>
              <tr>
                <th scope="col">Option</th>
                {data.criteria.map((criterion) => (
                  <th scope="col" key={criterion.id}>
                    <span className="block">{criterion.name}</span>
                    {criterion.unit && <span className="ml-1 font-normal">({criterion.unit})</span>}
                    <span className="comparison-workspace-weight-label">
                      Weight {(criterion.weight ?? 1).toFixed(1)}/10
                    </span>
                  </th>
                ))}
                <th scope="col" className="text-right">
                  Weighted score
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleOptions.map((option) => (
                <tr
                  key={option.id}
                  data-best-match={option.id === bestOptionId ? "true" : undefined}
                >
                  <th scope="row">
                    <div className="comparison-workspace-option">
                      <div className="min-w-0">
                        <span className="block">{option.name}</span>
                        {option.id === bestOptionId && (
                          <span
                            className="comparison-workspace-best-match"
                            aria-label="Best match"
                            title="Best match"
                          >
                            <Trophy size={12} aria-hidden="true" />
                            Top pick
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${option.name} option`}
                        title={
                          canRemoveOption
                            ? `Remove ${option.name}`
                            : "At least one option is required"
                        }
                        disabled={!canRemoveOption}
                        onClick={() => {
                          dispatch({ type: "removeOption", optionId: option.id, source: "user" });
                          setStatusMessage(`Removed option ${option.name}.`);
                        }}
                        className={`comparison-workspace-remove ${focusRingNeutral}`}
                      >
                        <X size={14} strokeWidth={2} aria-hidden="true" />
                      </button>
                    </div>
                  </th>
                  {data.criteria.map((criterion) => {
                    const cell = cellByKey.get(`${option.id}\u0000${criterion.id}`);
                    const linkedEvidence = (cell?.evidenceIds ?? [])
                      .map((id) => evidenceById.get(id))
                      .filter((item): item is ComparisonWorkspaceEvidence => Boolean(item));
                    const needsUnsourcedBadge = cell
                      ? cellNeedsUnsourcedBadge(cell, data.evidence)
                      : false;
                    return (
                      <td key={criterion.id}>
                        <div className="comparison-workspace-cell-value">
                          {comparisonCellText(
                            String(cell ? cell.value : (option.values[criterion.id] ?? "—"))
                          )}
                        </div>
                        {cell?.score !== undefined && (
                          <CellScoreControl
                            optionId={option.id}
                            optionName={option.name}
                            criterionId={criterion.id}
                            criterionName={criterion.name}
                            cellValue={cell.value}
                            score={cell.score}
                            isUserEdited={
                              state.provenance[`cells.${option.id}.${criterion.id}.score`] ===
                              "user"
                            }
                            needsUnsourcedBadge={needsUnsourcedBadge}
                            dispatch={dispatch}
                            onAnnounce={setStatusMessage}
                            onAskFollowUp={onAskFollowUp}
                          />
                        )}
                        {linkedEvidence.length > 0 && (
                          <div
                            className="mt-2 flex flex-wrap gap-1.5"
                            role="list"
                            aria-label="Evidence sources"
                          >
                            {linkedEvidence.map((item) => (
                              <EvidenceChip key={item.id} evidence={item} />
                            ))}
                          </div>
                        )}
                      </td>
                    );
                  })}
                  <td className="comparison-workspace-score">
                    {option.score === null ? "—" : option.score.toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p id={tableScrollHintId} className="mt-1 text-[11px] leading-4 text-neutral-500 sm:hidden">
          Swipe sideways to see every criterion. Option names and weighted scores stay pinned.
        </p>
      </>
    );

  const handleAddOptionSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = newOptionName.trim();
    if (!trimmed) return;
    const id = createUniqueComparisonId(
      trimmed,
      data.options.map((option) => option.id)
    );
    dispatch({ type: "addOption", option: { id, name: trimmed }, source: "user" });
    setNewOptionName("");
    setStatusMessage(`Added option ${trimmed}.`);
    closeAddForm("option");
  };

  const handleAddCriterionSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = newCriterionName.trim();
    if (!trimmed) return;
    const unit = newCriterionUnit.trim();
    const id = createUniqueComparisonId(
      trimmed,
      data.criteria.map((criterion) => criterion.id)
    );
    dispatch({
      type: "addCriterion",
      criterion: { id, name: trimmed, weight: 1, ...(unit ? { unit } : {}) },
      source: "user",
    });
    setNewCriterionName("");
    setNewCriterionUnit("");
    setStatusMessage(`Added criterion ${trimmed}.`);
    closeAddForm("criterion");
  };

  return (
    <section
      data-testid="comparison-workspace"
      aria-labelledby={headingId}
      className="my-4 w-full space-y-5 p-4 text-[var(--text-strong,#161616)] sm:p-5"
    >
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {statusMessage}
      </div>

      <header className="space-y-1">
        <h3
          id={headingId}
          className="font-serif text-xl font-normal tracking-tight text-[var(--text-strong,#161616)]"
        >
          {data.title?.trim() || "Compare options"}
        </h3>
        <div
          data-testid="comparison-workspace-helper"
          className="text-sm leading-6 text-neutral-600"
        >
          Compare the options, then adjust priorities to change the ranking.
        </div>
      </header>

      <div className="comparison-workspace-toolbar">
        <div className="flex items-center gap-2 text-xs font-medium text-neutral-600">
          Sort
          <SortDropdown
            criteria={data.criteria}
            sort={state.sort}
            dispatch={dispatch}
            onAnnounce={setStatusMessage}
          />
        </div>
        {comparisonViewToggle}
      </div>

      {comparisonContent}

      {data.recommendation && (
        <RecommendationEvidencePanel
          optionName={
            data.options.find((option) => option.id === data.recommendation?.optionId)?.name ??
            "Recommended option"
          }
          rationale={data.recommendation.rationale}
          evidence={recommendationEvidence}
          gaps={recommendationEvidenceGaps}
        />
      )}

      <div
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        data-testid="comparison-weight-controls"
      >
        {data.criteria.map((criterion) => (
          <WeightControl
            key={criterion.id}
            criterion={criterion}
            canRemove={canRemoveCriterion}
            dispatch={dispatch}
            onAnnounce={setStatusMessage}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            ref={addOptionTriggerRef}
            type="button"
            aria-expanded={activeAddForm === "option"}
            aria-controls={addOptionPanelId}
            onClick={() => setActiveAddForm((current) => (current === "option" ? null : "option"))}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-100 ${focusRingNeutral}`}
          >
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            Add option
          </button>
          <button
            ref={addCriterionTriggerRef}
            type="button"
            aria-expanded={activeAddForm === "criterion"}
            aria-controls={addCriterionPanelId}
            onClick={() =>
              setActiveAddForm((current) => (current === "criterion" ? null : "criterion"))
            }
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-100 ${focusRingNeutral}`}
          >
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            Add criterion
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-100 ${focusRingNeutral}`}
            onClick={async () => {
              const markdown = workspaceToMarkdownSummary(data);
              try {
                if (!navigator?.clipboard?.writeText) throw new Error("Clipboard unavailable");
                await navigator.clipboard.writeText(markdown);
                setCopyFeedback("copied");
                setStatusMessage("Copied comparison summary.");
                window.setTimeout(() => setCopyFeedback("idle"), 2000);
              } catch {
                setCopyFeedback("failed");
                setStatusMessage("Couldn't copy comparison summary.");
              }
            }}
          >
            {copyFeedback === "copied" ? (
              <Check size={14} strokeWidth={2} aria-hidden="true" />
            ) : (
              <Copy size={14} strokeWidth={2} aria-hidden="true" />
            )}
            {copyFeedback === "copied" ? "Copied" : "Copy summary"}
          </button>
          {onSaveSnapshot ? (
            <button
              type="button"
              disabled={saveFeedback === "saving"}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:text-neutral-400 ${focusRingNeutral}`}
              onClick={async () => {
                setSaveFeedback("saving");
                try {
                  await onSaveSnapshot({
                    title: data.title?.trim() || "Compare options",
                    payload: workspaceToComparisonPayload(data),
                    markdown: workspaceToMarkdownSummary(data),
                  });
                  setSaveFeedback("saved");
                  setStatusMessage("Saved comparison snapshot.");
                } catch {
                  setSaveFeedback("failed");
                  setStatusMessage("Couldn't save comparison snapshot.");
                }
              }}
            >
              {saveFeedback === "saved" ? (
                <Check size={14} strokeWidth={2} aria-hidden="true" />
              ) : (
                <BookmarkPlus size={14} strokeWidth={2} aria-hidden="true" />
              )}
              {saveFeedback === "saved"
                ? "Saved"
                : saveFeedback === "saving"
                  ? "Saving…"
                  : "Save snapshot"}
            </button>
          ) : null}
          <button
            type="button"
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:text-neutral-400 disabled:hover:bg-transparent ${focusRingNeutral}`}
            disabled={state.past.length === 0}
            onClick={() => {
              dispatch({ type: "undo" });
              setStatusMessage("Undid last change.");
            }}
          >
            <Undo2 size={14} strokeWidth={2} aria-hidden="true" />
            Undo
          </button>
          <button
            type="button"
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:text-neutral-400 disabled:hover:bg-transparent ${focusRingNeutral}`}
            disabled={state.future.length === 0}
            onClick={() => {
              dispatch({ type: "redo" });
              setStatusMessage("Redid change.");
            }}
          >
            <Redo2 size={14} strokeWidth={2} aria-hidden="true" />
            Redo
          </button>
        </div>
      </div>

      {activeAddForm === "option" ? (
        <form
          id={addOptionPanelId}
          onSubmit={handleAddOptionSubmit}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              closeAddForm("option");
            }
          }}
          className="flex flex-col gap-3 rounded-xl bg-[var(--surface-inset,#f2f2f2)] p-4 sm:flex-row sm:items-end"
        >
          <div className="min-w-0 flex-1 space-y-1.5">
            <label
              htmlFor={addOptionInputId}
              className="block text-xs font-medium text-neutral-700"
            >
              Option name
            </label>
            <input
              ref={addOptionInputRef}
              id={addOptionInputId}
              type="text"
              required
              value={newOptionName}
              onChange={(event) => setNewOptionName(event.target.value)}
              placeholder="e.g. Option C"
              className={`min-h-9 w-full rounded-lg border border-[var(--border-weak,#e5e5e5)] bg-[var(--surface-base,#ffffff)] px-3 text-sm text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#808080)] ${focusRingNeutral}`}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={!newOptionName.trim()}
              className={`inline-flex min-h-9 items-center justify-center rounded-lg bg-neutral-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:bg-neutral-300 ${focusRingNeutral}`}
            >
              Save option
            </button>
            <button
              type="button"
              onClick={() => closeAddForm("option")}
              className={`inline-flex min-h-9 items-center justify-center rounded-lg px-3 py-2 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-200/70 ${focusRingNeutral}`}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : null}

      {activeAddForm === "criterion" ? (
        <form
          id={addCriterionPanelId}
          onSubmit={handleAddCriterionSubmit}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              closeAddForm("criterion");
            }
          }}
          className="flex flex-col gap-3 rounded-xl bg-[var(--surface-inset,#f2f2f2)] p-4 sm:flex-row sm:items-end"
        >
          <div className="min-w-0 flex-1 space-y-1.5">
            <label
              htmlFor={addCriterionInputId}
              className="block text-xs font-medium text-neutral-700"
            >
              Criterion name
            </label>
            <input
              ref={addCriterionInputRef}
              id={addCriterionInputId}
              type="text"
              required
              value={newCriterionName}
              onChange={(event) => setNewCriterionName(event.target.value)}
              placeholder="e.g. Support"
              className={`min-h-9 w-full rounded-lg border border-[var(--border-weak,#e5e5e5)] bg-[var(--surface-base,#ffffff)] px-3 text-sm text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#808080)] ${focusRingNeutral}`}
            />
          </div>
          <div className="w-full space-y-1.5 sm:w-32">
            <label
              htmlFor={addCriterionUnitId}
              className="block text-xs font-medium text-neutral-700"
            >
              Unit (optional)
            </label>
            <input
              id={addCriterionUnitId}
              type="text"
              value={newCriterionUnit}
              onChange={(event) => setNewCriterionUnit(event.target.value)}
              placeholder="e.g. hrs"
              className={`min-h-9 w-full rounded-lg border border-[var(--border-weak,#e5e5e5)] bg-[var(--surface-base,#ffffff)] px-3 text-sm text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#808080)] ${focusRingNeutral}`}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={!newCriterionName.trim()}
              className={`inline-flex min-h-9 items-center justify-center rounded-lg bg-neutral-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:bg-neutral-300 ${focusRingNeutral}`}
            >
              Save criterion
            </button>
            <button
              type="button"
              onClick={() => closeAddForm("criterion")}
              className={`inline-flex min-h-9 items-center justify-center rounded-lg px-3 py-2 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-200/70 ${focusRingNeutral}`}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
};

const CellScoreControl: React.FC<{
  optionId: string;
  optionName: string;
  criterionId: string;
  criterionName: string;
  cellValue: string | number | boolean;
  score: number;
  isUserEdited: boolean;
  needsUnsourcedBadge: boolean;
  dispatch: React.Dispatch<ComparisonWorkspaceAction>;
  onAnnounce: (message: string) => void;
  onAskFollowUp?: (prompt: string) => void;
}> = ({
  optionId,
  optionName,
  criterionId,
  criterionName,
  cellValue,
  score,
  isUserEdited,
  needsUnsourcedBadge,
  dispatch,
  onAnnounce,
  onAskFollowUp,
}) => {
  const inputId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(score));

  useEffect(() => {
    setDraft(String(score));
  }, [score]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const parsedDraft = parseValidCellScore(draft);

  const closeEditor = () => {
    setEditing(false);
    setDraft(String(score));
    triggerRef.current?.focus();
  };

  if (editing) {
    return (
      <form
        className="mt-1 flex flex-wrap items-center gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (parsedDraft === null) return;
          dispatch({
            type: "setScore",
            optionId,
            criterionId,
            score: parsedDraft,
            source: "user",
          });
          onAnnounce(`${optionName} ${criterionName} score set to ${parsedDraft} out of 10.`);
          setEditing(false);
          triggerRef.current?.focus();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            closeEditor();
          }
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          {optionName} {criterionName} score (0 to 10)
        </label>
        <input
          ref={inputRef}
          id={inputId}
          type="number"
          min={0}
          max={10}
          step={0.5}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className={`h-7 w-16 rounded-md border border-neutral-200 bg-white px-2 tabular-nums text-xs font-semibold text-neutral-900 ${focusRingNeutral}`}
        />
        <button
          type="submit"
          disabled={parsedDraft === null}
          className={`inline-flex h-7 items-center rounded-md bg-neutral-900 px-2 text-[11px] font-medium text-white hover:bg-neutral-800 disabled:cursor-not-allowed disabled:bg-neutral-300 ${focusRingNeutral}`}
        >
          Save
        </button>
        <button
          type="button"
          onClick={closeEditor}
          className={`inline-flex h-7 items-center rounded-md px-2 text-[11px] font-medium text-neutral-600 hover:bg-neutral-100 ${focusRingNeutral}`}
        >
          Cancel
        </button>
      </form>
    );
  }

  return (
    <div className="mt-1 flex min-w-0 flex-col items-start gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-1.5">
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Edit ${optionName} ${criterionName} score, currently ${score} out of 10`}
        onClick={() => setEditing(true)}
        className={`-ml-1.5 inline-flex items-center rounded-md px-1.5 py-0.5 tabular-nums text-xs font-semibold text-neutral-900 transition-colors hover:bg-neutral-100 ${focusRingNeutral}`}
      >
        Score {score}/10
      </button>
      {isUserEdited ? (
        <span className="text-[11px] font-medium text-neutral-700">Edited by you</span>
      ) : (
        needsUnsourcedBadge &&
        (onAskFollowUp ? (
          <button
            type="button"
            onClick={() =>
              onAskFollowUp(
                `Please verify or explain the estimate for ${optionName} on ${criterionName} (${String(cellValue)}).`
              )
            }
            aria-label={`Ask Sara to verify ${optionName} ${criterionName} estimate`}
            className={`min-w-0 w-full max-w-full whitespace-normal break-words text-left text-[11px] font-medium text-neutral-800 underline-offset-2 hover:underline sm:w-auto ${focusRingNeutral}`}
          >
            Unsourced, estimate
          </button>
        ) : (
          <span className="min-w-0 w-full max-w-full break-words text-[11px] font-medium text-neutral-800 sm:w-auto">
            Unsourced, estimate
          </span>
        ))
      )}
    </div>
  );
};

const WeightControl: React.FC<{
  criterion: ComparisonWorkspaceCriterion;
  canRemove: boolean;
  dispatch: React.Dispatch<ComparisonWorkspaceAction>;
  onAnnounce: (message: string) => void;
}> = ({ criterion, canRemove, dispatch, onAnnounce }) => {
  const uid = useId();
  const id = `${uid}-weight-${criterion.id}`;
  const [weight, setWeight] = useState(criterion.weight ?? 1);
  const pointerActive = useRef(false);
  const pendingWeight = useRef(weight);

  useEffect(() => {
    const next = criterion.weight ?? 1;
    setWeight(next);
    pendingWeight.current = next;
  }, [criterion.weight]);

  const commitWeight = (nextWeight: number) => {
    dispatch({
      type: "setWeight",
      criterionId: criterion.id,
      weight: nextWeight,
      source: "user",
    });
    onAnnounce(`${criterion.name} weight set to ${nextWeight.toFixed(1)} out of 10.`);
  };

  return (
    <div className="rounded-xl bg-neutral-100 px-4 py-4">
      <div className="mb-2 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2">
        <label htmlFor={id} className="min-w-0 text-sm font-medium leading-5 text-neutral-800">
          {criterion.name} weight
        </label>
        <output
          htmlFor={id}
          className="whitespace-nowrap tabular-nums text-xs font-semibold text-neutral-700"
        >
          {weight.toFixed(1)} / 10
        </output>
        <button
          type="button"
          aria-label={`Remove ${criterion.name} criterion`}
          title={canRemove ? `Remove ${criterion.name}` : "At least one criterion is required"}
          disabled={!canRemove}
          onClick={() => {
            dispatch({ type: "removeCriterion", criterionId: criterion.id, source: "user" });
            onAnnounce(`Removed criterion ${criterion.name}.`);
          }}
          className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-200/70 hover:text-neutral-800 disabled:cursor-not-allowed disabled:text-neutral-300 disabled:hover:bg-transparent ${focusRingNeutral}`}
        >
          <X size={14} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={10}
        step={0.5}
        value={weight}
        aria-label={`${criterion.name} weight`}
        aria-valuetext={`${weight.toFixed(1)} out of 10`}
        className="h-8 w-full cursor-pointer rounded accent-[var(--accent-brand,#2966ff)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#2966ff)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface-base,#ffffff)]"
        onPointerDown={() => {
          pointerActive.current = true;
          pendingWeight.current = weight;
        }}
        onPointerUp={() => {
          if (!pointerActive.current) return;
          pointerActive.current = false;
          commitWeight(pendingWeight.current);
        }}
        onPointerCancel={() => {
          if (!pointerActive.current) return;
          pointerActive.current = false;
          commitWeight(pendingWeight.current);
        }}
        onChange={(event) => {
          const nextWeight = Number(event.target.value);
          setWeight(nextWeight);
          pendingWeight.current = nextWeight;
          if (!pointerActive.current) commitWeight(nextWeight);
        }}
      />
    </div>
  );
};

const EVIDENCE_CONFIDENCE_LABELS: Record<ComparisonWorkspaceEvidence["confidence"], string> = {
  high: "High confidence",
  medium: "Medium confidence",
  low: "Low confidence",
  unsourced: "Unsourced",
};

export function summarizeRecommendationEvidence(
  evidence: ComparisonWorkspaceEvidence[],
  gaps: string[]
): { supported: number; uncertain: number; missing: number } {
  return {
    supported: evidence.filter((item) => item.confidence === "high").length,
    uncertain: evidence.filter((item) => item.confidence === "medium" || item.confidence === "low")
      .length,
    missing: evidence.filter((item) => item.confidence === "unsourced").length + gaps.length,
  };
}

const RecommendationEvidencePanel: React.FC<{
  optionName: string;
  rationale: string;
  evidence: ComparisonWorkspaceEvidence[];
  gaps: string[];
}> = ({ optionName, rationale, evidence, gaps }) => {
  const summary = summarizeRecommendationEvidence(evidence, gaps);
  return (
    <section
      aria-label="Recommendation evidence and confidence"
      data-testid="recommendation-evidence-panel"
      className="space-y-3 p-4"
    >
      <header>
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-500">
          Recommendation
        </p>
        <h4 className="mt-1 font-serif text-[17px] leading-5 text-neutral-950">{optionName}</h4>
        <p className="mt-1 break-words text-[13px] leading-5 text-neutral-700">{rationale}</p>
      </header>
      <div className="border-t border-neutral-200 pt-3">
        <h5 className="text-[12px] font-semibold uppercase tracking-[0.1em] text-neutral-600">
          Evidence and confidence
        </h5>
        <p id="evidence-confidence-map-help" className="sr-only">
          High confidence sources are well-supported. Medium and low confidence sources are
          uncertain. Unsourced items and criteria without sourced support are missing evidence.
        </p>
        <dl
          aria-describedby="evidence-confidence-map-help"
          aria-label="Evidence confidence map"
          className="mt-2 grid grid-cols-1 divide-y divide-neutral-200 text-[12px] sm:grid-cols-3 sm:divide-x sm:divide-y-0"
        >
          <div className="flex items-baseline justify-between gap-2 py-2 sm:flex-col sm:items-start sm:px-3 sm:first:pl-0 sm:first:pt-0">
            <dt className="font-medium text-neutral-800">Well-supported</dt>
            <dd className="tabular-nums text-neutral-700">
              {summary.supported} {summary.supported === 1 ? "source" : "sources"}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-2 py-2 sm:flex-col sm:items-start sm:px-3 sm:pt-0">
            <dt className="font-medium text-neutral-800">Uncertain</dt>
            <dd className="tabular-nums text-neutral-700">
              {summary.uncertain} {summary.uncertain === 1 ? "source" : "sources"}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-2 py-2 sm:flex-col sm:items-start sm:px-3 sm:pt-0">
            <dt className="font-medium text-neutral-800">Missing evidence</dt>
            <dd className="tabular-nums text-neutral-600">
              {summary.missing} {summary.missing === 1 ? "evidence gap" : "evidence gaps"}
            </dd>
          </div>
        </dl>
        {evidence.length === 0 ? (
          <p className="mt-1 text-[13px] leading-5 text-neutral-600">
            No evidence is linked to this recommendation yet. Confidence is not established.
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {evidence.map((item) => (
              <li
                key={item.id}
                className="min-w-0 border-b border-neutral-200 py-3 last:border-b-0"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="min-w-0 flex-1 break-words text-[13px] leading-5 text-neutral-800">
                    {item.claim}
                  </p>
                  <span className="shrink-0 text-[12px] font-medium text-neutral-700">
                    {EVIDENCE_CONFIDENCE_LABELS[item.confidence]}
                  </span>
                </div>
                <div className="mt-1 text-[13px] text-neutral-700">
                  Source:{" "}
                  {safeExternalUrl(item.url) ? (
                    <a
                      href={safeExternalUrl(item.url)!}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-700"
                    >
                      {item.source}
                    </a>
                  ) : (
                    item.source
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {gaps.length > 0 && (
          <div className="mt-3 border-t border-neutral-200 pt-3">
            <h6 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-600">
              Information gaps
            </h6>
            <p className="mt-1 text-[12px] leading-5 text-neutral-600">
              No sourced evidence is linked for:
            </p>
            <ul className="mt-1 list-disc pl-4 text-[12px] leading-5 text-neutral-600">
              {gaps.map((gap) => (
                <li key={gap}>{gap}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
};

function safeExternalUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" ||
      parsed.protocol === "https:" ||
      parsed.protocol === "mailto:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

const EvidenceChip: React.FC<{ evidence: ComparisonWorkspaceEvidence }> = ({ evidence }) => {
  const label = evidence.source || evidence.claim;
  const safeUrl = safeExternalUrl(evidence.url);
  return safeUrl ? (
    <span role="listitem" className="inline-flex max-w-full">
      <a
        className="inline-flex max-w-full items-center gap-1 text-[10px] text-neutral-800 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-700 focus-visible:ring-offset-1"
        href={safeUrl}
        target="_blank"
        rel="noreferrer"
        title={evidence.claim}
      >
        <span className="truncate">{label}</span>
        <ExternalLink size={10} aria-hidden="true" />
      </a>
    </span>
  ) : (
    <span
      role="listitem"
      className="inline-flex max-w-full text-[10px] text-neutral-800"
      title={evidence.claim}
    >
      <span className="truncate">{label}</span>
    </span>
  );
};

interface SortOptionItem {
  value: string;
  label: string;
}

const SortDropdown: React.FC<{
  criteria: ComparisonWorkspaceCriterion[];
  sort: { criterionId: string; direction: "asc" | "desc" } | null | undefined;
  dispatch: React.Dispatch<ComparisonWorkspaceAction>;
  onAnnounce: (message: string) => void;
}> = ({ criteria, sort, dispatch, onAnnounce }) => {
  const sortTriggerId = useId();
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingFocusIndex = useRef<number | null>(null);

  const options = useMemo<SortOptionItem[]>(() => {
    const items: SortOptionItem[] = [{ value: "best", label: "Best match" }];
    for (const criterion of criteria) {
      items.push({ value: `${criterion.id}:desc`, label: `${criterion.name}: highest first` });
      items.push({ value: `${criterion.id}:asc`, label: `${criterion.name}: lowest first` });
    }
    return items;
  }, [criteria]);

  const currentValue = sort ? `${sort.criterionId}:${sort.direction}` : "best";
  const selectedIndex = Math.max(
    0,
    options.findIndex((item) => item.value === currentValue)
  );
  const currentLabel = options[selectedIndex]?.label ?? "Best match";

  useEffect(() => {
    if (!open) return;
    if (pendingFocusIndex.current !== null) {
      optionRefs.current[pendingFocusIndex.current]?.focus();
      pendingFocusIndex.current = null;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const selectOption = (value: string, label: string) => {
    const [criterionId, direction] = value.split(":");
    if (criterionId === "best") {
      dispatch({ type: "clearSort", source: "user" });
    } else {
      dispatch({
        type: "sort",
        criterionId,
        direction: direction as "asc" | "desc",
        source: "user",
      });
    }
    onAnnounce(`Sorted by ${label}.`);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const openWithFocus = (index: number) => {
    pendingFocusIndex.current = index;
    setOpen(true);
  };

  return (
    <div ref={containerRef} className="relative w-full sm:max-w-72">
      <button
        ref={triggerRef}
        id={sortTriggerId}
        type="button"
        aria-label="Sort options"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => {
          if (open) {
            setOpen(false);
          } else {
            openWithFocus(selectedIndex);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            openWithFocus(selectedIndex);
          } else if (event.key === "Home" && open) {
            event.preventDefault();
            optionRefs.current[0]?.focus();
          } else if (event.key === "End" && open) {
            event.preventDefault();
            optionRefs.current[options.length - 1]?.focus();
          }
        }}
        className={`flex min-h-9 w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-weak,#e5e5e5)] bg-[var(--surface-base,#ffffff)] px-3 text-left text-sm font-medium text-[var(--text-strong,#161616)] shadow-xs transition-colors hover:bg-[var(--surface-raised,#fafafa)] ${focusRingNeutral}`}
      >
        <span className="truncate">{currentLabel}</span>
        <ChevronDown
          aria-hidden="true"
          size={15}
          className={`shrink-0 text-neutral-500 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Sort options"
          className="absolute left-0 top-full z-30 mt-1.5 max-h-64 w-full min-w-[16rem] max-w-full overflow-y-auto rounded-xl border border-[var(--border-weak,#e5e5e5)] bg-[var(--surface-base,#ffffff)] p-1 shadow-lg shadow-neutral-900/10"
        >
          {options.map((option, index) => {
            const isSelected = option.value === currentValue;
            return (
              <React.Fragment key={option.value}>
                {index === 1 ? <div className="my-1 border-t border-neutral-100" /> : null}
                <button
                  ref={(element) => {
                    optionRefs.current[index] = element;
                  }}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={isSelected}
                  onClick={() => selectOption(option.value, option.label)}
                  onKeyDown={(event) => {
                    const nextIndex = nextSortOptionIndex(index, event.key, options.length);
                    if (nextIndex !== null) {
                      event.preventDefault();
                      optionRefs.current[nextIndex]?.focus();
                    } else if (event.key === "Tab") {
                      setOpen(false);
                    }
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-neutral-700 ${
                    isSelected
                      ? "bg-[var(--surface-inset,#f2f2f2)] font-medium text-[var(--text-strong,#161616)]"
                      : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                  }`}
                >
                  <span className="truncate">{option.label}</span>
                  {isSelected ? (
                    <Check
                      size={14}
                      strokeWidth={2.2}
                      className="shrink-0 text-neutral-900"
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      ) : null}
    </div>
  );
};
