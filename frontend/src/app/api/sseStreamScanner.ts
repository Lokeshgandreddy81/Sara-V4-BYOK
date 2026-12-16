export interface SseFrame {
  id: string | null;
  event: string | null;
  data: string;
}

export interface SseFrameScanner {
  push(chunk: string, shouldStop?: () => boolean): void;
  flush(shouldStop?: () => boolean): void;
}

/**
 * Incremental SSE frame scanner using indexOf('\n') instead of split(/\r?\n\r?\n/)
 * and per-frame regexes, avoiding O(N) array/regex allocations per chunk.
 */
export function createSseFrameScanner(onFrame: (frame: SseFrame) => void): SseFrameScanner {
  let pending = "";
  let scanOffset = 0;
  let frameId: string | null = null;
  let frameEvent: string | null = null;
  let dataLines: string[] = [];

  const dispatchFrame = () => {
    if (frameId === null && frameEvent === null && dataLines.length === 0) {
      return;
    }
    const id = frameId;
    const event = frameEvent;
    const data =
      dataLines.length === 0 ? "" : dataLines.length === 1 ? dataLines[0]! : dataLines.join("\n");
    frameId = null;
    frameEvent = null;
    dataLines = [];
    onFrame({ id, event, data });
  };

  const processLine = (rawLine: string) => {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (line.length === 0) {
      dispatchFrame();
      return;
    }
    if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trim());
      return;
    }
    if (line.startsWith("event:")) {
      const value = line.slice(6).trim();
      if (value) frameEvent = value;
      return;
    }
    if (line.startsWith("id:")) {
      const value = line.slice(3).trim();
      if (value) frameId = value;
    }
  };

  return {
    push(chunk: string, shouldStop?: () => boolean) {
      if (!chunk) return;
      const previousLength = pending.length;
      pending += chunk;
      let start = 0;
      let searchFrom = Math.max(start, scanOffset, previousLength);
      while (true) {
        if (shouldStop?.()) {
          pending = "";
          scanOffset = 0;
          return;
        }
        const newlineIndex = pending.indexOf("\n", searchFrom);
        if (newlineIndex === -1) break;
        processLine(pending.slice(start, newlineIndex));
        start = newlineIndex + 1;
        searchFrom = start;
      }
      if (start > 0) {
        pending = pending.slice(start);
      }
      scanOffset = pending.length;
    },
    flush(shouldStop?: () => boolean) {
      if (shouldStop?.()) {
        pending = "";
        scanOffset = 0;
        return;
      }
      if (pending.length > 0) {
        processLine(pending);
        pending = "";
        scanOffset = 0;
      }
      if (!shouldStop?.()) {
        dispatchFrame();
      }
    },
  };
}

export interface SseChunkReader {
  readNext(): Promise<ReadableStreamReadResult<Uint8Array>>;
  dispose(): void;
}

/**
 * Wraps reader.read() with a single hoisted AbortSignal listener for the entire
 * stream lifetime instead of attaching/detaching a listener on every chunk.
 */
export function createSseChunkReader(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  options?: {
    signal?: AbortSignal;
    idleTimeoutMs?: number;
    createStallError?: () => Error;
  }
): SseChunkReader {
  const signal = options?.signal;
  const idleTimeoutMs = options?.idleTimeoutMs ?? 0;
  const createStallError =
    options?.createStallError ??
    (() => new Error("Stream stalled with no data or heartbeat received."));

  let aborted = Boolean(signal?.aborted);
  let abortReject: ((reason?: unknown) => void) | null = null;
  let abortListener: (() => void) | null = null;
  const abortPromise: Promise<never> | null = signal
    ? new Promise<never>((_, reject) => {
        if (signal.aborted) {
          aborted = true;
          reject(new DOMException("Aborted", "AbortError"));
          return;
        }
        abortReject = reject;
        abortListener = () => {
          aborted = true;
          reject(new DOMException("Aborted", "AbortError"));
        };
        signal.addEventListener("abort", abortListener, { once: true });
      })
    : null;
  // Prevent unhandled rejection if the stream finishes before aborting.
  abortPromise?.catch(() => undefined);

  return {
    readNext(): Promise<ReadableStreamReadResult<Uint8Array>> {
      if (aborted) {
        return Promise.reject(new DOMException("Aborted", "AbortError"));
      }
      if (!abortPromise && !(idleTimeoutMs > 0)) {
        return reader.read();
      }
      const readPromise = reader.read();
      if (!(idleTimeoutMs > 0)) {
        return Promise.race([readPromise, abortPromise!]);
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(createStallError()), idleTimeoutMs);
      });
      const contenders: Array<Promise<ReadableStreamReadResult<Uint8Array>>> = [
        readPromise,
        timeoutPromise,
      ];
      if (abortPromise) contenders.push(abortPromise);
      return Promise.race(contenders).finally(() => {
        if (timer !== undefined) clearTimeout(timer);
      });
    },
    dispose() {
      if (signal && abortListener) {
        signal.removeEventListener("abort", abortListener);
        abortListener = null;
      }
      abortReject = null;
    },
  };
}
