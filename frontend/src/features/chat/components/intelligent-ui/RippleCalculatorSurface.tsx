import React from "react";
import { Check, Copy, RotateCcw } from "lucide-react";
import type { RippleCalculatorPayload } from "@charan-interiors/contracts";
import { evaluateRippleCalculatorExpression } from "@charan-interiors/contracts";
import { readInteractiveUiState, writeInteractiveUiState } from "./interactiveUiState";

export const RippleCalculatorSurface: React.FC<{
  data: RippleCalculatorPayload;
  stateKey?: string;
  onDiscussScenario?: (prompt: string) => void;
}> = ({ data, stateKey, onDiscussScenario }) => {
  const [values, setValues] = React.useState<Record<string, string>>(() =>
    readCalculatorValues(data, stateKey)
  );
  const [savedScenarios, setSavedScenarios] = React.useState<SavedCalculatorScenario[]>(() =>
    readSavedCalculatorScenarios(data, stateKey)
  );
  const [scenarioEditor, setScenarioEditor] = React.useState<ScenarioEditor | null>(null);
  const [scenarioName, setScenarioName] = React.useState("");
  const [statusMessage, setStatusMessage] = React.useState("");
  const [copied, setCopied] = React.useState(false);
  const inputIdPrefix = React.useId();
  const scenarioNameHintId = `${inputIdPrefix}-scenario-name-hint`;
  const defaults = React.useMemo(() => initialCalculatorDefaults(data), [data]);
  const isAtDefaults = data.inputs.every((input) => values[input.id] === defaults[input.id]);
  React.useEffect(() => {
    writeInteractiveUiState(stateKey, { values, savedScenarios });
  }, [stateKey, values, savedScenarios]);
  const result = calculateCalculatorResult(data, values);

  const scenarioCapacityReached = savedScenarios.length >= MAX_SAVED_CALCULATOR_SCENARIOS;
  const normalizedScenarioName = normalizeScenarioName(scenarioName);
  const scenarioNameTaken =
    normalizedScenarioName !== null &&
    savedScenarios.some(
      (scenario) =>
        scenario.name.toLowerCase() === normalizedScenarioName.toLowerCase() &&
        !(scenarioEditor?.kind === "rename" && scenario.name === scenarioEditor.sourceName)
    );
  const scenarioNameIsBlank = scenarioName.trim().length === 0;
  const scenarioNameIsInvalid =
    scenarioNameIsBlank || scenarioNameTaken || normalizedScenarioName === null;
  const canSubmitScenario = Boolean(
    scenarioEditor &&
    !scenarioNameIsInvalid &&
    (scenarioEditor.kind !== "save" || result !== null) &&
    (scenarioEditor.kind === "rename" || !scenarioCapacityReached)
  );

  const submitScenarioEditor = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!scenarioEditor || !canSubmitScenario) return;
    const name = normalizedScenarioName;
    if (!name) return;

    if (scenarioEditor.kind === "save") {
      const snapshot = snapshotCalculatorValues(data, values);
      if (!snapshot) return;
      setSavedScenarios((current) => {
        if (
          current.length >= MAX_SAVED_CALCULATOR_SCENARIOS ||
          current.some((scenario) => scenario.name.toLowerCase() === name.toLowerCase())
        )
          return current;
        return [...current, { name, values: snapshot }];
      });
      setStatusMessage(`Saved scenario ${name}.`);
    } else if (scenarioEditor.kind === "rename") {
      setSavedScenarios(
        (current) =>
          renameSavedCalculatorScenario(current, scenarioEditor.sourceName, name) ?? current
      );
      setStatusMessage(`Renamed scenario to ${name}.`);
    } else {
      setSavedScenarios(
        (current) =>
          duplicateSavedCalculatorScenario(current, scenarioEditor.sourceName, name) ?? current
      );
      setStatusMessage(`Duplicated scenario as ${name}.`);
    }
    setScenarioName("");
    setScenarioEditor(null);
  };

  const openScenarioEditor = (editor: ScenarioEditor, initialName: string) => {
    setScenarioEditor(editor);
    setScenarioName(initialName);
  };

  const editorTitle =
    scenarioEditor?.kind === "rename"
      ? "Rename scenario"
      : scenarioEditor?.kind === "duplicate"
        ? "Duplicate scenario"
        : "Scenario name";
  const editorSubmitLabel =
    scenarioEditor?.kind === "rename"
      ? "Rename"
      : scenarioEditor?.kind === "duplicate"
        ? "Duplicate"
        : "Save";

  return (
    <section className="my-5 space-y-4 py-4" aria-label={data.title} data-ripple-calculator>
      <header className="space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-weak,#5c5c5c)]">
          Interactive tool
        </p>
        <h2 className="font-serif text-[22px] leading-tight tracking-[-0.02em] text-neutral-950 sm:text-[26px]">
          {data.title}
        </h2>
        {data.summary && (
          <p className="max-w-2xl text-[14px] leading-6 text-neutral-600">{data.summary}</p>
        )}
      </header>
      {data.assumptions && data.assumptions.length > 0 && (
        <section
          aria-label="Planning assumptions"
          className="space-y-1 border-l-2 border-[#3b5cf6] pl-3"
        >
          <h3 className="text-[13px] font-medium text-neutral-800">Assumptions</h3>
          <ul className="list-disc space-y-1 pl-4 text-[13px] leading-5 text-neutral-600">
            {data.assumptions.map((assumption, index) => (
              <li key={`${index}-${assumption}`}>{assumption}</li>
            ))}
          </ul>
        </section>
      )}
      <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
        {data.inputs.map((input) => {
          const value = values[input.id] ?? "";
          const inputId = `${inputIdPrefix}-${input.id}`;
          const updateValue = (nextValue: string) =>
            setValues((current) => ({ ...current, [input.id]: nextValue }));
          return (
            <div key={input.id} className="block min-w-0 space-y-1.5">
              {input.control === "slider" ? (
                <>
                  <label
                    htmlFor={`${inputId}-slider`}
                    className="block text-[13px] font-medium text-neutral-700"
                  >
                    {input.label}
                  </label>
                  <input
                    id={`${inputId}-slider`}
                    type="range"
                    aria-label={`${input.label} slider`}
                    value={value}
                    min={input.min}
                    max={input.max}
                    step={input.step ?? "any"}
                    onChange={(event) => updateValue(event.target.value)}
                    className="w-full accent-[#3b5cf6]"
                  />
                  <label htmlFor={`${inputId}-number`} className="sr-only">
                    {input.label} value
                  </label>
                  <input
                    id={`${inputId}-number`}
                    type="number"
                    inputMode="decimal"
                    value={value}
                    min={input.min}
                    max={input.max}
                    step={input.step ?? "any"}
                    onChange={(event) => updateValue(event.target.value)}
                    className="ripple-calculator-input w-full border-0 border-b border-neutral-300 bg-transparent px-0 py-2 text-[16px] tabular-nums text-neutral-900 outline-none transition-colors focus:border-[#3b5cf6] focus:ring-0"
                  />
                </>
              ) : (
                <label className="block space-y-1.5">
                  <span className="block text-[13px] font-medium text-neutral-700">
                    {input.label}
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={value}
                    min={input.min}
                    max={input.max}
                    step={input.step ?? "any"}
                    onChange={(event) => updateValue(event.target.value)}
                    className="ripple-calculator-input w-full border-0 border-b border-neutral-300 bg-transparent px-0 py-2 text-[16px] tabular-nums text-neutral-900 outline-none transition-colors focus:border-[#3b5cf6] focus:ring-0"
                  />
                  <span className="sr-only">
                    Range {input.min} to {input.max}
                  </span>
                </label>
              )}
            </div>
          );
        })}
      </div>
      <div
        className="flex flex-wrap items-baseline justify-between gap-2 border-t border-neutral-200 pt-3"
        aria-live="polite"
      >
        <span className="text-[13px] font-medium text-neutral-600">
          {data.scenarioComparison === "budget" ? "Current option · " : ""}
          {data.resultLabel}
        </span>
        {result === null ? (
          <span className="text-[13px] text-rose-700" role="status">
            Enter values within the shown ranges.
          </span>
        ) : (
          <output className="font-serif text-[26px] tabular-nums tracking-tight text-[var(--text-strong,#161616)]">
            {formatCalculatorResult(result)}
          </output>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          disabled={isAtDefaults}
          onClick={() => {
            setValues(defaults);
            setStatusMessage("Calculator reset to defaults.");
          }}
          aria-label="Reset calculator inputs"
          className="inline-flex min-h-8 items-center gap-1 rounded-full bg-transparent px-3 py-1 text-[12px] font-medium text-neutral-700 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:text-neutral-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7698fd]"
        >
          <RotateCcw size={12} strokeWidth={2} aria-hidden="true" />
          <span>Reset</span>
        </button>
        {result !== null ? (
          <button
            type="button"
            aria-label="Copy calculation result"
            onClick={async () => {
              const formatted = new Intl.NumberFormat(undefined, {
                maximumFractionDigits: 2,
              }).format(result);
              const inputsSummary = data.inputs
                .map((input) => `${input.label}: ${values[input.id] ?? ""}`)
                .join(", ");
              const text = `${data.title}: ${data.resultLabel} = ${formatted} (${inputsSummary})`;
              try {
                if (!navigator?.clipboard?.writeText) throw new Error("Clipboard unavailable");
                await navigator.clipboard.writeText(text);
                setCopied(true);
                setStatusMessage("Copied calculation result.");
                window.setTimeout(() => setCopied(false), 2000);
              } catch {
                setStatusMessage("Couldn't copy calculation result.");
              }
            }}
            className="inline-flex min-h-8 items-center gap-1 rounded-full bg-transparent px-3 py-1 text-[12px] font-medium text-neutral-700 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7698fd]"
          >
            {copied ? (
              <Check size={12} strokeWidth={2} aria-hidden="true" />
            ) : (
              <Copy size={12} strokeWidth={2} aria-hidden="true" />
            )}
            <span>{copied ? "Copied" : "Copy result"}</span>
          </button>
        ) : null}
        <button
          type="button"
          disabled={scenarioCapacityReached || result === null}
          onClick={() => {
            openScenarioEditor({ kind: "save" }, nextScenarioName(savedScenarios));
          }}
          className="inline-flex min-h-8 items-center rounded-full bg-[var(--surface-inset,#f2f2f2)] px-3 py-1 text-[12px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--text-strong,#242424)] hover:text-[var(--surface-base,#ffffff)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)]"
        >
          Save scenario
        </button>
        {onDiscussScenario && result !== null && (
          <button
            type="button"
            onClick={() => {
              const formatted = formatCalculatorResult(result);
              const inputsSummary = data.inputs
                .map((input) => `${input.label}: ${values[input.id] ?? ""}`)
                .join(", ");
              onDiscussScenario(
                `Using "${data.title}" (${inputsSummary} → ${data.resultLabel}: ${formatted}), what trade-offs or next steps should I consider?`
              );
            }}
            className="inline-flex min-h-8 items-center rounded-full bg-neutral-900 px-3 py-1 text-[12px] font-medium text-white transition-colors hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 border-0"
          >
            Ask Sara about this
          </button>
        )}
        <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {statusMessage}
        </span>
      </div>
      {scenarioEditor && (
        <form
          onSubmit={submitScenarioEditor}
          className="flex flex-wrap items-end gap-2 border-t border-neutral-200 pt-3"
        >
          <label className="min-w-0 flex-1 space-y-1">
            <span className="block text-[13px] font-medium text-neutral-700">{editorTitle}</span>
            <input
              autoFocus
              value={scenarioName}
              maxLength={MAX_SCENARIO_NAME_LENGTH}
              onChange={(event) => setScenarioName(event.target.value)}
              aria-invalid={scenarioNameIsInvalid}
              aria-describedby={scenarioNameHintId}
              className="w-full border-0 border-b border-neutral-300 bg-transparent px-0 py-2 text-[15px] text-neutral-900 outline-none transition-colors focus:border-[#3b5cf6] focus:ring-0"
            />
            <span id={scenarioNameHintId} className="block text-xs text-neutral-500">
              {scenarioNameIsBlank
                ? "A scenario name is required. "
                : scenarioNameTaken
                  ? "This name is already used. "
                  : ""}
              Use a unique name up to {MAX_SCENARIO_NAME_LENGTH} characters.
            </span>
          </label>
          <button
            type="submit"
            disabled={!canSubmitScenario}
            className="min-h-8 rounded-full bg-[var(--text-strong,#242424)] px-3.5 py-1 text-[12px] font-medium text-[var(--surface-base,#ffffff)] transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)] focus-visible:ring-offset-2"
          >
            {editorSubmitLabel}
          </button>
          <button
            type="button"
            onClick={() => setScenarioEditor(null)}
            className="min-h-8 rounded-full px-3 py-1 text-[12px] font-medium text-neutral-700 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7698fd]"
          >
            Cancel
          </button>
        </form>
      )}
      {savedScenarios.length > 0 && (
        <section
          aria-label="Saved calculator scenarios"
          className="border-t border-neutral-200 pt-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-serif text-[18px] leading-tight text-neutral-950">
              Saved scenarios
            </h3>
            <span className="text-xs tabular-nums text-neutral-500">
              {savedScenarios.length} of {MAX_SAVED_CALCULATOR_SCENARIOS}
            </span>
          </div>
          <ul className="mt-2 divide-y divide-neutral-200/70">
            {savedScenarios.map((scenario) => {
              const scenarioResult = calculateCalculatorResult(data, scenario.values);
              const comparison = compareBudgetScenario(data, scenario.values, values);
              return (
                <li
                  key={scenario.name}
                  className="grid gap-2 py-3 first:pt-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
                >
                  <div className="min-w-0">
                    <div className="grid gap-y-1 sm:flex sm:flex-wrap sm:items-baseline sm:justify-between sm:gap-x-3">
                      <h4 className="break-words text-[14px] font-medium text-neutral-900">
                        {scenario.name}
                      </h4>
                      {scenarioResult === null ? (
                        <span className="text-[13px] text-rose-700" role="status">
                          Inputs are no longer valid.
                        </span>
                      ) : (
                        <div className="flex shrink-0 items-baseline gap-2 justify-self-end sm:justify-self-auto">
                          <span className="text-[13px] text-neutral-600">{data.resultLabel}</span>
                          <output
                            aria-label={`${data.resultLabel} for ${scenario.name}`}
                            className="font-serif text-[20px] tabular-nums text-[var(--text-strong,#161616)]"
                          >
                            {formatCalculatorResult(scenarioResult)}
                          </output>
                        </div>
                      )}
                    </div>
                    <div
                      role="list"
                      className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[13px] leading-relaxed text-neutral-600"
                    >
                      {data.inputs.map((input) => (
                        <div key={input.id} role="listitem" className="break-words">
                          <span className="font-medium text-neutral-700">{input.label}:</span>{" "}
                          <span className="tabular-nums">{scenario.values[input.id]}</span>
                        </div>
                      ))}
                    </div>
                    {comparison && (
                      <div className="mt-2 space-y-1.5 border-l-2 border-[#3b5cf6] pl-3 text-[12px] leading-5 text-neutral-600">
                        <p>
                          <span className="font-medium text-neutral-800">
                            Total change vs current option (+ means higher):
                          </span>{" "}
                          <span className="tabular-nums">
                            {comparison.totalDelta > 0 ? "+" : ""}
                            {formatCalculatorResult(comparison.totalDelta)}
                          </span>{" "}
                          <span>{data.resultLabel.toLowerCase()}</span>
                        </p>
                        <div>
                          <span className="font-medium text-neutral-800">Changed assumptions:</span>
                          {comparison.changedInputs.length === 0 ? (
                            <span> No input values changed.</span>
                          ) : (
                            <ul className="mt-0.5 list-disc pl-4">
                              {comparison.changedInputs.map((input) => (
                                <li key={input.id}>
                                  {input.label}:{" "}
                                  <span className="tabular-nums">{input.currentValue}</span>
                                  {" → "}
                                  <span className="tabular-nums">{input.scenarioValue}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1 sm:flex sm:flex-wrap sm:justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        openScenarioEditor(
                          { kind: "rename", sourceName: scenario.name },
                          scenario.name
                        )
                      }
                      aria-label={`Rename scenario ${scenario.name}`}
                      className="min-h-11 rounded-full bg-neutral-100 px-3 py-2 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7698fd] sm:min-h-8 sm:px-2.5 sm:py-1"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      disabled={scenarioCapacityReached}
                      onClick={() =>
                        openScenarioEditor(
                          { kind: "duplicate", sourceName: scenario.name },
                          nextDuplicateScenarioName(savedScenarios, scenario.name)
                        )
                      }
                      aria-label={`Duplicate scenario ${scenario.name}`}
                      className="min-h-11 rounded-full bg-neutral-100 px-3 py-2 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:text-neutral-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7698fd] sm:min-h-8 sm:px-2.5 sm:py-1"
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setValues({ ...scenario.values });
                        setStatusMessage(`Restored scenario ${scenario.name}.`);
                      }}
                      className="min-h-11 rounded-full bg-[var(--surface-inset,#f2f2f2)] px-3 py-2 text-xs font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[#242424] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7698fd] sm:min-h-8 sm:px-2.5 sm:py-1"
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSavedScenarios((current) =>
                          current.filter((item) => item.name !== scenario.name)
                        );
                        setStatusMessage(`Deleted scenario ${scenario.name}.`);
                      }}
                      aria-label={`Delete scenario ${scenario.name}`}
                      className="min-h-11 rounded-full bg-neutral-100 px-3 py-2 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50 hover:text-rose-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7698fd] sm:min-h-8 sm:px-2.5 sm:py-1"
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          {scenarioCapacityReached && (
            <p className="mt-1 text-xs text-neutral-500">
              Delete a saved scenario to make room for another.
            </p>
          )}
        </section>
      )}
    </section>
  );
};

export const MAX_SAVED_CALCULATOR_SCENARIOS = 5;
export const MAX_SCENARIO_NAME_LENGTH = 40;

export interface SavedCalculatorScenario {
  name: string;
  values: Record<string, string>;
}

type ScenarioEditor = { kind: "save" } | { kind: "rename" | "duplicate"; sourceName: string };

export function compareBudgetScenario(
  data: RippleCalculatorPayload,
  scenario: Record<string, string>,
  current: Record<string, string>
): {
  changedInputs: Array<{ id: string; label: string; currentValue: string; scenarioValue: string }>;
  totalDelta: number;
} | null {
  if (data.scenarioComparison !== "budget") return null;
  const scenarioTotal = calculateCalculatorResult(data, scenario);
  const currentTotal = calculateCalculatorResult(data, current);
  if (scenarioTotal === null || currentTotal === null) return null;
  const changedInputs = data.inputs.flatMap((input) => {
    const currentValue = current[input.id];
    const scenarioValue = scenario[input.id];
    return Number(currentValue) === Number(scenarioValue)
      ? []
      : [{ id: input.id, label: input.label, currentValue, scenarioValue }];
  });
  return { changedInputs, totalDelta: scenarioTotal - currentTotal };
}

export function normalizeScenarioName(value: string): string | null {
  const name = value.trim();
  return name.length > 0 && name.length <= MAX_SCENARIO_NAME_LENGTH ? name : null;
}

export function nextScenarioName(scenarios: SavedCalculatorScenario[]): string {
  let index = 1;
  const names = new Set(scenarios.map(({ name }) => name.toLowerCase()));
  while (names.has(`scenario ${index}`.toLowerCase())) index += 1;
  return `Scenario ${index}`;
}

export function nextDuplicateScenarioName(
  scenarios: SavedCalculatorScenario[],
  sourceName: string
): string {
  const names = new Set(scenarios.map(({ name }) => name.toLowerCase()));
  const base = `${sourceName.slice(0, MAX_SCENARIO_NAME_LENGTH - 5).trimEnd()} copy`;
  if (!names.has(base.toLowerCase())) return base;
  let index = 2;
  while (true) {
    const suffix = ` copy ${index}`;
    const name = `${sourceName.slice(0, MAX_SCENARIO_NAME_LENGTH - suffix.length).trimEnd()}${suffix}`;
    if (!names.has(name.toLowerCase())) return name;
    index += 1;
  }
}

export function renameSavedCalculatorScenario(
  scenarios: SavedCalculatorScenario[],
  sourceName: string,
  nextName: string
): SavedCalculatorScenario[] | null {
  const name = normalizeScenarioName(nextName);
  if (
    !name ||
    scenarios.some(
      (scenario) =>
        scenario.name.toLowerCase() === name.toLowerCase() && scenario.name !== sourceName
    )
  ) {
    return null;
  }
  let found = false;
  const renamed = scenarios.map((scenario) => {
    if (scenario.name !== sourceName) return scenario;
    found = true;
    return { ...scenario, name };
  });
  return found ? renamed : null;
}

export function duplicateSavedCalculatorScenario(
  scenarios: SavedCalculatorScenario[],
  sourceName: string,
  nextName: string
): SavedCalculatorScenario[] | null {
  const name = normalizeScenarioName(nextName);
  const source = scenarios.find((scenario) => scenario.name === sourceName);
  if (
    !name ||
    !source ||
    scenarios.length >= MAX_SAVED_CALCULATOR_SCENARIOS ||
    scenarios.some((scenario) => scenario.name.toLowerCase() === name.toLowerCase())
  ) {
    return null;
  }
  return [...scenarios, { name, values: { ...source.values } }];
}

export function snapshotCalculatorValues(
  data: RippleCalculatorPayload,
  values: Record<string, string>
): Record<string, string> | null {
  const snapshot: Record<string, string> = {};
  for (const input of data.inputs) {
    const value = values[input.id];
    if (typeof value !== "string" || value.trim() === "") return null;
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue) || numericValue < input.min || numericValue > input.max)
      return null;
    snapshot[input.id] = value;
  }
  return snapshot;
}

export function readSavedCalculatorScenarios(
  data: RippleCalculatorPayload,
  stateKey: string | undefined,
  storage?: Pick<Storage, "getItem" | "setItem">
): SavedCalculatorScenario[] {
  const stored = readInteractiveUiState(stateKey, storage);
  if (
    !stored ||
    typeof stored !== "object" ||
    !("savedScenarios" in stored) ||
    !Array.isArray(stored.savedScenarios)
  ) {
    return [];
  }
  const scenarios: SavedCalculatorScenario[] = [];
  const names = new Set<string>();
  for (const candidate of stored.savedScenarios) {
    if (
      !candidate ||
      typeof candidate !== "object" ||
      !("name" in candidate) ||
      !("values" in candidate)
    )
      continue;
    const name = typeof candidate.name === "string" ? normalizeScenarioName(candidate.name) : null;
    if (!name || names.has(name.toLowerCase())) continue;
    const values = candidate.values;
    if (!values || typeof values !== "object" || Array.isArray(values)) continue;
    const snapshot = snapshotCalculatorValues(data, values as Record<string, string>);
    if (!snapshot) continue;
    scenarios.push({ name, values: snapshot });
    names.add(name.toLowerCase());
    if (scenarios.length === MAX_SAVED_CALCULATOR_SCENARIOS) break;
  }
  return scenarios;
}

export function calculateCalculatorResult(
  data: RippleCalculatorPayload,
  values: Record<string, string>
): number | null {
  const snapshot = snapshotCalculatorValues(data, values);
  if (!snapshot) return null;
  const numericValues = Object.fromEntries(
    Object.entries(snapshot).map(([id, value]) => [id, Number(value)])
  );
  try {
    return evaluateRippleCalculatorExpression(data.expression, numericValues);
  } catch {
    return null;
  }
}

function formatCalculatorResult(value: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
}

function initialCalculatorDefaults(data: RippleCalculatorPayload): Record<string, string> {
  return Object.fromEntries(data.inputs.map((input) => [input.id, String(input.initialValue)]));
}

export function readCalculatorValues(
  data: RippleCalculatorPayload,
  stateKey: string | undefined,
  storage?: Pick<Storage, "getItem" | "setItem">
): Record<string, string> {
  const defaults = initialCalculatorDefaults(data);
  const saved = readInteractiveUiState(stateKey, storage);
  if (!saved || typeof saved !== "object" || !("values" in saved)) return defaults;
  const savedValues = saved.values;
  if (!savedValues || typeof savedValues !== "object") return defaults;
  for (const input of data.inputs) {
    const value = (savedValues as Record<string, unknown>)[input.id];
    if (typeof value !== "string" || value.trim() === "") continue;
    const numericValue = Number(value);
    if (Number.isFinite(numericValue) && numericValue >= input.min && numericValue <= input.max) {
      defaults[input.id] = value;
    }
  }
  return defaults;
}
