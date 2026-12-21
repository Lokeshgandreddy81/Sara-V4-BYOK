import test from "node:test";
import assert from "node:assert/strict";
import { resolveIntelligentUi } from "./intelligentUiResolution.js";
import { classifyVisualFence, validateVisualResponse } from "./visualValidation.js";

test("sara-ui:widget fence classifies, resolves, and passes validateVisualResponse on first pass", () => {
  const widgetJson = JSON.stringify({
    type: "widget",
    title: "Double Pendulum Simulator",
    subtitle: "Adjust gravity and damping live",
    initialHeight: 360,
    provenance: "calc",
    css: ".box { color: var(--text-strong); }",
    html: '<div class="box"><canvas id="c" width="400" height="240"></canvas></div>',
    js: 'const el = document.getElementById("c"); if (el) el.dataset.ready = "1";',
  });
  const response = `Here is your interactive simulator:\n\n\`\`\`sara-ui:widget\n${widgetJson}\n\`\`\``;

  const classified = classifyVisualFence("sara-ui:widget", widgetJson, true);
  assert.equal(classified.kind, "intelligent-ui");
  if (classified.kind === "intelligent-ui") {
    assert.equal(classified.fenceType, "widget");
    const resolved = resolveIntelligentUi(classified.payload, classified.fenceType);
    assert.equal(resolved.status, "ready");
    if (resolved.status === "ready") {
      assert.equal(resolved.type, "widget");
    }
  }

  const validated = validateVisualResponse(
    "Build an interactive simulation of a double pendulum",
    response
  );
  assert.equal(validated.status, "valid");
  assert.deepEqual(validated.validVisualTypes, ["widget"]);
  assert.equal(validated.issues.length, 0);
});

test("invalid widget payload without html fails validation cleanly", () => {
  const resolved = resolveIntelligentUi({ type: "widget", title: "Empty" }, "widget");
  assert.equal(resolved.status, "invalid");
});

test("normalizeChart auto-coerces formatted currency and percentage strings into finite numbers", () => {
  const resolved = resolveIntelligentUi(
    {
      type: "chart",
      chartType: "bar",
      title: "Quarterly Revenue & Margin",
      xAxisLabels: ["Q1", "Q2", "Q3", "Q4"],
      series: [
        { label: "Revenue", values: ["$1,250", "$1,850", "$2,400", "$3,100"] },
        { label: "Growth", values: ["+12.5%", "18%", "+24.2%", "-4.5%"] },
      ],
    },
    "chart"
  );

  assert.equal(resolved.status, "ready");
  if (resolved.status === "ready" && resolved.payload.type === "chart") {
    assert.deepEqual(resolved.payload.series[0]?.values, [1250, 1850, 2400, 3100]);
    assert.deepEqual(resolved.payload.series[1]?.values, [12.5, 18, 24.2, -4.5]);
  }
});
