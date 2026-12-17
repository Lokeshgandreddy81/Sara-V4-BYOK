import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";
import { getBenchmarkOverview } from "./benchmarks.controller.js";
import { MODEL_ID } from "../../../platform/config/index.js";

function mockRes() {
  let statusCode = 200;
  let responseBody: Record<string, unknown> = {};

  const res: Partial<Response> = {
    status(code: number) {
      statusCode = code;
      return res as Response;
    },
    json(body: unknown) {
      responseBody = body as Record<string, unknown>;
      return res as Response;
    },
  };

  return {
    res: res as Response,
    getStatus: () => statusCode,
    getBody: () => responseBody,
  };
}

test("getBenchmarkOverview: returns active model, API configuration status, and benchmark dimensions", () => {
  const { res, getStatus, getBody } = mockRes();

  getBenchmarkOverview({} as Request, res);

  assert.equal(getStatus(), 200);
  const body = getBody();

  assert.equal(body["activeModel"], MODEL_ID);
  assert.equal(body["defaultModel"], MODEL_ID);
  // Sara is strictly BYOK, so the overview never reports a server-owned provider key.
  assert.equal("apiKeyConfigured" in body, false);

  const dimensions = body["benchmarkDimensions"] as string[];
  assert.ok(Array.isArray(dimensions));
  assert.equal(dimensions.length, 10);

  // Validate the 10 Artificial Analysis calibrated benchmark dimensions
  const expectedDimensions = [
    "swe_bench_verified",
    "gpqa_diamond",
    "mmlu_pro",
    "math_500",
    "humanitys_last_exam",
    "briefcase_v1_1",
    "terminal_bench_4_0",
    "omniscience_accuracy",
    "output_speed_tps",
    "cost_per_m_tokens",
  ];

  for (const dim of expectedDimensions) {
    assert.ok(dimensions.includes(dim), `Expected benchmark dimensions to include ${dim}`);
  }
});
