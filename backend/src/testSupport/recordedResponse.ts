import { EventEmitter } from "node:events";

/** Test support: an Express response that keeps what was written to it. */
export class RecordedResponse extends EventEmitter {
  statusCode = 200;
  writableEnded = false;
  destroyed = false;
  written = "";
  setHeader() {
    return this;
  }
  flushHeaders() {}
  write(chunk: string) {
    this.written += chunk;
    return true;
  }
  end() {
    this.writableEnded = true;
    return this;
  }
  status(code: number) {
    this.statusCode = code;
    return this;
  }
  json(body: unknown) {
    this.write(JSON.stringify(body));
    return this.end();
  }
}
