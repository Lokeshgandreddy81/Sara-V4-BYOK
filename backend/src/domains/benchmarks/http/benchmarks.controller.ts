import type { Request, Response } from "express";
import { MODEL_ID } from "../../../platform/config/index.js";

export function getBenchmarkOverview(_req: Request, res: Response): void {
  res.json({
    activeModel: MODEL_ID,
    defaultModel: MODEL_ID,
    benchmarkDimensions: [
      "swe_bench_verified",
      "gpqa_diamond",
      "mmlu_pro",
      "math_500",
      "humanitys_last_exam",
      "briefcase_v1_1",
      "terminal_bench_4_1",
      "omniscience_accuracy",
      "output_speed_tps",
      "cost_per_m_tokens",
    ],
  });
}
