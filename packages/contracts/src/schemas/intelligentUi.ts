import { z } from "zod";

const finiteNumber = z.number().finite();
const nonEmptyText = z.string().trim().min(1).max(500);
const isoCalendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "Expected a valid ISO calendar date.");

export const GanttChartPayloadSchema = z
  .object({
    type: z.literal("gantt"),
    title: z.string().max(500).optional(),
    algorithm: z.string().max(200).optional(),
    timeUnit: z.string().max(50).optional(),
    processes: z
      .array(
        z.object({
          id: nonEmptyText,
          label: nonEmptyText,
          start: finiteNumber.nonnegative(),
          end: finiteNumber.nonnegative(),
          duration: finiteNumber.nonnegative(),
          arrivalTime: finiteNumber.nonnegative().optional(),
          color: z.string().max(100).optional(),
        })
      )
      .min(1)
      .max(500),
    metrics: z
      .object({
        averageWaitingTime: finiteNumber.optional(),
        averageTurnaroundTime: finiteNumber.optional(),
        totalExecutionTime: finiteNumber.optional(),
        cpuUtilization: z.string().max(100).optional(),
      })
      .optional(),
    table: z
      .array(
        z.object({
          id: nonEmptyText,
          burstTime: finiteNumber.nonnegative(),
          arrivalTime: finiteNumber.nonnegative().optional(),
          completionTime: finiteNumber.nonnegative(),
          turnaroundTime: finiteNumber.nonnegative(),
          waitingTime: finiteNumber,
        })
      )
      .max(500)
      .optional(),
  })
  .superRefine((payload, context) => {
    payload.processes.forEach((process, index) => {
      if (process.end < process.start) {
        context.addIssue({
          code: "custom",
          path: ["processes", index, "end"],
          message: "An interval cannot end before it starts.",
        });
      }
    });
    const declaredProcessIds = new Set(payload.processes.map((process) => process.id));
    const tableIds = new Set<string>();
    payload.table?.forEach((row, index) => {
      if (tableIds.has(row.id)) {
        context.addIssue({
          code: "custom",
          path: ["table", index, "id"],
          message: "The schedule table must contain one row per process.",
        });
      }
      if (!declaredProcessIds.has(row.id)) {
        context.addIssue({
          code: "custom",
          path: ["table", index, "id"],
          message: `Table row "${row.id}" does not match any scheduled process.`,
        });
      }
      tableIds.add(row.id);
    });
  });

export const ArrayVisualizerPayloadSchema = z
  .object({
    type: z.literal("array_visualization"),
    title: z.string().max(500).optional(),
    algorithm: z.string().max(200).optional(),
    target: z.union([finiteNumber, z.string().max(500)]).optional(),
    array: z
      .array(z.union([finiteNumber, z.string().max(500)]))
      .min(1)
      .max(500),
    steps: z
      .array(
        z.object({
          step: z.number().int().positive(),
          low: z.number().int().nonnegative().optional(),
          high: z.number().int().nonnegative().optional(),
          mid: z.number().int().nonnegative().optional(),
          examinedIndex: z.number().int().nonnegative().optional(),
          examinedValue: z.union([finiteNumber, z.string().max(500)]).optional(),
          action: z.enum(["search_left", "search_right", "found", "not_found", "examine"]),
          explanation: z.string().max(5_000),
        })
      )
      .max(500)
      .default([]),
    result: z
      .object({
        found: z.boolean(),
        index: z.number().int().optional(),
        totalComparisons: z.number().int().nonnegative(),
        timeComplexity: z.string().max(100),
        spaceComplexity: z.string().max(100),
      })
      .optional(),
  })
  .superRefine((payload, context) => {
    payload.steps.forEach((step, index) => {
      for (const field of ["low", "high", "mid", "examinedIndex"] as const) {
        const value = step[field];
        if (value !== undefined && value >= payload.array.length) {
          context.addIssue({
            code: "custom",
            path: ["steps", index, field],
            message: "The step points outside the displayed array.",
          });
        }
      }
      if (step.low !== undefined && step.high !== undefined && step.low > step.high) {
        context.addIssue({
          code: "custom",
          path: ["steps", index, "high"],
          message: "The active range must start at or before it ends.",
        });
      }
    });
    if (
      payload.result?.index !== undefined &&
      payload.result.index !== -1 &&
      (payload.result.index < 0 || payload.result.index >= payload.array.length)
    ) {
      context.addIssue({
        code: "custom",
        path: ["result", "index"],
        message: "The result index points outside the displayed array.",
      });
    }
    if (
      payload.result?.found &&
      (payload.result.index === undefined || payload.result.index === -1)
    ) {
      context.addIssue({
        code: "custom",
        path: ["result", "index"],
        message: "A found result must include its array index.",
      });
    }
  });

export const ProcessLifecyclePayloadSchema = z
  .object({
    type: z.literal("process_lifecycle"),
    title: z.string().max(500).optional(),
    subtitle: z.string().max(500).optional(),
    initialStateId: z.string().max(200).optional(),
    states: z
      .array(
        z.object({
          id: nonEmptyText,
          name: nonEmptyText,
          shortDesc: z.string().max(2_000),
          detailedExplanation: z.string().max(10_000),
          pcbContext: z.string().max(2_000).optional(),
          activeHardware: z.string().max(500).optional(),
          transitionsTo: z
            .array(
              z.object({
                targetStateId: nonEmptyText,
                eventLabel: z.string().max(500),
              })
            )
            .max(100),
        })
      )
      .min(1)
      .max(100),
  })
  .superRefine((payload, context) => {
    const stateIds = new Set<string>();
    payload.states.forEach((state, index) => {
      const id = state.id.toLowerCase();
      if (stateIds.has(id)) {
        context.addIssue({
          code: "custom",
          path: ["states", index, "id"],
          message: "Each process state must have a unique id.",
        });
      }
      stateIds.add(id);
    });
    if (payload.initialStateId && !stateIds.has(payload.initialStateId.trim().toLowerCase())) {
      context.addIssue({
        code: "custom",
        path: ["initialStateId"],
        message: `Initial state "${payload.initialStateId}" must match a declared state.`,
      });
    }
    payload.states.forEach((state, stateIndex) => {
      state.transitionsTo.forEach((transition, transitionIndex) => {
        if (!stateIds.has(transition.targetStateId.trim().toLowerCase())) {
          context.addIssue({
            code: "custom",
            path: ["states", stateIndex, "transitionsTo", transitionIndex, "targetStateId"],
            message: `Transition target "${transition.targetStateId}" does not match any declared state.`,
          });
        }
      });
    });
  });

export const ExecutionPipelinePayloadSchema = z
  .object({
    type: z.literal("execution_pipeline"),
    title: nonEmptyText,
    technology: nonEmptyText,
    criticalInsight: z.string().max(10_000).optional(),
    stages: z
      .array(
        z.object({
          id: nonEmptyText,
          title: nonEmptyText,
          subtitle: z.string().max(500).optional(),
          description: z.string().max(10_000),
          inputFormat: z.string().max(500).optional(),
          outputFormat: z.string().max(500).optional(),
          internalMechanism: z.string().max(10_000),
          runtimeRealityNote: z.string().max(10_000).optional(),
        })
      )
      .min(1)
      .max(100),
  })
  .superRefine((payload, context) => {
    const stageIds = new Set<string>();
    payload.stages.forEach((stage, index) => {
      const id = stage.id.toLowerCase();
      if (stageIds.has(id)) {
        context.addIssue({
          code: "custom",
          path: ["stages", index, "id"],
          message: "Each pipeline stage must have a unique id.",
        });
      }
      stageIds.add(id);
    });
  });

export const ComparisonTablePayloadSchema = z
  .object({
    type: z.literal("comparison_table"),
    title: z.string().max(500).optional(),
    takeaway: z.string().max(5_000).optional(),
    columns: z
      .array(
        z.object({
          key: nonEmptyText,
          header: nonEmptyText,
          isPrimary: z.boolean().optional(),
        })
      )
      .min(1)
      .max(30),
    rows: z
      .array(
        z
          .object({
            criterion: nonEmptyText,
          })
          .catchall(z.union([z.string().max(10_000), finiteNumber, z.boolean()]))
      )
      .min(1)
      .max(500),
    criteria: z
      .array(
        z.object({
          id: nonEmptyText,
          name: nonEmptyText,
          weight: z.number().finite().min(0).max(10).optional(),
          direction: z.enum(["higher", "lower"]).optional(),
          unit: z.string().max(100).optional(),
        })
      )
      .min(1)
      .max(30)
      .optional(),
    cells: z
      .array(
        z.object({
          optionId: nonEmptyText,
          criterionId: nonEmptyText,
          value: z.union([z.string().max(10_000), finiteNumber, z.boolean()]),
          score: z.number().finite().min(0).max(10).optional(),
          evidenceIds: z.array(nonEmptyText).max(100).optional(),
        })
      )
      .max(900)
      .optional(),
    evidence: z
      .array(
        z.object({
          id: nonEmptyText,
          claim: z.string().trim().min(1).max(5_000),
          source: z.string().trim().min(1).max(1_000),
          url: z
            .string()
            .url()
            .max(2_048)
            .refine((value) => {
              try {
                return /^https?:$/i.test(new URL(value).protocol);
              } catch {
                return false;
              }
            }, "Evidence URL must use http or https.")
            .optional(),
          confidence: z.enum(["high", "medium", "low", "unsourced"]),
        })
      )
      .max(500)
      .optional(),
    recommendation: z
      .object({ optionId: nonEmptyText, rationale: z.string().trim().min(1).max(5_000) })
      .optional(),
  })
  .superRefine((payload, context) => {
    const keys = new Set<string>();
    payload.columns.forEach((column, index) => {
      if (keys.has(column.key)) {
        context.addIssue({
          code: "custom",
          path: ["columns", index, "key"],
          message: "Each comparison column must have a unique key.",
        });
      }
      keys.add(column.key);
    });

    if (payload.criteria || payload.cells || payload.evidence || payload.recommendation) {
      if (payload.rows.length < 2 || payload.rows.length > 6) {
        context.addIssue({
          code: "custom",
          path: ["rows"],
          message: "Decision workspaces must compare between two and six option rows.",
        });
      }
      const criteria = payload.criteria ?? [];
      const cells = payload.cells ?? [];
      const evidence = payload.evidence ?? [];
      const optionIds = new Set(payload.rows.map((row) => row.criterion));
      const criterionIds = new Set<string>();
      const matchedColumnKeys = new Set<string>();
      if (criteria.length !== payload.columns.length) {
        context.addIssue({
          code: "custom",
          path: ["criteria"],
          message: "Workspace criteria must cover every comparison column.",
        });
      }
      if (payload.criteria && cells.length !== payload.rows.length * criteria.length) {
        context.addIssue({
          code: "custom",
          path: ["cells"],
          message:
            "A decision workspace must provide one cell for every option and criterion pair.",
        });
      }
      criteria.forEach((criterion, index) => {
        if (criterionIds.has(criterion.id)) {
          context.addIssue({
            code: "custom",
            path: ["criteria", index, "id"],
            message: "Each workspace criterion must have a unique id.",
          });
        }
        criterionIds.add(criterion.id);
        const column =
          payload.columns.find((candidate) => candidate.key === criterion.id) ??
          payload.columns.find((candidate) => candidate.header === criterion.name);
        if (!column || matchedColumnKeys.has(column.key)) {
          context.addIssue({
            code: "custom",
            path: ["criteria", index],
            message: "Workspace criteria must map one-to-one to comparison columns.",
          });
        } else {
          matchedColumnKeys.add(column.key);
        }
      });
      const evidenceIds = new Set<string>();
      evidence.forEach((item, index) => {
        if (evidenceIds.has(item.id)) {
          context.addIssue({
            code: "custom",
            path: ["evidence", index, "id"],
            message: "Each evidence item must have a unique id.",
          });
        }
        evidenceIds.add(item.id);
      });
      const cellKeys = new Set<string>();
      cells.forEach((cell, index) => {
        if (!optionIds.has(cell.optionId)) {
          context.addIssue({
            code: "custom",
            path: ["cells", index, "optionId"],
            message:
              "Each top-level cell.optionId must exactly match a declared option row's criterion value; keep row criteria as scalar fields and cells in the top-level cells array.",
          });
        }
        if (!criterionIds.has(cell.criterionId)) {
          context.addIssue({
            code: "custom",
            path: ["cells", index, "criterionId"],
            message: "Workspace cells must reference a declared criterion.",
          });
        }
        const key = `${cell.optionId}\u0000${cell.criterionId}`;
        if (cellKeys.has(key)) {
          context.addIssue({
            code: "custom",
            path: ["cells", index],
            message: "Each option and criterion pair can have only one workspace cell.",
          });
        }
        cellKeys.add(key);
        cell.evidenceIds?.forEach((id, evidenceIndex) => {
          if (!evidenceIds.has(id)) {
            context.addIssue({
              code: "custom",
              path: ["cells", index, "evidenceIds", evidenceIndex],
              message: "Workspace cells must reference declared evidence items.",
            });
          }
        });
      });
      if (payload.recommendation && !optionIds.has(payload.recommendation.optionId)) {
        context.addIssue({
          code: "custom",
          path: ["recommendation", "optionId"],
          message: "The recommendation must reference a declared option row.",
        });
      }
    }
  });

export const ChartVisualPayloadSchema = z
  .object({
    type: z.literal("chart"),
    chartType: z.enum(["bar", "line", "area", "pie", "doughnut", "scatter", "radar"]),
    title: z.string().max(500).optional(),
    xAxisLabels: z.array(nonEmptyText).max(500).optional(),
    series: z
      .array(
        z.object({
          label: nonEmptyText,
          values: z.array(finiteNumber).min(1).max(500),
          xValues: z.array(finiteNumber).min(1).max(500).optional(),
          color: z.string().max(100).optional(),
        })
      )
      .min(1)
      .max(24),
  })
  .superRefine((chart, context) => {
    const pointCount = chart.series[0]?.values.length ?? 0;
    chart.series.forEach((series, index) => {
      if (series.values.length !== pointCount) {
        context.addIssue({
          code: "custom",
          path: ["series", index, "values"],
          message: "Every series must provide one value for each chart category.",
        });
      }
    });
    if (chart.chartType !== "scatter" && !chart.xAxisLabels) {
      context.addIssue({
        code: "custom",
        path: ["xAxisLabels"],
        message: "Category labels are required; the renderer will not invent labels.",
      });
    }
    if (
      chart.chartType !== "scatter" &&
      chart.xAxisLabels &&
      chart.xAxisLabels.length !== pointCount
    ) {
      context.addIssue({
        code: "custom",
        path: ["xAxisLabels"],
        message: "Provide exactly one category label for every plotted value.",
      });
    }
    chart.series.forEach((series, index) => {
      if (series.xValues && series.xValues.length !== series.values.length) {
        context.addIssue({
          code: "custom",
          path: ["series", index, "xValues"],
          message: "xValues must have one coordinate for every plotted value.",
        });
      }
    });
    if (chart.chartType === "scatter") {
      chart.series.forEach((series, index) => {
        if (!series.xValues) {
          context.addIssue({
            code: "custom",
            path: ["series", index, "xValues"],
            message: "Scatter charts require explicit xValues for every series.",
          });
        }
      });
    }
    if (chart.chartType === "radar") {
      const dimensions = chart.series[0]?.values.length ?? 0;
      if (dimensions < 3) {
        context.addIssue({
          code: "custom",
          path: ["series"],
          message: "Radar charts require at least three dimensions.",
        });
      }
      if (chart.series.some((series) => series.values.length !== dimensions)) {
        context.addIssue({
          code: "custom",
          path: ["series"],
          message: "Radar chart series must share the same dimensions.",
        });
      }
      if (chart.xAxisLabels && chart.xAxisLabels.length !== dimensions) {
        context.addIssue({
          code: "custom",
          path: ["xAxisLabels"],
          message: "Radar chart labels must match the number of dimensions.",
        });
      }
    }
    if (
      (chart.chartType === "pie" || chart.chartType === "doughnut") &&
      chart.series.some((series) => series.values.some((v) => v < 0))
    ) {
      context.addIssue({
        code: "custom",
        path: ["series"],
        message: "Pie and doughnut charts cannot have negative values.",
      });
    }
    if (chart.chartType === "pie" || chart.chartType === "doughnut") {
      const total = chart.series.reduce(
        (sum, series) => sum + series.values.reduce((acc, v) => acc + (v > 0 ? v : 0), 0),
        0
      );
      if (total <= 0) {
        context.addIssue({
          code: "custom",
          path: ["series"],
          message: "Pie and doughnut charts must have at least one positive value.",
        });
      }
    }
  });

const PresentationTextBlockSchema = z.object({
  kind: z.literal("text"),
  title: z.string().max(200).optional(),
  body: z.string().trim().min(1).max(5_000),
});

const PresentationCalloutBlockSchema = z.object({
  kind: z.literal("callout"),
  tone: z.enum(["insight", "example", "caution"]),
  title: z.string().max(200).optional(),
  body: z.string().trim().min(1).max(2_000),
});

const PresentationStepsBlockSchema = z.object({
  kind: z.literal("steps"),
  title: z.string().max(200).optional(),
  steps: z
    .array(
      z.object({
        title: nonEmptyText,
        body: z.string().trim().min(1).max(2_000),
      })
    )
    .min(2)
    .max(8),
});

const PresentationPlanBlockSchema = z
  .object({
    kind: z.literal("plan"),
    title: z.string().max(200).optional(),
    steps: z
      .array(
        z
          .object({
            title: nonEmptyText,
            body: z.string().trim().min(1).max(2_000),
          })
          .strict()
      )
      .min(1)
      .max(8),
  })
  .strict();

const PresentationComparisonBlockSchema = z.object({
  kind: z.literal("comparison"),
  title: z.string().max(200).optional(),
  items: z
    .array(
      z.object({
        title: nonEmptyText,
        summary: z.string().trim().min(1).max(1_000),
        points: z.array(nonEmptyText).max(6).optional(),
      })
    )
    .min(2)
    .max(4),
});

const PresentationDiagramBlockSchema = z
  .object({
    kind: z.literal("diagram"),
    title: z.string().max(200).optional(),
    direction: z.enum(["LR", "TB"]),
    nodes: z
      .array(
        z.object({
          id: z.string().trim().min(1).max(80),
          title: nonEmptyText,
          detail: z.string().trim().max(500).optional(),
        })
      )
      .min(2)
      .max(16),
    edges: z
      .array(
        z.object({
          from: z.string().trim().min(1).max(80),
          to: z.string().trim().min(1).max(80),
          label: z.string().trim().max(160).optional(),
        })
      )
      .min(1)
      .max(30),
  })
  .superRefine((diagram, context) => {
    const nodeIds = new Set<string>();
    diagram.nodes.forEach((node, index) => {
      if (nodeIds.has(node.id)) {
        context.addIssue({
          code: "custom",
          path: ["nodes", index, "id"],
          message: "Diagram node IDs must be unique.",
        });
      }
      nodeIds.add(node.id);
    });
    diagram.edges.forEach((edge, index) => {
      if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) {
        context.addIssue({
          code: "custom",
          path: ["edges", index],
          message: "Every diagram connection must reference existing nodes.",
        });
      }
    });
  });

const PresentationQuestionnaireBlockSchema = z
  .object({
    kind: z.literal("questionnaire"),
    question: nonEmptyText,
    description: z.string().trim().max(500).optional(),
    choices: z.array(z.string().trim().min(1).max(160)).min(2).max(6),
  })
  .superRefine((block, context) => {
    const seen = new Set<string>();
    block.choices.forEach((choice, index) => {
      const normalized = choice.toLocaleLowerCase();
      if (seen.has(normalized)) {
        context.addIssue({
          code: "custom",
          path: ["choices", index],
          message: "Questionnaire choices must be unique.",
        });
      }
      seen.add(normalized);
    });
  });

const DecisionGuideIdSchema = z.string().trim().min(1).max(64);

const PresentationDecisionGuideBlockSchema = z
  .object({
    kind: z.literal("decision_guide"),
    title: z.string().trim().min(1).max(200),
    options: z
      .array(
        z
          .object({
            id: DecisionGuideIdSchema,
            title: z.string().trim().min(1).max(160),
            summary: z.string().trim().min(1).max(500),
            benefits: z.array(z.string().trim().min(1).max(240)).max(4).optional(),
            costs: z.array(z.string().trim().min(1).max(240)).max(4).optional(),
            downsides: z.array(z.string().trim().min(1).max(240)).max(4).optional(),
          })
          .strict()
      )
      .min(2)
      .max(4),
    questions: z
      .array(
        z
          .object({
            id: DecisionGuideIdSchema,
            question: z.string().trim().min(1).max(300),
            description: z.string().trim().min(1).max(500).optional(),
            choices: z
              .array(
                z
                  .object({
                    id: DecisionGuideIdSchema,
                    label: z.string().trim().min(1).max(160),
                    effects: z
                      .array(
                        z
                          .object({
                            optionId: DecisionGuideIdSchema,
                            impact: z.enum(["supports", "tradeoff"]),
                            text: z.string().trim().min(1).max(300),
                          })
                          .strict()
                      )
                      .min(2)
                      .max(4),
                  })
                  .strict()
              )
              .min(2)
              .max(4),
          })
          .strict()
      )
      .min(2)
      .max(5),
  })
  .strict()
  .superRefine((guide, context) => {
    const addDuplicateIssues = (ids: string[], path: Array<string | number>, label: string) => {
      const seen = new Set<string>();
      ids.forEach((id, index) => {
        if (seen.has(id)) {
          context.addIssue({
            code: "custom",
            path: [...path, index, "id"],
            message: `${label} IDs must be unique.`,
          });
        }
        seen.add(id);
      });
    };
    const optionIds = guide.options.map((option) => option.id);
    const optionIdSet = new Set(optionIds);
    addDuplicateIssues(optionIds, ["options"], "Option");
    addDuplicateIssues(
      guide.questions.map((question) => question.id),
      ["questions"],
      "Question"
    );

    guide.questions.forEach((question, questionIndex) => {
      const questionPath: Array<string | number> = ["questions", questionIndex];
      addDuplicateIssues(
        question.choices.map((choice) => choice.id),
        [...questionPath, "choices"],
        "Choice"
      );
      question.choices.forEach((choice, choiceIndex) => {
        const seenEffects = new Set<string>();
        const effectPath = [...questionPath, "choices", choiceIndex, "effects"];
        choice.effects.forEach((effect, effectIndex) => {
          if (seenEffects.has(effect.optionId)) {
            context.addIssue({
              code: "custom",
              path: [...effectPath, effectIndex, "optionId"],
              message: "Each choice may declare one effect per option.",
            });
          }
          seenEffects.add(effect.optionId);
          if (!optionIdSet.has(effect.optionId)) {
            context.addIssue({
              code: "custom",
              path: [...effectPath, effectIndex, "optionId"],
              message: "Choice effects must reference a declared option.",
            });
          }
        });
        optionIds.forEach((optionId) => {
          if (!seenEffects.has(optionId)) {
            context.addIssue({
              code: "custom",
              path: effectPath,
              message: "Each choice must declare an effect for every option.",
            });
          }
        });
      });
    });
  });

const PresentationProjectHealthBlockSchema = z
  .object({
    kind: z.literal("project_health"),
    title: z.string().trim().min(1).max(160),
    overallSignal: z.enum([
      "no_reported_concern",
      "attention",
      "blocked",
      "insufficient_information",
    ]),
    summary: z.string().trim().min(1).max(500),
    milestones: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(64),
            title: z.string().trim().min(1).max(160),
            reportedStatus: z.enum(["planned", "in_progress", "complete", "blocked", "unknown"]),
            targetDateText: z.string().trim().min(1).max(64).optional(),
            note: z.string().trim().min(1).max(300).optional(),
          })
          .strict()
      )
      .max(8),
    blockers: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(64),
            title: z.string().trim().min(1).max(160),
            basis: z.string().trim().min(1).max(300),
          })
          .strict()
      )
      .max(8),
    potentialRisks: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(64),
            title: z.string().trim().min(1).max(160),
            basis: z.string().trim().min(1).max(300),
            mitigation: z.string().trim().min(1).max(300).optional(),
            likelihood: z.enum(["low", "medium", "high"]).optional(),
            impact: z.enum(["low", "medium", "high"]).optional(),
            urgency: z.enum(["low", "medium", "high"]).optional(),
          })
          .strict()
      )
      .max(8),
    unknowns: z.array(z.string().trim().min(1).max(240)).max(8),
  })
  .strict()
  .superRefine((block, context) => {
    for (const collectionName of ["milestones", "blockers", "potentialRisks"] as const) {
      const ids = new Set<string>();
      block[collectionName].forEach((item, index) => {
        if (ids.has(item.id)) {
          context.addIssue({
            code: "custom",
            path: [collectionName, index, "id"],
            message: `${collectionName} IDs must be unique.`,
          });
        }
        ids.add(item.id);
      });
    }
    if (block.overallSignal === "blocked" && block.blockers.length === 0) {
      context.addIssue({
        code: "custom",
        path: ["blockers"],
        message: "A blocked signal requires a reported blocker.",
      });
    }
    if (
      block.overallSignal === "no_reported_concern" &&
      (block.blockers.length > 0 ||
        block.potentialRisks.length > 0 ||
        block.milestones.some((milestone) => milestone.reportedStatus === "blocked"))
    ) {
      context.addIssue({
        code: "custom",
        path: ["overallSignal"],
        message: "No reported concern cannot include a blocker or potential risk.",
      });
    }
    if (
      block.overallSignal === "attention" &&
      (block.blockers.length > 0 ||
        block.milestones.some((milestone) => milestone.reportedStatus === "blocked") ||
        block.potentialRisks.length === 0)
    ) {
      context.addIssue({
        code: "custom",
        path: ["overallSignal"],
        message: "An attention signal requires a potential risk and no reported blocker.",
      });
    }
    if (block.overallSignal === "insufficient_information" && block.unknowns.length === 0) {
      context.addIssue({
        code: "custom",
        path: ["unknowns"],
        message: "Insufficient information requires at least one unknown.",
      });
    }
  });

const PresentationAssumptionTestBlockSchema = z
  .object({
    kind: z.literal("assumption_test"),
    title: z.string().trim().min(1).max(160),
    assumption: z.string().trim().min(1).max(240),
    basis: z.string().trim().min(1).max(300),
    experiment: z.string().trim().min(1).max(400),
    timebox: z.string().trim().min(1).max(120),
    observation: z.string().trim().min(1).max(300),
    steps: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(64),
            title: z.string().trim().min(1).max(120),
            body: z.string().trim().min(1).max(300),
          })
          .strict()
      )
      .min(2)
      .max(5),
    successCriteria: z.array(z.string().trim().min(1).max(240)).min(1).max(4),
    contraryEvidence: z.array(z.string().trim().min(1).max(240)).min(1).max(4),
    guardrails: z.array(z.string().trim().min(1).max(240)).min(1).max(4),
    nextDecision: z.string().trim().min(1).max(300),
  })
  .strict()
  .superRefine((block, context) => {
    const ids = new Set<string>();
    block.steps.forEach((step, index) => {
      if (ids.has(step.id)) {
        context.addIssue({
          code: "custom",
          path: ["steps", index, "id"],
          message: "Assumption test step IDs must be unique.",
        });
      }
      ids.add(step.id);
    });
  });

const PresentationIntelligenceActivityBlockSchema = z
  .object({
    kind: z.literal("intelligence_activity"),
    title: z.string().trim().min(1).max(160),
    entries: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(64),
            category: z.enum(["analysis", "assumption_change", "recommendation", "plan_change"]),
            summary: z.string().trim().min(1).max(400),
            dateText: z.string().trim().min(1).max(64).optional(),
            change: z
              .object({
                label: z.string().trim().min(1).max(120),
                before: z.string().trim().min(1).max(240),
                after: z.string().trim().min(1).max(240),
                reason: z.string().trim().min(1).max(240).optional(),
              })
              .strict()
              .optional(),
          })
          .strict()
      )
      .min(1)
      .max(12),
  })
  .strict()
  .superRefine((block, context) => {
    const ids = new Set<string>();
    block.entries.forEach((entry, index) => {
      if (entry.category === "plan_change" && !entry.change) {
        context.addIssue({
          code: "custom",
          path: ["entries", index, "change"],
          message: "Plan changes must include explicit before and after values.",
        });
      }
      if (entry.category !== "plan_change" && entry.change) {
        context.addIssue({
          code: "custom",
          path: ["entries", index, "change"],
          message: "Only plan change entries may include before and after values.",
        });
      }
      if (ids.has(entry.id)) {
        context.addIssue({
          code: "custom",
          path: ["entries", index, "id"],
          message: "Intelligence activity IDs must be unique.",
        });
      }
      ids.add(entry.id);
    });
  });

const PresentationDependencyExplorerBlockSchema = z
  .object({
    kind: z.literal("dependency_explorer"),
    title: z.string().trim().min(1).max(160),
    nodes: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(64),
            title: z.string().trim().min(1).max(160),
            type: z.enum(["decision", "task", "milestone"]),
          })
          .strict()
      )
      .min(2)
      .max(30),
    dependencies: z
      .array(
        z
          .object({
            prerequisiteId: z.string().trim().min(1).max(64),
            dependentId: z.string().trim().min(1).max(64),
            reason: z.string().trim().min(1).max(300).optional(),
          })
          .strict()
      )
      .min(1)
      .max(60),
  })
  .strict()
  .superRefine((block, context) => {
    const nodeIds = new Set<string>();
    block.nodes.forEach((node, index) => {
      if (nodeIds.has(node.id)) {
        context.addIssue({
          code: "custom",
          path: ["nodes", index, "id"],
          message: "Dependency explorer node IDs must be unique.",
        });
      }
      nodeIds.add(node.id);
    });

    const edgeKeys = new Set<string>();
    const dependentsByPrerequisite = new Map<string, string[]>();
    block.dependencies.forEach((dependency, index) => {
      const { prerequisiteId, dependentId } = dependency;
      if (!nodeIds.has(prerequisiteId)) {
        context.addIssue({
          code: "custom",
          path: ["dependencies", index, "prerequisiteId"],
          message: "Dependency prerequisite must reference a declared node.",
        });
      }
      if (!nodeIds.has(dependentId)) {
        context.addIssue({
          code: "custom",
          path: ["dependencies", index, "dependentId"],
          message: "Dependency dependent must reference a declared node.",
        });
      }
      if (prerequisiteId === dependentId) {
        context.addIssue({
          code: "custom",
          path: ["dependencies", index],
          message: "A node cannot depend on itself.",
        });
      }
      const edgeKey = `${prerequisiteId}\u0000${dependentId}`;
      if (edgeKeys.has(edgeKey)) {
        context.addIssue({
          code: "custom",
          path: ["dependencies", index],
          message: "Dependency links must be unique.",
        });
      }
      edgeKeys.add(edgeKey);
      dependentsByPrerequisite.set(prerequisiteId, [
        ...(dependentsByPrerequisite.get(prerequisiteId) ?? []),
        dependentId,
      ]);
    });

    const visiting = new Set<string>();
    const visited = new Set<string>();
    let hasCycle = false;
    const visit = (nodeId: string) => {
      if (visiting.has(nodeId)) {
        hasCycle = true;
        return;
      }
      if (visited.has(nodeId)) return;
      visiting.add(nodeId);
      for (const dependentId of dependentsByPrerequisite.get(nodeId) ?? []) visit(dependentId);
      visiting.delete(nodeId);
      visited.add(nodeId);
    };
    for (const nodeId of nodeIds) visit(nodeId);
    if (hasCycle) {
      context.addIssue({
        code: "custom",
        path: ["dependencies"],
        message: "Dependency links cannot form a cycle.",
      });
    }
  });

const PresentationConstraintTrackerBlockSchema = z
  .object({
    kind: z.literal("constraint_tracker"),
    title: z.string().trim().min(1).max(160),
    constraints: z
      .array(
        z.discriminatedUnion("type", [
          z
            .object({
              id: z.string().trim().min(1).max(64),
              title: z.string().trim().min(1).max(160),
              type: z.literal("budget"),
              plannedAmount: finiteNumber.min(0).max(1_000_000_000_000),
              maximumAmount: finiteNumber.min(0).max(1_000_000_000_000),
              currency: z.string().trim().min(1).max(12),
              basis: z.string().trim().min(1).max(300).optional(),
            })
            .strict(),
          z
            .object({
              id: z.string().trim().min(1).max(64),
              title: z.string().trim().min(1).max(160),
              type: z.literal("deadline"),
              plannedFinish: isoCalendarDate,
              deadline: isoCalendarDate,
              basis: z.string().trim().min(1).max(300).optional(),
            })
            .strict(),
          z
            .object({
              id: z.string().trim().min(1).max(64),
              title: z.string().trim().min(1).max(160),
              type: z.literal("qualitative"),
              status: z.enum(["met", "at_risk", "unmet", "unknown"]),
              basis: z.string().trim().min(1).max(300),
            })
            .strict(),
        ])
      )
      .min(1)
      .max(12),
  })
  .strict()
  .superRefine((block, context) => {
    const ids = new Set<string>();
    block.constraints.forEach((constraint, index) => {
      if (ids.has(constraint.id)) {
        context.addIssue({
          code: "custom",
          path: ["constraints", index, "id"],
          message: "Constraint IDs must be unique.",
        });
      }
      ids.add(constraint.id);
    });
  });

const PresentationStakeholderImpactBlockSchema = z
  .object({
    kind: z.literal("stakeholder_impact"),
    title: z.string().trim().min(1).max(160),
    stakeholders: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(64),
            name: z.string().trim().min(1).max(120),
            team: z.string().trim().min(1).max(120).optional(),
            role: z.string().trim().min(1).max(120).optional(),
          })
          .strict()
      )
      .min(1)
      .max(16),
    impacts: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(64),
            stakeholderId: z.string().trim().min(1).max(64),
            decision: z.string().trim().min(1).max(200),
            impact: z.string().trim().min(1).max(400),
            basis: z.string().trim().min(1).max(300).optional(),
          })
          .strict()
      )
      .min(1)
      .max(32),
  })
  .strict()
  .superRefine((block, context) => {
    const stakeholderIds = new Set<string>();
    block.stakeholders.forEach((stakeholder, index) => {
      if (stakeholderIds.has(stakeholder.id)) {
        context.addIssue({
          code: "custom",
          path: ["stakeholders", index, "id"],
          message: "Stakeholder IDs must be unique.",
        });
      }
      stakeholderIds.add(stakeholder.id);
    });
    const impactIds = new Set<string>();
    block.impacts.forEach((impact, index) => {
      if (impactIds.has(impact.id)) {
        context.addIssue({
          code: "custom",
          path: ["impacts", index, "id"],
          message: "Impact IDs must be unique.",
        });
      }
      impactIds.add(impact.id);
      if (!stakeholderIds.has(impact.stakeholderId)) {
        context.addIssue({
          code: "custom",
          path: ["impacts", index, "stakeholderId"],
          message: "Impact must reference a declared stakeholder.",
        });
      }
    });
  });

const PresentationPlanConsistencyBlockSchema = z
  .object({
    kind: z.literal("plan_consistency"),
    title: z.string().trim().min(1).max(160),
    checks: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(64),
            dimension: z.enum([
              "recommendation",
              "budget",
              "timeline",
              "constraints",
              "dependencies",
            ]),
            result: z.enum(["aligned", "conflict", "not_assessed"]),
            facts: z
              .array(
                z
                  .object({
                    label: z.string().trim().min(1).max(120),
                    value: z.string().trim().min(1).max(200),
                    basis: z.string().trim().min(1).max(240).optional(),
                  })
                  .strict()
              )
              .max(5),
            explanation: z.string().trim().min(1).max(400),
          })
          .strict()
      )
      .min(1)
      .max(12),
  })
  .strict()
  .superRefine((block, context) => {
    const ids = new Set<string>();
    block.checks.forEach((check, index) => {
      if (ids.has(check.id)) {
        context.addIssue({
          code: "custom",
          path: ["checks", index, "id"],
          message: "Consistency check IDs must be unique.",
        });
      }
      ids.add(check.id);
      if (check.result !== "not_assessed" && check.facts.length < 2) {
        context.addIssue({
          code: "custom",
          path: ["checks", index, "facts"],
          message: "Compared checks need at least two explicit facts.",
        });
      }
    });
  });

const PresentationDecisionBriefBlockSchema = z
  .object({
    kind: z.literal("decision_brief"),
    title: z.string().trim().min(1).max(160),
    recommendation: z.string().trim().min(1).max(500),
    options: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(64),
            title: z.string().trim().min(1).max(120),
            summary: z.string().trim().min(1).max(300),
            tradeoffs: z.array(z.string().trim().min(1).max(200)).min(1).max(4),
          })
          .strict()
      )
      .min(2)
      .max(4),
    evidenceStatus: z.enum(["provided", "none_supplied"]),
    evidence: z
      .array(
        z
          .object({
            statement: z.string().trim().min(1).max(300),
            source: z.string().trim().min(1).max(200),
            support: z.enum(["strong", "moderate", "limited"]),
          })
          .strict()
      )
      .max(8),
    questionsStatus: z.enum(["provided", "none_supplied"]),
    openQuestions: z.array(z.string().trim().min(1).max(240)).max(6),
    nextStep: z.string().trim().min(1).max(300),
  })
  .strict()
  .superRefine((block, context) => {
    const ids = new Set<string>();
    block.options.forEach((option, index) => {
      if (ids.has(option.id)) {
        context.addIssue({
          code: "custom",
          path: ["options", index, "id"],
          message: "Decision brief option IDs must be unique.",
        });
      }
      ids.add(option.id);
    });
    if ((block.evidenceStatus === "provided") !== block.evidence.length > 0) {
      context.addIssue({
        code: "custom",
        path: ["evidenceStatus"],
        message: "Evidence status must match the supplied evidence list.",
      });
    }
    if ((block.questionsStatus === "provided") !== block.openQuestions.length > 0) {
      context.addIssue({
        code: "custom",
        path: ["questionsStatus"],
        message: "Question status must match the open question list.",
      });
    }
  });

const PresentationRiskScenarioBlockSchema = z
  .object({
    kind: z.literal("risk_scenario"),
    title: z.string().trim().min(1).max(160),
    risk: z
      .object({
        title: z.string().trim().min(1).max(160),
        basis: z.string().trim().min(1).max(300),
        likelihood: z.enum(["low", "medium", "high"]).optional(),
      })
      .strict(),
    baseline: z
      .object({
        budget: z
          .object({
            amount: finiteNumber.min(0).max(1_000_000_000_000),
            currency: z.string().trim().min(1).max(12),
          })
          .strict()
          .optional(),
        finishDate: isoCalendarDate.optional(),
        outcome: z.string().trim().min(1).max(300).optional(),
      })
      .strict()
      .optional(),
    scenarios: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(64),
            title: z.string().trim().min(1).max(120),
            budgetDelta: finiteNumber.min(-1_000_000_000_000).max(1_000_000_000_000).optional(),
            delayCalendarDays: z.number().int().min(0).max(36_500).optional(),
            outcome: z.string().trim().min(1).max(300).optional(),
            assumptions: z.array(z.string().trim().min(1).max(240)).max(5).optional(),
          })
          .strict()
      )
      .min(1)
      .max(4),
  })
  .strict()
  .superRefine((block, context) => {
    if (
      block.baseline &&
      !block.baseline.budget &&
      !block.baseline.finishDate &&
      !block.baseline.outcome
    ) {
      context.addIssue({
        code: "custom",
        path: ["baseline"],
        message: "A baseline must declare at least one budget, finish date, or outcome.",
      });
    }
    const ids = new Set<string>();
    block.scenarios.forEach((scenario, index) => {
      if (ids.has(scenario.id)) {
        context.addIssue({
          code: "custom",
          path: ["scenarios", index, "id"],
          message: "Risk scenario IDs must be unique.",
        });
      }
      ids.add(scenario.id);
      if (
        scenario.budgetDelta === undefined &&
        scenario.delayCalendarDays === undefined &&
        !scenario.outcome
      ) {
        context.addIssue({
          code: "custom",
          path: ["scenarios", index],
          message: "A risk scenario must declare a budget, timing, or outcome impact.",
        });
      }
    });
  });

export const CompositePresentationBlockSchema = z.discriminatedUnion("kind", [
  PresentationTextBlockSchema,
  PresentationCalloutBlockSchema,
  PresentationStepsBlockSchema,
  PresentationPlanBlockSchema,
  PresentationComparisonBlockSchema,
  PresentationDiagramBlockSchema,
  z.object({ kind: z.literal("chart"), chart: ChartVisualPayloadSchema }),
  PresentationQuestionnaireBlockSchema,
  PresentationDecisionGuideBlockSchema,
  PresentationProjectHealthBlockSchema,
  PresentationAssumptionTestBlockSchema,
  PresentationIntelligenceActivityBlockSchema,
  PresentationDependencyExplorerBlockSchema,
  PresentationRiskScenarioBlockSchema,
  PresentationConstraintTrackerBlockSchema,
  PresentationStakeholderImpactBlockSchema,
  PresentationPlanConsistencyBlockSchema,
  PresentationDecisionBriefBlockSchema,
]);

export const CompositePresentationPayloadSchema = z.object({
  type: z.literal("composite"),
  title: nonEmptyText,
  subtitle: z.string().trim().max(500).optional(),
  blocks: z.array(CompositePresentationBlockSchema).min(1).max(12),
});

export const RippleCalculatorPayloadSchema = z
  .object({
    type: z.literal("ripple_calculator"),
    title: nonEmptyText,
    summary: z.string().trim().max(500).optional(),
    assumptions: z.array(z.string().trim().min(1).max(300)).min(1).max(8).optional(),
    scenarioComparison: z.literal("budget").optional(),
    expression: z.string().trim().min(1).max(200),
    resultLabel: nonEmptyText,
    inputs: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/),
            label: nonEmptyText,
            initialValue: finiteNumber,
            min: finiteNumber,
            max: finiteNumber,
            step: finiteNumber.positive().optional(),
            control: z.enum(["number", "slider"]).optional(),
          })
          .strict()
      )
      .min(1)
      .max(4),
  })
  .strict()
  .superRefine((tool, context) => {
    const ids = new Set<string>();
    tool.inputs.forEach((input, index) => {
      if (ids.has(input.id)) {
        context.addIssue({
          code: "custom",
          path: ["inputs", index, "id"],
          message: "Input IDs must be unique.",
        });
      }
      ids.add(input.id);
      if (
        input.min >= input.max ||
        input.initialValue < input.min ||
        input.initialValue > input.max
      ) {
        context.addIssue({
          code: "custom",
          path: ["inputs", index],
          message: "Input bounds must contain the initial value and have a positive range.",
        });
      }
    });
  });

export const MermaidPayloadSchema = z.object({
  type: z.literal("mermaid"),
  title: z.string().max(500).optional(),
  chart: z.string().trim().min(1).max(100_000),
});

export const WidgetSandboxPayloadSchema = z.object({
  type: z.literal("widget"),
  title: nonEmptyText,
  subtitle: z.string().trim().max(500).optional(),
  initialHeight: z.number().finite().min(120).max(1600).optional(),
  provenance: z.enum(["tool", "calc", "sample", "interactive"]).optional(),
  css: z.string().max(40_000).optional(),
  html: z.string().trim().min(1).max(120_000),
  js: z.string().max(80_000).optional(),
  datasets: z.record(z.string(), z.unknown()).optional(),
});
