import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRoutedIntelligentUiGuidance,
  classifyByokModelTier,
  routeIntelligentUiPresentation,
} from "./intelligentUiRouter.js";

test("classifies frontier, mid, and small BYOK models accurately", () => {
  assert.equal(classifyByokModelTier("claude-opus-4-6"), "frontier");
  assert.equal(classifyByokModelTier("gpt-5"), "frontier");
  assert.equal(classifyByokModelTier("gemini-2.5-pro"), "frontier");
  assert.equal(classifyByokModelTier("custom-model", "qwen3-14b-instruct"), "small");
  assert.equal(classifyByokModelTier("custom-model", "llama-3.2-8b"), "small");
  assert.equal(classifyByokModelTier("gemini-2.5-flash-lite"), "mid");
  assert.equal(classifyByokModelTier("gpt-4o-mini"), "mid");
});

test("routes Flash-Lite to Tier 2 widget for explicit interactive explainer prompts", () => {
  const decision = routeIntelligentUiPresentation({
    userMessage:
      "Build an interactive visual explainer of how a Bloom filter works with sliders and bit array",
    modelId: "gemini-2.5-flash-lite",
  });
  assert.equal(decision.modelTier, "mid");
  assert.equal(decision.tier, 2);
  assert.equal(decision.surface, "widget");
  assert.equal(decision.downgradedFromTier2, undefined);
});

test("bypasses UI overhead (Tier 0 prose) for greetings, text-only, and pure code/debug prompts", () => {
  const greeting = routeIntelligentUiPresentation({
    userMessage: "Hey!",
    modelId: "claude-sonnet-4-6",
  });
  assert.equal(greeting.tier, 0);
  assert.equal(greeting.surface, "prose");
  assert.equal(buildRoutedIntelligentUiGuidance(greeting), null);

  const codeDebug = routeIntelligentUiPresentation({
    userMessage: "Fix this TypeError in my TypeScript function and write a unit test",
    modelId: "gpt-5",
  });
  assert.equal(codeDebug.tier, 0);
  assert.equal(codeDebug.surface, "prose");
  assert.equal(buildRoutedIntelligentUiGuidance(codeDebug), null);

  const explicitTextOnly = routeIntelligentUiPresentation({
    userMessage: "Compare Redis vs Postgres in plain text only, no chart",
    modelId: "gpt-5",
  });
  assert.equal(explicitTextOnly.tier, 0);
  assert.equal(explicitTextOnly.surface, "prose");
});

test("routes quantitative chart, comparison, calculator, and diagram prompts to Tier 1", () => {
  const chart = routeIntelligentUiPresentation({
    userMessage: "Create a bar graph of Q1-Q4 revenue: 120, 180, 240, 310",
    modelId: "gpt-4o-mini",
  });
  assert.equal(chart.tier, 1);
  assert.equal(chart.surface, "chart");
  const chartGuidance = buildRoutedIntelligentUiGuidance(chart);
  assert.ok(chartGuidance?.includes("sara-ui:chart"));
  assert.ok(chartGuidance?.includes("--sara-chart-1..8"));

  const comparison = routeIntelligentUiPresentation({
    userMessage: "Compare PostgreSQL vs DynamoDB vs MongoDB in a comparison table",
    modelId: "claude-sonnet-4-6",
  });
  assert.equal(comparison.tier, 1);
  assert.equal(comparison.surface, "comparison");

  const calculator = routeIntelligentUiPresentation({
    userMessage: "Build an interactive compound interest calculator with sliders",
    modelId: "claude-sonnet-4-6",
  });
  assert.equal(calculator.tier, 2);
  assert.equal(calculator.surface, "widget");

  const diagram = routeIntelligentUiPresentation({
    userMessage: "Draw an architecture diagram for a multi-tenant event bus",
    modelId: "claude-sonnet-4-6",
  });
  assert.equal(diagram.tier, 1);
  assert.equal(diagram.surface, "diagram");
  assert.ok(buildRoutedIntelligentUiGuidance(diagram)?.includes("```mermaid"));
  assert.ok(!buildRoutedIntelligentUiGuidance(diagram)?.includes("sara-ui:composite"));
});

test("routes bespoke interactive simulations to Tier 2 on frontier/mid models and downgrades on small BYOK models", () => {
  const frontierWidget = routeIntelligentUiPresentation({
    userMessage: "Build an interactive simulation of a double pendulum with live controls",
    modelId: "claude-opus-4-6",
  });
  assert.equal(frontierWidget.tier, 2);
  assert.equal(frontierWidget.surface, "widget");
  assert.equal(frontierWidget.downgradedFromTier2, undefined);
  const widgetGuidance = buildRoutedIntelligentUiGuidance(frontierWidget);
  assert.ok(widgetGuidance?.includes("sara-ui:widget"));
  assert.ok(widgetGuidance?.includes("window.SaraWidget?.sendFollowUp"));

  const smallWidget = routeIntelligentUiPresentation({
    userMessage: "Build an interactive simulation of a double pendulum with live controls",
    modelId: "custom-model",
    customModel: "qwen3-14b",
  });
  assert.equal(smallWidget.tier, 0);
  assert.equal(smallWidget.surface, "prose");
  assert.equal(smallWidget.downgradedFromTier2, true);
});
