import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { introducesTeachingPlan } from "../../state/teachingPracticeMessage";
import { orderPlanNodes, TeachingPlanCard } from "./TeachingPlanCard";

const plan = {
  nodes: [
    { id: "backprop", title: "Backpropagation" },
    { id: "derivative", title: "Derivatives" },
    { id: "chain-rule", title: "Chain rule" },
  ],
  edges: [
    { from: "derivative", to: "chain-rule" },
    { from: "chain-rule", to: "backprop" },
  ],
};

describe("TeachingPlanCard", () => {
  it("orders prerequisites before what builds on them", () => {
    assert.deepEqual(
      orderPlanNodes(plan).map((node) => node.id),
      ["derivative", "chain-rule", "backprop"]
    );
  });

  it("calls only one step the next one", () => {
    const html = renderToStaticMarkup(React.createElement(TeachingPlanCard, { plan }));
    assert.deepEqual(
      [...html.matchAll(/data-status="(\w+)"/g)].map((match) => match[1]),
      ["next", "later", "later"]
    );
  });

  it("marks covered, current and next steps", () => {
    const html = renderToStaticMarkup(
      React.createElement(TeachingPlanCard, {
        plan,
        visitedNodeIds: ["derivative", "chain-rule"],
        currentNodeId: "chain-rule",
      })
    );
    assert.match(html, /data-node-id="derivative" data-status="done"/);
    assert.match(html, /data-node-id="chain-rule" data-status="current"/);
    assert.match(html, /data-node-id="backprop" data-status="next"/);
    assert.match(html, /Builds on Chain rule/);
    assert.match(html, /2\/3/);
  });

  it("shows the plan only on the reply that made or changed it", () => {
    const teaching = (withPlan: typeof plan | undefined) => ({
      mode: "teaching" as const,
      ...(withPlan ? { plan: withPlan } : {}),
    });
    const messages = [
      {
        id: "a1",
        role: "assistant" as const,
        content: "probe",
        teachingPractice: teaching(undefined),
      },
      { id: "a2", role: "assistant" as const, content: "plan", teachingPractice: teaching(plan) },
      { id: "u1", role: "user" as const, content: "ok" },
      { id: "a3", role: "assistant" as const, content: "quiz", teachingPractice: teaching(plan) },
    ];
    assert.equal(introducesTeachingPlan(messages, 0), false);
    assert.equal(introducesTeachingPlan(messages, 1), true);
    assert.equal(introducesTeachingPlan(messages, 3), false);
  });
});
