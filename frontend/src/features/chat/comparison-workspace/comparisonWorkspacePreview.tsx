import React from "react";
import { createRoot } from "react-dom/client";
import type { ComparisonTablePayload } from "@charan-interiors/contracts";
import { IntelligentUiDispatcher } from "../components/intelligent-ui/IntelligentUiDispatcher.js";
import { initializeColorTheme } from "../../../app/theme/colorTheme.js";
import "../../../index.css";

initializeColorTheme();

const payload: ComparisonTablePayload = {
  type: "comparison_table",
  title: "Course choice",
  columns: [
    { key: "price", header: "Price" },
    { key: "quality", header: "Quality" },
  ],
  rows: [
    { criterion: "Alpha", price: 20, quality: "High" },
    { criterion: "Beta", price: 30, quality: "Excellent" },
  ],
  criteria: [
    { id: "price", name: "Price", weight: 5, direction: "lower", unit: "USD" },
    { id: "quality", name: "Quality", weight: 1, direction: "higher" },
  ],
  cells: [
    { optionId: "Alpha", criterionId: "price", value: 20, score: 8, evidenceIds: ["sheet"] },
    { optionId: "Alpha", criterionId: "quality", value: "High", score: 4 },
    { optionId: "Beta", criterionId: "price", value: 30, score: 5 },
    { optionId: "Beta", criterionId: "quality", value: "Excellent", score: 9 },
  ],
  evidence: [
    {
      id: "sheet",
      claim: "Alpha costs 20 USD.",
      source: "Supplied course sheet",
      confidence: "high",
    },
  ],
  recommendation: {
    optionId: "Alpha",
    rationale: "The supplied course sheet supports its lower price; quality still needs a source.",
  },
};

const root = createRoot(document.getElementById("root")!);
root.render(
  <main className="mx-auto max-w-4xl px-4 py-6">
    <IntelligentUiDispatcher payload={payload} />
  </main>
);
