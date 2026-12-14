import { resolveIntelligentUi, type ResolvedVisualType } from "@charan-interiors/contracts";

type StreamEvent = { type: string; data: Record<string, unknown> };

const FENCE_LANG_BY_TYPE: Record<ResolvedVisualType, string> = {
  composite: "sara-ui:composite",
  comparison_table: "sara-ui:table",
  chart: "sara-ui:chart",
  gantt: "sara-ui:gantt",
  ripple_calculator: "sara-ui:ripple",
  array_visualization: "sara-ui:array",
  process_lifecycle: "sara-ui:lifecycle",
  execution_pipeline: "sara-ui:pipeline",
  mermaid: "mermaid",
};

function invalidStream(message: string): Error {
  return new Error(`Invalid AI SDK UI message stream: ${message}`);
}

function presentationFence(payload: unknown): string | null {
  const resolved = resolveIntelligentUi(payload);
  if (resolved.status !== "ready") return null;
  const body =
    resolved.type === "mermaid"
      ? (resolved.payload as { chart: string }).chart
      : JSON.stringify(resolved.payload);
  const longestBacktickRun = Math.max(...(body.match(/`+/g) ?? [""]).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longestBacktickRun + 1));
  return `\n${fence}${FENCE_LANG_BY_TYPE[resolved.type]}\n${body}\n${fence}\n`;
}

export async function consumeAiSdkUiMessageStream(
  response: Response,
  onDelta: (delta: string) => void,
  onEvent: (event: StreamEvent) => void = () => undefined,
  signal?: AbortSignal,
  options?: {
    idleTimeoutMs?: number;
    onActivity?: () => void;
    createStallError?: () => Error;
  }
): Promise<string> {
  if (!response.body) throw new Error("Chat service did not return a response stream.");
  if (signal?.aborted) {
    await response.body.cancel().catch(() => undefined);
    throw new DOMException("Aborted", "AbortError");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let content = "";
  let started = false;
  let finished = false;
  let doneMarkerSeen = false;
  let activeTextId: string | null = null;
  const seenTextIds = new Set<string>();
  let stepStartLength = 0;

  const emit = (delta: string) => {
    content += delta;
    onDelta(delta);
  };

  const handleEvent = (event: string) => {
    const rawData = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("\n");
    if (!rawData) return;
    if (rawData === "[DONE]") {
      if (!finished) throw invalidStream("[DONE] arrived before finish.");
      doneMarkerSeen = true;
      return;
    }
    if (doneMarkerSeen) throw invalidStream("data arrived after [DONE].");

    let chunk: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(rawData);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw invalidStream("each data chunk must be an object.");
      }
      chunk = parsed as Record<string, unknown>;
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Invalid AI SDK UI message stream:")) {
        throw error;
      }
      throw invalidStream("a data chunk contained malformed JSON.");
    }

    const type = typeof chunk.type === "string" ? chunk.type : "";
    if (!type) throw invalidStream("each data chunk needs a type.");
    if (finished) throw invalidStream("a chunk arrived after finish.");

    if (type === "abort") {
      const reason = typeof chunk.reason === "string" ? chunk.reason.trim() : "";
      throw new Error(reason || "The AI response was cancelled before completion.");
    }
    if (type === "error") {
      const message = typeof chunk.errorText === "string" ? chunk.errorText.trim() : "";
      throw new Error(message || "The AI response failed.");
    }

    if (type === "start") {
      if (started) throw invalidStream("the message was started more than once.");
      started = true;
      return;
    }
    if (!started) throw invalidStream("the first message chunk must be start.");

    if (type === "text-start") {
      const id = typeof chunk.id === "string" ? chunk.id : "";
      if (!id || activeTextId !== null || seenTextIds.has(id)) {
        throw invalidStream("text-start needs a unique open text ID.");
      }
      seenTextIds.add(id);
      activeTextId = id;
      return;
    }
    if (type === "text-delta") {
      const id = typeof chunk.id === "string" ? chunk.id : "";
      if (id !== activeTextId || typeof chunk.delta !== "string") {
        throw invalidStream("text-delta must extend the active text block.");
      }
      emit(chunk.delta);
      return;
    }
    if (type === "text-end") {
      const id = typeof chunk.id === "string" ? chunk.id : "";
      if (!id || id !== activeTextId)
        throw invalidStream("text-end must close the active text block.");
      activeTextId = null;
      return;
    }
    if (type === "data-sara-presentation") {
      if (activeTextId !== null) throw invalidStream("a presentation cannot split a text block.");
      const fence = presentationFence(chunk.data);
      if (fence) emit(fence);
      else {
        emit(
          "\n[This interactive response could not be shown because its structured content was invalid.]\n"
        );
      }
      return;
    }
    if (type === "start-step") {
      if (activeTextId !== null) throw invalidStream("start-step arrived before text-end.");
      stepStartLength = content.length;
      return;
    }
    if (type === "finish-step") {
      if (activeTextId !== null) throw invalidStream("finish-step arrived before text-end.");
      return;
    }
    if (type === "reset-step") {
      content = content.slice(0, stepStartLength);
      activeTextId = null;
      onEvent({ type: "ai-sdk-ui", data: { type, content } });
      return;
    }
    if (type === "finish") {
      if (activeTextId !== null) throw invalidStream("finish arrived before text-end.");
      finished = true;
      return;
    }
    // Tool, reasoning, source, and unknown data parts are deliberately not rendered or executed.
  };

  const idleTimeoutMs = options?.idleTimeoutMs ?? 0;
  const readNextChunk = (): Promise<ReadableStreamReadResult<Uint8Array>> => {
    if (!signal && !(idleTimeoutMs > 0)) return reader.read();
    if (signal?.aborted) {
      return Promise.reject(new DOMException("Aborted", "AbortError"));
    }
    return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        if (timer !== undefined) clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException("Aborted", "AbortError"));
      };
      if (idleTimeoutMs > 0) {
        timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(
            options?.createStallError?.() ??
              new Error("Stream stalled with no data or heartbeat received.")
          );
        }, idleTimeoutMs);
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      reader.read().then(
        (result) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(result);
        },
        (err) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        }
      );
    });
  };

  let completed = false;
  try {
    while (true) {
      const { value, done } = await readNextChunk();
      if (value && value.byteLength > 0) {
        options?.onActivity?.();
      }
      pending += decoder.decode(value, { stream: !done });
      const events = pending.split(/\r?\n\r?\n/);
      pending = events.pop() ?? "";
      for (const event of events) handleEvent(event);
      if (done) {
        completed = true;
        if (pending.trim()) handleEvent(pending);
        break;
      }
    }
  } finally {
    if (!completed) {
      await Promise.race([
        reader.cancel().catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, 300)),
      ]);
    }
    try {
      reader.releaseLock();
    } catch {
      // Ignore if stream was already released/cancelled.
    }
  }

  if (!finished || !doneMarkerSeen)
    throw invalidStream("the stream ended before finish and [DONE].");
  if (!content.trim()) throw new Error("The model returned an empty response.");
  return content;
}
