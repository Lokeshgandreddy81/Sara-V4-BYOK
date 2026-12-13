import { crc32 } from "node:zlib";

function malformed(): never {
  throw new Error("Provider returned malformed streaming data.");
}

interface BedrockPayload {
  delta?: { text?: unknown };
  stopReason?: unknown;
  usage?: {
    inputTokens?: unknown;
    outputTokens?: unknown;
    totalTokens?: unknown;
    cacheReadInputTokens?: unknown;
  };
}

function parseFrame(frame: Buffer) {
  const end = frame.length - 4;
  const payloadStart = 12 + frame.readUInt32BE(4);
  if (payloadStart > end || crc32(frame.subarray(0, end)) !== frame.readUInt32BE(end)) malformed();

  // ConverseStream uses string (type 7) pseudo-headers, followed by the event's JSON body.
  const headers = new Map<string, string>();
  let offset = 12;
  while (offset < payloadStart) {
    const nameLength = frame.readUInt8(offset++);
    if (!nameLength || offset + nameLength + 3 > payloadStart) malformed();
    const name = frame.toString("utf8", offset, offset + nameLength);
    offset += nameLength;
    if (frame.readUInt8(offset++) !== 7 || headers.has(name)) malformed();
    const length = frame.readUInt16BE(offset);
    offset += 2;
    if (offset + length > payloadStart) malformed();
    headers.set(name, frame.toString("utf8", offset, offset + length));
    offset += length;
  }
  const kind = headers.get(":message-type");
  if (kind === "exception" || kind === "error") {
    // Never echo an arbitrary provider error payload or header into the chat.
    const exception = headers.get(":exception-type");
    const status =
      exception === "throttlingException" ? 429 : exception === "validationException" ? 400 : 502;
    throw new Error(`Provider API error (${status}): Bedrock stream failed.`);
  }
  const type = headers.get(":event-type");
  if (kind !== "event" || !type) malformed();
  try {
    const payload = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(frame.subarray(payloadStart, end))
    ) as BedrockPayload;
    if (payload && typeof payload === "object" && !Array.isArray(payload)) return { type, payload };
  } catch {
    // Keep untrusted bytes out of parser errors.
  }
  return malformed();
}

/** Amazon Event Stream framing. Each prelude and message can span arbitrary network reads. */
export class BedrockEventStream {
  private frame = Buffer.alloc(12);
  private used = 0;
  private stopped = false;

  *push(chunk: Uint8Array) {
    let offset = 0;
    while (offset < chunk.length) {
      const count = Math.min(chunk.length - offset, this.frame.length - this.used);
      this.frame.set(chunk.subarray(offset, offset + count), this.used);
      this.used += count;
      offset += count;
      if (this.used !== this.frame.length) continue;
      if (this.used === 12) {
        const size = this.frame.readUInt32BE(0);
        // Validate the prelude before allocating a frame from a caller-selected endpoint.
        if (
          size < 16 ||
          size > 26 * 1024 * 1024 ||
          crc32(this.frame.subarray(0, 8)) !== this.frame.readUInt32BE(8)
        )
          malformed();
        const message = Buffer.alloc(size);
        this.frame.copy(message);
        this.frame = message;
        continue;
      }
      const event = parseFrame(this.frame);
      if (event.type === "messageStop") this.stopped = true;
      this.frame = Buffer.alloc(12);
      this.used = 0;
      yield event;
    }
  }

  finish() {
    if (this.used || !this.stopped) malformed();
  }
}
