import { isPlainRecord } from "../application/swarmToolTurnAdapter.js";

type JsonRecord = Record<string, unknown>;

/**
 * Offline stand-ins for OpenAI's Responses API, for tests and benchmarks whose subject is the
 * orchestration rather than the wire format: they describe a model's reply once, as a Chat
 * Completions message, and these translate it. The wire format itself is covered in
 * `openAiResponsesSwarmToolAdapter.test.ts`.
 */

/** A Responses request body, as the Chat Completions body that asks the same thing. */
export function chatBodyFromResponsesBody(body: JsonRecord): JsonRecord {
  const input = Array.isArray(body["input"]) ? body["input"].filter(isPlainRecord) : [];
  const tools = Array.isArray(body["tools"]) ? body["tools"].filter(isPlainRecord) : [];
  return {
    ...body,
    messages: [
      { role: "system", content: body["instructions"] },
      ...input.map((item) => {
        if (item["type"] === "function_call") {
          const { name, arguments: args } = item;
          return {
            role: "assistant",
            content: null,
            tool_calls: [
              { id: item["call_id"], type: "function", function: { name, arguments: args } },
            ],
          };
        }
        if (item["type"] === "function_call_output") {
          return { role: "tool", tool_call_id: item["call_id"], content: item["output"] };
        }
        return { role: item["role"] ?? "assistant", content: chatContent(item["content"]) };
      }),
    ],
    ...(tools.length
      ? { tools: tools.map(({ type, ...definition }) => ({ type, function: definition })) }
      : {}),
  };
}

function chatContent(content: unknown): unknown {
  if (!Array.isArray(content)) return content;
  return content
    .filter(isPlainRecord)
    .map((part) =>
      part["type"] === "input_image"
        ? { type: "image_url", image_url: { url: part["image_url"] } }
        : { type: "text", text: part["text"] }
    );
}

/** A Chat Completions reply, as the Responses API would have returned it. */
export function responsesJsonFromChatJson(chat: JsonRecord): JsonRecord {
  const choice = Array.isArray(chat["choices"]) ? chat["choices"][0] : undefined;
  const message =
    isPlainRecord(choice) && isPlainRecord(choice["message"]) ? choice["message"] : {};
  const calls = Array.isArray(message["tool_calls"])
    ? message["tool_calls"].filter(isPlainRecord)
    : [];
  const usage = isPlainRecord(chat["usage"]) ? chat["usage"] : undefined;
  return {
    object: "response",
    status: "completed",
    output: [
      ...(message["content"]
        ? [
            {
              type: "message",
              role: "assistant",
              status: "completed",
              content: [{ type: "output_text", text: message["content"], annotations: [] }],
            },
          ]
        : []),
      ...calls.map((call) => ({
        type: "function_call",
        status: "completed",
        call_id: call["id"],
        ...(isPlainRecord(call["function"]) ? call["function"] : {}),
      })),
    ],
    ...(usage
      ? {
          usage: {
            input_tokens: usage["prompt_tokens"],
            output_tokens: usage["completion_tokens"],
            total_tokens: usage["total_tokens"],
          },
        }
      : {}),
  };
}

type FetchHandler = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** Lets a fetch mock written for Chat Completions answer Responses API requests as well. */
export function alsoServingResponsesApi(handler: FetchHandler): FetchHandler {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.endsWith("/responses")) return handler(input, init);
    const body = chatBodyFromResponsesBody(JSON.parse(String(init?.body ?? "{}")) as JsonRecord);
    const response = await handler(url.replace(/\/responses$/, "/chat/completions"), {
      ...init,
      body: JSON.stringify(body),
    });
    if (!response.ok) return response;
    return Response.json(responsesJsonFromChatJson((await response.json()) as JsonRecord));
  };
}
