import React from "react";
import { createRoot } from "react-dom/client";
import type { ChartVisualPayload } from "@charan-interiors/contracts";
import { ChartVisualRenderer } from "./ChartVisualRenderer";
import { initializeColorTheme } from "../../../../app/theme/colorTheme";
import "../../../../index.css";

initializeColorTheme();

// Existing visual-pipeline chart fixture, isolated here so narrow-screen checks
// exercise the chart rather than unrelated diagrams on the shared preview page.
const latencyChart: ChartVisualPayload = {
  type: "chart",
  chartType: "bar",
  title: "Measured Median Latency (ms)",
  xAxisLabels: ["Redis Hit", "Postgres Miss"],
  series: [{ label: "Latency (ms)", values: [2, 48] }],
};

// Existing multi-series single-point pie fixture from the contracts visual tests.
const atmosphereChart: ChartVisualPayload = {
  type: "chart",
  chartType: "pie",
  title: "Dry Air",
  xAxisLabels: ["N2", "O2"],
  series: [
    { label: "N2", values: [78] },
    { label: "O2", values: [22] },
  ],
};

const ChartReadabilityPreview: React.FC = () => (
  <main className="mx-auto w-full max-w-3xl bg-white px-4 py-6 text-neutral-900">
    <header className="mb-6 border-b border-neutral-200 pb-4">
      <h1 className="font-serif text-2xl font-normal tracking-tight text-neutral-950">
        Chart Readability Verification
      </h1>
      <p className="mt-1 text-sm leading-6 text-neutral-600">
        Isolated charts for accessible descriptions, validated data tables, keyboard focus, and
        375px presentation.
      </p>
    </header>

    <section
      data-testid="chart-bar-latency"
      aria-label="Latency bar chart fixture"
      className="mb-8"
    >
      <ChartVisualRenderer data={latencyChart} />
    </section>

    <section
      data-testid="chart-pie-atmosphere"
      aria-label="Atmosphere pie chart fixture"
      className="mb-8"
    >
      <ChartVisualRenderer data={atmosphereChart} />
    </section>
  </main>
);

const root = createRoot(document.getElementById("root")!);
root.render(<ChartReadabilityPreview />);
