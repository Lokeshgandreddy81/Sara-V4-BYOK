/**
 * Live golden eval for adaptive Intelligent UI format selection. Opt-in; calls a real provider.
 *
 *   IUI_GOLDEN_EVAL_CONFIRM=I_UNDERSTAND_THIS_MAY_COST \
 *   BYOK_LIVE_PROVIDER=anthropic BYOK_LIVE_MODEL_ID=<catalog id> BYOK_LIVE_API_KEY=... \
 *   [IUI_GOLDEN_EVAL_CASE=<id or category>] [IUI_GOLDEN_EVAL_RESULTS_FILE=path.jsonl] \
 *   [INTELLIGENT_UI_PROMPT_MODE=full]   # compare against the default progressive mode \
 *   npm run eval:intelligent-ui:live
 */
import { appendFile, chmod } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { MODEL_REGISTRY, PROVIDER_IDS, type ProviderId } from "@charan-interiors/contracts";
import { processChat } from "../src/domains/chat/application/chat.service.js";
import type { PresentationOutcome } from "../src/domains/chat/application/presentationDelivery.js";
import { logger } from "../src/platform/observability/logger.js";
import {
  GOLDEN_CASES,
  scoreGoldenCase,
  summarizeGolden,
  type GoldenScorecard,
} from "./intelligentUiGoldenCore.js";

const CONFIRMATION = "I_UNDERSTAND_THIS_MAY_COST";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function readConfig() {
  if (process.env["IUI_GOLDEN_EVAL_CONFIRM"] !== CONFIRMATION) {
    throw new Error(
      `Live Intelligent UI eval is opt-in.\nSet IUI_GOLDEN_EVAL_CONFIRM=${CONFIRMATION}, BYOK_LIVE_PROVIDER, BYOK_LIVE_MODEL_ID, and BYOK_LIVE_API_KEY to run.`
    );
  }
  const provider = required("BYOK_LIVE_PROVIDER") as ProviderId;
  if (!PROVIDER_IDS.includes(provider)) throw new Error(`Unsupported provider '${provider}'.`);
  const modelId = required("BYOK_LIVE_MODEL_ID");
  const meta = MODEL_REGISTRY[modelId];
  if (!meta || !meta.isChatModel) throw new Error(`'${modelId}' is not a catalog chat model.`);
  const customModel = modelId === "custom-model" ? required("BYOK_LIVE_CUSTOM_MODEL") : undefined;
  if (modelId !== "custom-model" && meta.provider !== provider) {
    throw new Error("BYOK_LIVE_PROVIDER does not match BYOK_LIVE_MODEL_ID.");
  }
  return {
    provider,
    modelId,
    customModel,
    apiKey: required("BYOK_LIVE_API_KEY"),
    baseUrl: process.env["BYOK_LIVE_BASE_URL"]?.trim() || undefined,
    filter: process.env["IUI_GOLDEN_EVAL_CASE"]?.trim() || undefined,
    resultsFile: process.env["IUI_GOLDEN_EVAL_RESULTS_FILE"]?.trim() || undefined,
  };
}

type LoggedOutcome = PresentationOutcome & { promptMode?: string };

/** Captures the `intelligent_ui_presentation` outcome the chat service logs for each turn. */
function captureOutcomes(): { take: () => LoggedOutcome | undefined } {
  let last: LoggedOutcome | undefined;
  const original = logger.info.bind(logger) as (...args: unknown[]) => void;
  (logger as unknown as { info: (...args: unknown[]) => void }).info = (...args: unknown[]) => {
    const first = args[0] as { event?: unknown } | undefined;
    if (first && typeof first === "object" && first.event === "intelligent_ui_presentation") {
      last = first as unknown as LoggedOutcome;
    }
    original(...args);
  };
  return {
    take: () => {
      const value = last;
      last = undefined;
      return value;
    },
  };
}

async function main(): Promise<void> {
  let config: ReturnType<typeof readConfig>;
  try {
    config = readConfig();
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 2;
    return;
  }
  const cases = config.filter
    ? GOLDEN_CASES.filter((c) => c.id === config.filter || c.category === config.filter)
    : GOLDEN_CASES;
  if (cases.length === 0) {
    process.stderr.write(`No golden case matched '${config.filter}'.\n`);
    process.exitCode = 2;
    return;
  }

  const outcomes = captureOutcomes();
  const cards: GoldenScorecard[] = [];
  const promptModes = new Set<string>();
  for (const goldenCase of cases) {
    const startedAt = Date.now();
    let content = "";
    try {
      const result = await processChat(
        {
          model: config.modelId,
          ...(config.customModel ? { customModel: config.customModel } : {}),
          ...(config.modelId === "custom-model" ? { customProvider: config.provider } : {}),
          conversationId: `eval-iui-${goldenCase.id}-${randomUUID().slice(0, 8)}`,
          messages: [{ role: "user", content: goldenCase.prompt }],
        },
        {
          injectedApiKey: config.apiKey,
          ...(config.baseUrl ? { injectedBaseUrl: config.baseUrl } : {}),
          budgetMs: 180_000,
        }
      );
      content = result.content;
    } catch (err) {
      process.stderr.write(
        `${goldenCase.id}: request failed (${err instanceof Error ? err.name : "error"})\n`
      );
    }
    const outcome = outcomes.take();
    const promptMode = outcome?.promptMode ?? "unknown";
    promptModes.add(promptMode);
    const card = scoreGoldenCase({
      goldenCase,
      finalContent: content,
      outcome,
      latencyMs: Date.now() - startedAt,
    });
    cards.push(card);
    const line = `${JSON.stringify({ checkedAt: new Date().toISOString(), provider: config.provider, modelId: config.modelId, promptMode, ...card })}\n`;
    process.stdout.write(line);
    if (config.resultsFile) {
      await appendFile(config.resultsFile, line, { encoding: "utf8", mode: 0o600 });
      await chmod(config.resultsFile, 0o600);
    }
  }

  const summary = summarizeGolden(cards);
  const summaryLine = `${JSON.stringify({ summary: true, provider: config.provider, modelId: config.modelId, promptModes: [...promptModes], ...summary })}\n`;
  process.stdout.write(summaryLine);
  if (config.resultsFile) await appendFile(config.resultsFile, summaryLine, "utf8");
}

await main();
