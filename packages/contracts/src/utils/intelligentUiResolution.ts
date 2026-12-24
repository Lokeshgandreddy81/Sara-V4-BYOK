import {
  ArrayVisualizerPayloadSchema,
  ChartVisualPayloadSchema,
  ComparisonTablePayloadSchema,
  CompositePresentationPayloadSchema,
  ExecutionPipelinePayloadSchema,
  GanttChartPayloadSchema,
  MermaidPayloadSchema,
  ProcessLifecyclePayloadSchema,
  RippleCalculatorPayloadSchema,
  WidgetSandboxPayloadSchema,
} from "../schemas/intelligentUi.js";
import type {
  ChartVisualPayload,
  CompositePresentationPayload,
  GanttChartPayload,
  IntelligentUiPayload,
  ProcessLifecyclePayload,
  RippleCalculatorPayload,
} from "../types/intelligentUi.js";
import { normalizeCompositePresentationInput } from "./compositePresentation.js";
import { deriveGanttSchedule, type GanttSchedule } from "./ganttSchedule.js";
import { adaptA2uiSaraSurface } from "./a2uiSaraSurface.js";
import { adaptOpenUiSaraSurface } from "./openUiSaraSurface.js";
import {
  adaptRippleSaraCalculator,
  evaluateRippleCalculatorExpression,
} from "./rippleSaraCalculator.js";

export type ResolvedVisualType =
  | "composite"
  | "mermaid"
  | "gantt"
  | "array_visualization"
  | "process_lifecycle"
  | "execution_pipeline"
  | "comparison_table"
  | "chart"
  | "ripple_calculator"
  | "widget";

export interface VisualIssue {
  path: string;
  message: string;
}

export type IntelligentUiResolution =
  | {
      status: "ready";
      type: ResolvedVisualType;
      payload: IntelligentUiPayload;
      warnings: VisualIssue[];
      schedule?: GanttSchedule;
    }
  | {
      status: "invalid";
      type?: ResolvedVisualType;
      issues: VisualIssue[];
    }
  | { status: "not-visual" };

type RecordValue = Record<string, unknown>;

function record(value: unknown): RecordValue | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined;
}

function list(value: unknown, maximum = 501): unknown[] {
  return Array.isArray(value) ? value.slice(0, maximum) : [];
}

function text(value: unknown, fallback = ""): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return fallback;
}

function optionalText(value: unknown): string | undefined {
  const result = text(value);
  return result || undefined;
}

function number(value: unknown): number | undefined {
  if (value === undefined || value === null || (typeof value === "string" && !value.trim())) {
    return undefined;
  }
  const result =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(result) ? result : Number.NaN;
}

function first(...values: unknown[]): unknown {
  return values.find((value) => value !== undefined && value !== null);
}

function normalizeTypeName(name: string): ResolvedVisualType | undefined {
  const normalized = name.toLowerCase().replace(/[-_ ]/g, "").trim();
  if (
    normalized === "widget" ||
    normalized === "widgetsandbox" ||
    normalized === "sandbox" ||
    normalized === "microapp" ||
    normalized === "interactivewidget"
  )
    return "widget";
  if (normalized === "ripple" || normalized === "ripplecalculator") return "ripple_calculator";
  if (normalizeCompositePresentationInput({ type: normalized })) return "composite";
  if (
    [
      "chart",
      "bar",
      "barchart",
      "line",
      "linechart",
      "area",
      "areachart",
      "pie",
      "piechart",
      "doughnut",
      "donut",
      "scatter",
      "scatterplot",
      "radar",
    ].includes(normalized)
  )
    return "chart";
  if (
    normalized.includes("array") ||
    normalized.includes("search") ||
    normalized.includes("stepper") ||
    normalized.includes("pointer") ||
    normalized.includes("sort")
  )
    return "array_visualization";
  if (
    normalized.includes("gantt") ||
    normalized.includes("schedul") ||
    normalized.includes("timeline") ||
    normalized.includes("fcfs") ||
    normalized.includes("sjf")
  )
    return "gantt";
  if (
    normalized.includes("lifecycle") ||
    normalized.includes("processstate") ||
    normalized.includes("statemachine") ||
    normalized.includes("osprocess")
  )
    return "process_lifecycle";
  if (
    normalized.includes("pipeline") ||
    normalized.includes("execution") ||
    normalized.includes("compiler") ||
    normalized.includes("cpython")
  )
    return "execution_pipeline";
  if (
    normalized.includes("table") ||
    normalized.includes("matrix") ||
    normalized.includes("comparison")
  )
    return "comparison_table";
  if (
    normalized.includes("mermaid") ||
    normalized.includes("diagram") ||
    normalized.includes("flowchart")
  )
    return "mermaid";
  return undefined;
}

function unwrap(value: unknown): RecordValue | undefined {
  let current = record(value);
  for (let depth = 0; current && depth < 3; depth += 1) {
    const nested = record(first(current.visualization, current.data));
    if (!nested || nested === current) break;
    current = { ...current, ...nested };
  }
  return current;
}

function inferType(
  value: unknown,
  raw: RecordValue | undefined,
  hint?: string
): ResolvedVisualType | undefined {
  const cleanHint = hint?.trim().split(/\s+/)[0] ?? "";
  if (/^(?:sara-ui:)?a2ui$/i.test(cleanHint)) return "composite";
  if (/^(?:sara-ui:)?openui$/i.test(cleanHint)) return "composite";
  if (/^ripple$/i.test(cleanHint)) return "ripple_calculator";
  if (raw?.ui && typeof raw.ui === "object" && (raw.ui as RecordValue).type === "SaraCalculator") {
    return "ripple_calculator";
  }
  if (normalizeCompositePresentationInput(raw, hint)) return "composite";
  const nested = record(record(value)?.visualization) ?? record(record(value)?.data);
  const declared = [
    raw?.type,
    raw?.chartType,
    raw?.chart_type,
    nested?.type,
    nested?.chartType,
    nested?.chart_type,
  ].find((candidate) => typeof candidate === "string");
  if (typeof declared === "string") {
    const type = normalizeTypeName(declared);
    if (type) return type;
  }
  if (hint) {
    const type = normalizeTypeName(hint.replace(/^(sara-ui:|json:|ui:)/i, ""));
    if (type) return type;
  }
  if (!raw) {
    if (Array.isArray(value)) return "array_visualization";
    return typeof value === "string" &&
      /^(graph|flowchart|sequenceDiagram|classDiagram|stateDiagram|erDiagram)\b/m.test(value.trim())
      ? "mermaid"
      : undefined;
  }
  if (Array.isArray(raw.series)) return "chart";
  if (Array.isArray(raw.array) || Array.isArray(raw.items) || ("target" in raw && "steps" in raw))
    return "array_visualization";
  if (
    Array.isArray(raw.processes) ||
    Array.isArray(raw.timeline) ||
    "averageWaitingTime" in raw ||
    "averageTurnaroundTime" in raw
  )
    return "gantt";
  if (
    Array.isArray(raw.states) ||
    (typeof raw.title === "string" && /lifecycle|process state/i.test(raw.title))
  )
    return "process_lifecycle";
  if (
    Array.isArray(raw.stages) ||
    (typeof raw.title === "string" && /pipeline|execution/i.test(raw.title))
  )
    return "execution_pipeline";
  if (
    (Array.isArray(raw.columns) || Array.isArray(raw.headers) || Array.isArray(raw.criteria)) &&
    Array.isArray(raw.rows)
  )
    return "comparison_table";
  if (typeof raw.html === "string" && raw.html.trim().length > 0) return "widget";
  if (typeof raw.chart === "string" || typeof raw.code === "string") return "mermaid";
  return undefined;
}

function normalizeGantt(raw: RecordValue): unknown {
  const sourceProcesses = list(first(raw.processes, raw.timeline));
  const sourceTable = list(raw.table);
  const arrivalById = new Map<string, number>();
  sourceTable.forEach((value, index) => {
    const row = record(value) ?? {};
    const id = text(first(row.id, row.name, row.process, row.processId), `P${index + 1}`);
    const arrival = number(first(row.arrivalTime, row.arrival_time, row.arrival));
    if (arrival !== undefined && !arrivalById.has(id)) arrivalById.set(id, arrival);
  });
  let cursor = 0;
  const processes = sourceProcesses.map((value, index) => {
    const item = record(value) ?? {};
    const id = text(first(item.id, item.name, item.process, item.processId), `P${index + 1}`);
    const arrivalTime = number(
      first(item.arrivalTime, item.arrival_time, item.arrival, arrivalById.get(id))
    );
    const rawStart = first(item.start, item.startTime, item.start_time);
    const rawEnd = first(
      item.end,
      item.endTime,
      item.end_time,
      item.completionTime,
      item.completion_time
    );
    const rawDuration = first(item.duration, item.burst, item.burstTime, item.burst_time);
    const explicitStart = number(rawStart);
    const explicitEnd = number(rawEnd);
    const explicitDuration = number(rawDuration);
    const start =
      rawStart === undefined
        ? explicitEnd !== undefined && explicitDuration !== undefined
          ? Math.max(0, explicitEnd - explicitDuration)
          : Math.max(cursor, arrivalTime ?? 0)
        : explicitStart;
    const duration =
      rawDuration === undefined && explicitStart !== undefined && explicitEnd !== undefined
        ? explicitEnd - explicitStart
        : explicitDuration;
    const end =
      rawEnd === undefined && start !== undefined && duration !== undefined
        ? start + duration
        : explicitEnd;
    cursor = end === undefined ? cursor : Math.max(cursor, end);
    return {
      id,
      label: text(first(item.label, item.title), id),
      start,
      end,
      duration,
      arrivalTime,
      color: optionalText(item.color),
    };
  });
  const normalizedTable = Array.isArray(raw.table)
    ? list(raw.table).map((value, index) => {
        const row = record(value) ?? {};
        return {
          id: text(
            first(row.id, row.name, row.process, row.processId),
            processes[index]?.id ?? `P${index + 1}`
          ),
          arrivalTime: number(first(row.arrivalTime, row.arrival_time, row.arrival)),
          burstTime: number(first(row.burstTime, row.burst_time, row.burst)),
          completionTime: number(first(row.completionTime, row.completion_time, row.completion)),
          turnaroundTime: number(first(row.turnaroundTime, row.turnaround_time, row.tat)),
          waitingTime: number(first(row.waitingTime, row.waiting_time, row.wait)),
        };
      })
    : undefined;
  const table = normalizedTable?.every((row) =>
    [row.burstTime, row.completionTime, row.turnaroundTime, row.waitingTime].every(
      (value) => value !== undefined
    )
  )
    ? normalizedTable
    : undefined;
  const rawMetrics = record(raw.metrics) ?? {};
  return {
    type: "gantt",
    title: optionalText(raw.title),
    algorithm: optionalText(raw.algorithm),
    timeUnit: optionalText(first(raw.timeUnit, raw.time_unit, raw.unit)),
    processes,
    table,
    metrics: {
      averageWaitingTime: number(
        first(
          rawMetrics.averageWaitingTime,
          rawMetrics.average_waiting_time,
          raw.averageWaitingTime,
          raw.average_waiting_time
        )
      ),
      averageTurnaroundTime: number(
        first(
          rawMetrics.averageTurnaroundTime,
          rawMetrics.average_turnaround_time,
          raw.averageTurnaroundTime,
          raw.average_turnaround_time
        )
      ),
      totalExecutionTime: number(
        first(rawMetrics.totalExecutionTime, rawMetrics.total_execution_time)
      ),
      cpuUtilization: optionalText(first(rawMetrics.cpuUtilization, rawMetrics.cpu_utilization)),
    },
  };
}

function normalizeArray(raw: RecordValue): unknown {
  const rawSteps = list(raw.steps);
  return {
    type: "array_visualization",
    title: optionalText(raw.title),
    algorithm: optionalText(raw.algorithm),
    target: first(raw.target, raw.searchTarget, raw.search_target),
    array: list(first(raw.array, raw.items)),
    steps: rawSteps.map((value, index) => {
      const step = record(value) ?? {};
      const rawAction = text(
        first(step.action, step.operation, step.direction),
        "examine"
      ).toLowerCase();
      const actionAliases: Record<string, string> = {
        eliminate_left: "search_right",
        eliminateleft: "search_right",
        eliminate_right: "search_left",
        eliminateright: "search_left",
        left: "search_left",
        go_left: "search_left",
        move_left: "search_left",
        right: "search_right",
        go_right: "search_right",
        move_right: "search_right",
        compare: "examine",
        check: "examine",
        visit: "examine",
        inspect: "examine",
        match: "found",
        success: "found",
        miss: "not_found",
      };
      const action = actionAliases[rawAction] ?? rawAction;
      const rawStepNum = number(first(step.step, step.stepNumber, step.step_number));
      return {
        step: rawStepNum !== undefined && rawStepNum >= 1 ? rawStepNum : index + 1,
        low: number(first(step.low, step.left)),
        high: number(first(step.high, step.right)),
        mid: number(first(step.mid, step.middle)),
        examinedIndex: number(first(step.examinedIndex, step.examined_index, step.index)),
        examinedValue: first(step.examinedValue, step.examined_value, step.value),
        action,
        explanation: text(first(step.explanation, step.description, step.message)),
      };
    }),
    result: normalizeArrayResult(raw.result),
  };
}

function normalizeArrayResult(value: unknown): unknown {
  const result = record(value);
  if (!result) return undefined;
  return {
    found: result.found === true || result.found === "true",
    index: number(first(result.index, result.foundIndex, result.found_index)),
    totalComparisons:
      first(result.totalComparisons, result.total_comparisons, result.comparisons) === undefined
        ? 0
        : number(first(result.totalComparisons, result.total_comparisons, result.comparisons)),
    timeComplexity: text(first(result.timeComplexity, result.time_complexity), ""),
    spaceComplexity: text(first(result.spaceComplexity, result.space_complexity), ""),
  };
}

function normalizeLifecycle(raw: RecordValue): unknown {
  const rawStates = raw.states;
  const entries = Array.isArray(rawStates)
    ? list(rawStates)
    : record(rawStates)
      ? Object.entries(rawStates as RecordValue)
          .slice(0, 101)
          .map(([id, state]) => ({ id, ...(record(state) ?? { shortDesc: state }) }))
      : [];
  return {
    type: "process_lifecycle",
    title: optionalText(raw.title),
    subtitle: optionalText(raw.subtitle),
    initialStateId: optionalText(first(raw.initialStateId, raw.initial_state_id))?.toLowerCase(),
    states: entries.map((value, index) => {
      const state = record(value) ?? {};
      const id = text(first(state.id, state.state, state.name), `state_${index + 1}`).toLowerCase();
      const transitionInput = first(
        state.transitionsTo,
        state.transitions_to,
        state.transitions,
        state.nextStates,
        state.next_states
      );
      const transitions = Array.isArray(transitionInput)
        ? list(transitionInput, 101)
        : typeof transitionInput === "string"
          ? [transitionInput]
          : transitionInput === undefined
            ? []
            : transitionInput;
      return {
        id,
        name: text(first(state.name, state.state, state.title), id),
        shortDesc: text(first(state.shortDesc, state.short_desc, state.description, state.summary)),
        detailedExplanation: text(
          first(
            state.detailedExplanation,
            state.detailed_explanation,
            state.explanation,
            state.details,
            state.description,
            state.shortDesc
          )
        ),
        pcbContext: optionalText(
          first(state.pcbContext, state.pcb_context, state.pcb, state.pcbDetails)
        ),
        activeHardware: optionalText(
          first(state.activeHardware, state.active_hardware, state.hardware)
        ),
        transitionsTo: Array.isArray(transitions)
          ? transitions.map((entry) => {
              const transition = record(entry);
              const target =
                typeof entry === "string"
                  ? entry
                  : first(
                      transition?.targetStateId,
                      transition?.target_state_id,
                      transition?.target,
                      transition?.to,
                      transition?.stateId,
                      transition?.id
                    );
              return {
                targetStateId: text(target).toLowerCase(),
                eventLabel: text(
                  first(
                    transition?.eventLabel,
                    transition?.event_label,
                    transition?.event,
                    transition?.label
                  )
                ),
              };
            })
          : transitions,
      };
    }),
  };
}

function normalizePipeline(raw: RecordValue): unknown {
  const stages = list(raw.stages).map((value, index) => {
    const stage = record(value) ?? {};
    const id = text(first(stage.id, stage.stage, stage.name), `stage_${index + 1}`).toLowerCase();
    return {
      id,
      title: text(first(stage.title, stage.name, stage.stage), id),
      subtitle: optionalText(first(stage.subtitle, stage.ext, stage.format)),
      description: text(first(stage.description, stage.details, stage.summary)),
      inputFormat: optionalText(first(stage.inputFormat, stage.input_format, stage.input)),
      outputFormat: optionalText(first(stage.outputFormat, stage.output_format, stage.output)),
      internalMechanism: text(
        first(stage.internalMechanism, stage.internal_mechanism, stage.mechanism, stage.howItWorks)
      ),
      runtimeRealityNote: optionalText(
        first(
          stage.runtimeRealityNote,
          stage.runtime_reality_note,
          stage.runtimeNote,
          stage.note,
          stage.criticalNote
        )
      ),
    };
  });
  return {
    type: "execution_pipeline",
    title: text(raw.title, "Execution pipeline"),
    technology: text(first(raw.technology, raw.language, raw.runtime), "Program execution"),
    criticalInsight: optionalText(first(raw.criticalInsight, raw.critical_insight)),
    stages,
  };
}

const ROW_META_KEYS = new Set([
  "criterion",
  "feature",
  "metric",
  "label",
  "optionname",
  "option_name",
  "title",
  "name",
  "option",
  "optionid",
  "option_id",
  "id",
  "key",
  "isprimary",
  "is_primary",
  "scores",
  "values",
  "cells",
]);

function formatInferredColumnHeader(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!spaced) return "Value";
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function normalizeTable(raw: RecordValue): unknown {
  const rawColumns = list(first(raw.columns, raw.headers));
  const rawCriteria = list(raw.criteria);
  const rawRows = list(first(raw.rows, raw.options));
  const generatedCriterionIds = new Set<string>();
  const criteria = rawCriteria.map((value, index) => {
    const criterion = record(value) ?? {};
    const name = text(
      first(criterion.name, criterion.label, criterion.header, criterion.criterion, value),
      `Criterion ${index + 1}`
    );
    const explicitId = text(first(criterion.id, criterion.key, criterion.slug));
    const baseId =
      name
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "") || `criterion_${index + 1}`;
    let id = explicitId || baseId;
    if (!explicitId) {
      let suffix = 2;
      while (generatedCriterionIds.has(id)) id = `${baseId}_${suffix++}`;
    }
    generatedCriterionIds.add(id);
    return { ...criterion, id, name };
  });
  const inferredColumnsFromRowsOrCells = (): Array<{ key: string; header: string }> => {
    const seen = new Map<string, string>();
    for (const rowValue of rawRows) {
      const rowObj = record(rowValue);
      if (!rowObj) continue;
      for (const [key, cellValue] of Object.entries(rowObj)) {
        if (ROW_META_KEYS.has(key.toLowerCase())) continue;
        if (
          typeof cellValue === "string" ||
          typeof cellValue === "number" ||
          typeof cellValue === "boolean" ||
          record(cellValue)
        ) {
          if (!seen.has(key)) seen.set(key, formatInferredColumnHeader(key));
        }
      }
    }
    if (seen.size > 0) {
      return [...seen.entries()].map(([key, header]) => ({ key, header }));
    }
    for (const cellValue of list(raw.cells)) {
      const cell = record(cellValue);
      if (!cell) continue;
      const cid = text(
        first(cell.criterionId, cell.criterion_id, cell.criterion, cell.criterionName, cell.metric)
      );
      if (cid && !seen.has(cid)) seen.set(cid, formatInferredColumnHeader(cid));
    }
    if (seen.size > 0) {
      return [...seen.entries()].map(([key, header]) => ({ key, header }));
    }
    const maxTupleLen = rawRows.reduce<number>(
      (max, item) => (Array.isArray(item) ? Math.max(max, item.length) : max),
      0
    );
    if (maxTupleLen >= 2) {
      return Array.from({ length: Math.min(maxTupleLen - 1, 30) }, (_, index) => ({
        key: `column_${index + 1}`,
        header: `Column ${index + 1}`,
      }));
    }
    return [];
  };
  const columnSource = rawColumns.length
    ? rawColumns
    : criteria.length
      ? criteria.map((criterion) => ({
          key: criterion.id,
          header: criterion.name,
        }))
      : inferredColumnsFromRowsOrCells();
  const generatedColumnKeys = new Set<string>();
  const columns = columnSource.map((value, index) => {
    const column = record(value);
    const header = text(
      column ? first(column.header, column.name, column.label, column.key) : value,
      `Column ${index + 1}`
    );
    const explicitKey = text(column?.key);
    const baseKey =
      header
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "") || `column_${index + 1}`;
    let key = explicitKey || baseKey;
    if (!explicitKey) {
      let suffix = 2;
      while (generatedColumnKeys.has(key)) key = `${baseKey}_${suffix++}`;
    }
    generatedColumnKeys.add(key);
    return { key, header, isPrimary: Boolean(column?.isPrimary ?? column?.is_primary) };
  });
  const normalizeCellScalar = (cell: unknown): string | number | boolean => {
    if (typeof cell === "string" || typeof cell === "boolean") return cell;
    if (typeof cell === "number" && Number.isFinite(cell)) return cell;
    const obj = record(cell);
    if (obj) {
      const val = first(obj.value, obj.val, obj.label, obj.text, obj.name);
      if (typeof val === "string" || typeof val === "boolean") return val;
      if (typeof val === "number" && Number.isFinite(val)) return val;
    }
    return text(cell, "");
  };
  const rows = rawRows.map((value, rowIndex) => {
    if (Array.isArray(value)) {
      const row: RecordValue = { criterion: text(value[0], `Feature ${rowIndex + 1}`) };
      columns.forEach((column, columnIndex) => {
        row[column.key] = normalizeCellScalar(value[columnIndex + 1] ?? "");
      });
      return row;
    }
    const source = record(value) ?? {};
    const criterion = text(
      first(
        source.criterion,
        source.feature,
        source.metric,
        source.label,
        source.optionName,
        source.option_name,
        source.title,
        source.name,
        source.option,
        source.optionId,
        source.option_id,
        source.id,
        source.key
      ),
      `Feature ${rowIndex + 1}`
    );
    const row: RecordValue = { criterion };
    columns.forEach((column) => {
      row[column.key] = normalizeCellScalar(first(source[column.key], source[column.header]) ?? "");
    });
    return row;
  });
  const referenceKey = (value: unknown) => text(value).toLowerCase();
  const criterionIdByAlias = new Map<string, string>();
  criteria.forEach((criterion, index) => {
    const rawCriterion = record(rawCriteria[index]) ?? {};
    for (const alias of [
      criterion.id,
      criterion.name,
      rawCriterion.id,
      rawCriterion.key,
      rawCriterion.slug,
      rawCriterion.name,
      rawCriterion.label,
      rawCriterion.header,
      rawCriterion.criterion,
    ]) {
      const key = referenceKey(alias);
      if (key) criterionIdByAlias.set(key, criterion.id);
    }
  });
  const optionIdByAlias = new Map<string, string>();
  rawRows.forEach((value, index) => {
    const source = record(value) ?? {};
    const optionId = text(rows[index]?.criterion);
    for (const alias of [
      optionId,
      source.optionId,
      source.option_id,
      source.option,
      source.optionName,
      source.option_name,
      source.name,
      source.label,
      source.title,
      source.id,
      source.key,
    ]) {
      const key = referenceKey(alias);
      if (key) optionIdByAlias.set(key, optionId);
    }
  });
  const resolveReference = (values: unknown[], aliases: Map<string, string>) => {
    for (const value of values) {
      const resolved = aliases.get(referenceKey(value));
      if (resolved) return resolved;
    }
    return text(first(...values));
  };
  const cells =
    raw.cells === undefined
      ? undefined
      : list(raw.cells).map((value) => {
          const cell = record(value) ?? {};
          const optionAliases = [
            cell.optionId,
            cell.option_id,
            cell.option,
            cell.optionName,
            cell.option_name,
          ];
          const criterionAliases = [
            cell.criterionId,
            cell.criterion_id,
            cell.criterion,
            cell.criterionName,
            cell.criterion_name,
            cell.metric,
          ];
          return {
            ...cell,
            optionId: resolveReference(optionAliases, optionIdByAlias),
            criterionId: resolveReference(criterionAliases, criterionIdByAlias),
            value: first(cell.value, cell.displayValue, cell.display_value, cell.score),
          };
        });
  const rawRecommendation = record(raw.recommendation);
  const recommendationAliases = rawRecommendation
    ? [
        rawRecommendation.optionId,
        rawRecommendation.option_id,
        rawRecommendation.option,
        rawRecommendation.optionName,
        rawRecommendation.option_name,
        rawRecommendation.name,
        rawRecommendation.label,
        rawRecommendation.title,
        rawRecommendation.id,
        rawRecommendation.key,
      ]
    : [];
  let recommendation: unknown;
  if (rawRecommendation) {
    recommendation = {
      ...rawRecommendation,
      optionId: resolveReference(recommendationAliases, optionIdByAlias),
    };
  } else if (typeof raw.recommendation === "string") {
    const matches = new Set(
      [...optionIdByAlias.entries()]
        .filter(([alias]) => {
          const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, "iu").test(
            raw.recommendation as string
          );
        })
        .map(([, optionId]) => optionId)
    );
    const rationale = raw.recommendation.trim().slice(0, 5_000);
    if (matches.size === 1 && rationale) {
      recommendation = { optionId: matches.values().next().value, rationale };
    }
  } else {
    recommendation = raw.recommendation;
  }
  return {
    type: "comparison_table",
    title: optionalText(raw.title),
    columns,
    rows,
    takeaway: optionalText(first(raw.takeaway, raw.summary)),
    // Preserve the optional decision-workspace contract through normalization.
    criteria: raw.criteria === undefined ? undefined : criteria,
    cells,
    evidence: raw.evidence,
    recommendation,
  };
}

function normalizeChart(raw: RecordValue): unknown {
  const labelAliases: Record<string, string> = {
    bar: "bar",
    barchart: "bar",
    horizontalbar: "bar",
    stackedbar: "bar",
    groupedbar: "bar",
    column: "bar",
    columnchart: "bar",
    line: "line",
    linechart: "line",
    area: "area",
    areachart: "area",
    pie: "pie",
    piechart: "pie",
    doughnut: "doughnut",
    donut: "doughnut",
    donutchart: "doughnut",
    scatter: "scatter",
    scatterplot: "scatter",
    radar: "radar",
    radarchart: "radar",
    spider: "radar",
    polar: "pie",
  };
  const rawChartType = text(
    first(
      raw.chartType,
      raw.chart_type,
      raw.typeHint,
      raw.type_hint,
      raw.type === "chart" ? undefined : raw.type
    )
  )
    .toLowerCase()
    .replace(/[-_ ]/g, "")
    .replace(/chart$/, "");
  const chartType = labelAliases[rawChartType] ?? rawChartType;
  let rawXAxisLabels = first(raw.xAxisLabels, raw.x_axis_labels, raw.labels);
  const xAxisLabels = Array.isArray(rawXAxisLabels)
    ? rawXAxisLabels.map((label) => text(label))
    : undefined;
  let rawSeriesList = list(raw.series);

  // Accept equivalent input shapes only when every datum and label is present.
  if (rawSeriesList.length === 0) {
    const rawData = first(raw.data, raw.slices, raw.items);
    if (Array.isArray(rawData)) {
      rawSeriesList = [
        {
          label: raw.title,
          values: rawData.map((item) => {
            const entry = record(item);
            return entry ? first(entry.value, entry.val, entry.y, entry.count, entry.amount) : item;
          }),
        },
      ];
      if (!xAxisLabels) {
        const derivedLabels = rawData.map((item) => {
          const entry = record(item);
          return entry
            ? first(entry.label, entry.name, entry.category, entry.title, entry.x)
            : undefined;
        });
        if (
          derivedLabels.every(
            (label) =>
              (typeof label === "string" && label.trim()) ||
              (typeof label === "number" && Number.isFinite(label))
          )
        ) {
          rawXAxisLabels = derivedLabels;
        }
      }
    } else if (Array.isArray(raw.labels) && Array.isArray(raw.values)) {
      rawSeriesList = [{ label: raw.title, values: raw.values }];
    }
  }

  const parsedSeries = rawSeriesList.map((value) => {
    const series = record(value) ?? {};
    const rawValues = first(series.values, series.data, series.points);
    const valuesList = Array.isArray(rawValues)
      ? rawValues
      : rawValues === undefined
        ? []
        : [rawValues];
    const coerceChartNumber = (val: unknown): number | undefined => {
      const direct = number(val);
      if (direct !== undefined && !Number.isNaN(direct)) return direct;
      if (typeof val === "string") {
        const cleaned = val
          .trim()
          .replace(/^[$€£¥₹+]/, "")
          .replace(/%$/, "")
          .replace(/,/g, "")
          .trim();
        if (cleaned && /^-?\d+(?:\.\d+)?$/.test(cleaned)) {
          const parsed = Number(cleaned);
          if (Number.isFinite(parsed)) return parsed;
        }
      }
      return direct;
    };
    const values = valuesList.map((item) => {
      const point = record(item);
      if (point && point.y !== undefined) {
        const parsedY = coerceChartNumber(point.y);
        return parsedY === undefined ? Number.NaN : parsedY;
      }
      const parsed = coerceChartNumber(item);
      return parsed === undefined ? Number.NaN : parsed;
    });
    const rawXValues = first(series.xValues, series.x_values, series.x);
    let xValues = Array.isArray(rawXValues)
      ? rawXValues.map((item) => {
          const parsed = coerceChartNumber(item);
          return parsed === undefined ? Number.NaN : parsed;
        })
      : undefined;
    if (
      !xValues &&
      valuesList.length > 0 &&
      valuesList.every((item) => record(item)?.x !== undefined)
    ) {
      xValues = valuesList.map((item) => {
        const parsedX = coerceChartNumber(record(item)?.x);
        return parsedX === undefined ? Number.NaN : parsedX;
      });
    }
    return {
      label: text(first(series.label, series.name, series.title, series.category, series.id)),
      values,
      xValues,
      color: optionalText(first(series.color, series.fill, series.stroke)),
    };
  });

  if (
    (chartType === "pie" || chartType === "doughnut" || chartType === "bar") &&
    parsedSeries.length > 1 &&
    parsedSeries.every((series) => series.values.length === 1) &&
    xAxisLabels?.length === parsedSeries.length &&
    parsedSeries.every((series) => series.label.trim())
  ) {
    return {
      type: "chart",
      chartType,
      title: optionalText(raw.title),
      xAxisLabels,
      series: [
        {
          label: parsedSeries.map((series) => series.label).join(", "),
          values: parsedSeries.map((series) => series.values[0]!),
        },
      ],
    };
  }

  return {
    type: "chart",
    chartType,
    title: optionalText(raw.title),
    xAxisLabels: Array.isArray(rawXAxisLabels)
      ? rawXAxisLabels.map((label) => text(label))
      : xAxisLabels,
    series: parsedSeries,
  };
}

function schemaIssues(error: {
  issues: Array<{ path: PropertyKey[]; message: string }>;
}): VisualIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    message: issue.message,
  }));
}

function domainWarnings(
  type: ResolvedVisualType,
  payload: IntelligentUiPayload,
  schedule?: GanttSchedule
): VisualIssue[] {
  const warnings: VisualIssue[] = [];
  if (type === "gantt") {
    return (schedule?.warnings ?? []).map((message) => ({
      path: "schedule",
      message,
    }));
  }
  if (type === "process_lifecycle") {
    const lifecycle = payload as ProcessLifecyclePayload;
    const ids = new Set(lifecycle.states.map((state) => state.id.toLowerCase()));
    lifecycle.states.forEach((state, index) => {
      state.transitionsTo.forEach((transition, transitionIndex) => {
        if (!ids.has(transition.targetStateId.toLowerCase())) {
          warnings.push({
            path: `states.${index}.transitionsTo.${transitionIndex}.targetStateId`,
            message: `No lifecycle state matches “${transition.targetStateId}”; the transition will be omitted.`,
          });
        }
      });
    });
  }
  if (type === "chart") {
    const chart = payload as ChartVisualPayload;
    const count = Math.max(0, ...chart.series.map((series) => series.values.length));
    if (
      chart.xAxisLabels &&
      chart.xAxisLabels.length !== count &&
      chart.chartType !== "pie" &&
      chart.chartType !== "doughnut"
    ) {
      warnings.push({
        path: "xAxisLabels",
        message: "Category labels do not line up with the plotted values.",
      });
    }
    if ((chart.chartType === "pie" || chart.chartType === "doughnut") && count > 12) {
      warnings.push({
        path: "chartType",
        message:
          "This part-to-whole chart has many categories; a bar chart may be easier to compare.",
      });
    }
  }
  if (type === "composite") {
    const presentation = payload as CompositePresentationPayload;
    presentation.blocks.forEach((block, index) => {
      if (block.kind !== "chart") return;
      warnings.push(
        ...domainWarnings("chart", block.chart, undefined).map((issue) => ({
          ...issue,
          path: `blocks.${index}.${issue.path}`,
        }))
      );
    });
  }
  return warnings;
}

export function resolveIntelligentUi(payload: unknown, hint?: string): IntelligentUiResolution {
  const raw = unwrap(payload);
  const type = inferType(payload, raw, hint);
  if (!type) return { status: "not-visual" };

  const source =
    raw ??
    (Array.isArray(payload)
      ? { array: payload }
      : typeof payload === "string"
        ? { chart: payload }
        : undefined);
  if (!source)
    return {
      status: "invalid",
      type,
      issues: [{ path: "", message: "The visual payload must be an object or diagram string." }],
    };

  let candidate: unknown;
  let schema: {
    safeParse: (value: unknown) => {
      success: boolean;
      data?: unknown;
      error?: { issues: Array<{ path: PropertyKey[]; message: string }> };
    };
  };
  switch (type) {
    case "composite": {
      const cleanCompositeHint = hint?.trim().split(/\s+/)[0] ?? "";
      if (/^(?:sara-ui:)?a2ui$/i.test(cleanCompositeHint)) {
        const adapted = adaptA2uiSaraSurface(payload);
        if (!adapted.success) {
          return { status: "invalid", type, issues: adapted.issues };
        }
        candidate = adapted.payload;
      } else if (/^(?:sara-ui:)?openui$/i.test(cleanCompositeHint)) {
        const adapted = adaptOpenUiSaraSurface(payload);
        if (!adapted.success) {
          return { status: "invalid", type, issues: adapted.issues };
        }
        candidate = adapted.payload;
      } else {
        const normalizedComposite = normalizeCompositePresentationInput(source, type);
        const compositeRecord = record(normalizedComposite);
        if (compositeRecord && Array.isArray(compositeRecord.blocks)) {
          candidate = {
            ...compositeRecord,
            blocks: compositeRecord.blocks.map((block) => {
              const b = record(block);
              if (b?.kind === "chart" && record(b.chart)) {
                return { ...b, chart: normalizeChart(record(b.chart)!) };
              }
              return block;
            }),
          };
        } else {
          candidate = normalizedComposite;
        }
      }
      schema = CompositePresentationPayloadSchema;
      break;
    }
    case "ripple_calculator": {
      if (source.type === "ripple_calculator") {
        const schemaCheck = RippleCalculatorPayloadSchema.safeParse(source);
        if (!schemaCheck.success) {
          return { status: "invalid", type, issues: schemaIssues(schemaCheck.error) };
        }
        const state: Record<string, number> = Object.fromEntries(
          schemaCheck.data.inputs.map((inp) => [inp.id, inp.initialValue])
        );
        const normalizedExpr = schemaCheck.data.inputs.reduce((expr, inp) => {
          const escaped = inp.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          return expr.replace(new RegExp(`(?<!state\\.)\\b${escaped}\\b`, "g"), `state.${inp.id}`);
        }, schemaCheck.data.expression);
        try {
          const evaluated = evaluateRippleCalculatorExpression(normalizedExpr, state);
          if (!Number.isFinite(evaluated)) {
            return {
              status: "invalid",
              type,
              issues: [
                {
                  path: "expression",
                  message: "Calculator expression did not produce a finite number.",
                },
              ],
            };
          }
        } catch (err) {
          return {
            status: "invalid",
            type,
            issues: [
              {
                path: "expression",
                message: err instanceof Error ? err.message : "Invalid calculator expression.",
              },
            ],
          };
        }
        candidate = schemaCheck.data;
      } else {
        const adapted = adaptRippleSaraCalculator(payload);
        if (!adapted.success) return { status: "invalid", type, issues: adapted.issues };
        candidate = adapted.payload;
      }
      schema = RippleCalculatorPayloadSchema;
      break;
    }
    case "gantt":
      candidate = normalizeGantt(source);
      schema = GanttChartPayloadSchema;
      break;
    case "array_visualization":
      candidate = normalizeArray(source);
      schema = ArrayVisualizerPayloadSchema;
      break;
    case "process_lifecycle":
      candidate = normalizeLifecycle(source);
      schema = ProcessLifecyclePayloadSchema;
      break;
    case "execution_pipeline":
      candidate = normalizePipeline(source);
      schema = ExecutionPipelinePayloadSchema;
      break;
    case "comparison_table":
      candidate = normalizeTable(source);
      schema = ComparisonTablePayloadSchema;
      break;
    case "chart":
      candidate = normalizeChart(source);
      schema = ChartVisualPayloadSchema;
      break;
    case "mermaid":
      candidate = {
        type: "mermaid",
        title: optionalText(source.title),
        chart: text(first(source.chart, source.code, source.diagram)),
      };
      schema = MermaidPayloadSchema;
      break;
    case "widget": {
      const rawHeight = number(first(source.initialHeight, source.initial_height, source.height));
      const clampedHeight =
        rawHeight !== undefined && Number.isFinite(rawHeight)
          ? Math.max(120, Math.min(1600, Math.round(rawHeight)))
          : undefined;
      const rawProvenance = optionalText(source.provenance)?.toLowerCase();
      const provenance =
        rawProvenance === "tool" ||
        rawProvenance === "calc" ||
        rawProvenance === "sample" ||
        rawProvenance === "interactive"
          ? rawProvenance
          : undefined;
      candidate = {
        type: "widget",
        title: text(first(source.title, source.name), "Interactive Widget"),
        subtitle: optionalText(first(source.subtitle, source.description)),
        ...(clampedHeight !== undefined ? { initialHeight: clampedHeight } : {}),
        ...(provenance ? { provenance } : {}),
        css: typeof source.css === "string" ? source.css : undefined,
        html: typeof source.html === "string" ? source.html : "",
        js: typeof source.js === "string" ? source.js : undefined,
        datasets: record(source.datasets),
      };
      schema = WidgetSandboxPayloadSchema;
      break;
    }
  }

  const parsed = schema.safeParse(candidate);
  if (!parsed.success || !parsed.data) {
    return {
      status: "invalid",
      type,
      issues: parsed.error
        ? schemaIssues(parsed.error)
        : [{ path: "", message: "The visual payload is invalid." }],
    };
  }

  const normalizedPayload = parsed.data as IntelligentUiPayload;
  const schedule =
    type === "gantt" ? deriveGanttSchedule(normalizedPayload as GanttChartPayload) : undefined;
  return {
    status: "ready",
    type,
    payload: normalizedPayload,
    warnings: domainWarnings(type, normalizedPayload, schedule),
    ...(schedule ? { schedule } : {}),
  };
}

export function summarizeVisualPayload(payload: unknown, limit = 3): string[] {
  const raw = unwrap(payload);
  if (Array.isArray(payload)) {
    return [
      `Values: ${payload
        .slice(0, 25)
        .map((item) => text(item))
        .join(", ")}${payload.length > 25 ? "…" : ""}`,
    ].slice(0, limit);
  }
  if (!raw) return [];
  const summary: string[] = [];
  const title = optionalText(raw.title);
  if (title) summary.push(title);
  const algorithm = optionalText(raw.algorithm);
  if (algorithm) summary.push(`Method: ${algorithm}`);
  const series = list(raw.series, 25);
  if (series.length) {
    summary.push(
      `Data series: ${series.map((item) => text(record(item)?.label, "Unnamed series")).join(", ")}`
    );
  }
  const processes = list(first(raw.processes, raw.timeline), 25);
  if (processes.length) summary.push(`Schedule intervals: ${processes.length}`);
  const states = list(raw.states, 25);
  if (states.length)
    summary.push(
      `States: ${states.map((item) => text(record(item)?.name ?? record(item)?.id, "Unnamed state")).join(", ")}`
    );
  const stages = list(raw.stages, 25);
  if (stages.length)
    summary.push(
      `Stages: ${stages.map((item) => text(record(item)?.title ?? record(item)?.name, "Unnamed stage")).join(" → ")}`
    );
  const columns = list(first(raw.columns, raw.headers), 25);
  if (columns.length)
    summary.push(
      `Compared: ${columns.map((item) => text(record(item)?.header ?? record(item)?.name ?? item, "Column")).join(", ")}`
    );
  const array = list(first(raw.array, raw.items), 25);
  if (array.length)
    summary.push(
      `Values: ${array.map((item) => text(item)).join(", ")}${list(first(raw.array, raw.items)).length > 25 ? "…" : ""}`
    );
  const chart = text(first(raw.chart, raw.code, raw.diagram));
  if (chart) summary.push("A diagram was requested from the structured response.");
  return summary.slice(0, limit);
}
