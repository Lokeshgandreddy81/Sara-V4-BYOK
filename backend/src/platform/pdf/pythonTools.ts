import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function resolvePythonBinary(): string {
  const candidates = [
    path.join(process.cwd(), ".venv", "bin", "python"),
    path.join(process.cwd(), "..", ".venv", "bin", "python"),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) || "python3";
}

/** The path of a script in `python/src`, or undefined where it isn't installed. */
export function resolvePythonScript(name: string): string | undefined {
  const candidates = [
    path.join(process.cwd(), "python", "src", name),
    path.join(process.cwd(), "..", "python", "src", name),
    fileURLToPath(new URL(`../../../../python/src/${name}`, import.meta.url)),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

const PYTHON_VARIABLES =
  /^(PATH|HOME|TMPDIR|LANG|LC_\w+|PYTHON\w*|LD_LIBRARY_PATH|TESSDATA_PREFIX|CHAPTER_ENGINE_\w+)$/;

/** Without the server's secrets, because a PDF can be made to harm the program that reads it. */
export function pythonEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => PYTHON_VARIABLES.test(name))
  );
}

class AsyncSemaphore {
  private running = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly maxConcurrent: number) {}

  async acquire(): Promise<() => void> {
    if (this.running < this.maxConcurrent) {
      this.running += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        this.running -= 1;
        const next = this.queue.shift();
        if (next) {
          this.running += 1;
          next();
        }
      };
    }

    return new Promise<() => void>((resolve) => {
      this.queue.push(() => {
        let released = false;
        resolve(() => {
          if (released) return;
          released = true;
          this.running -= 1;
          const next = this.queue.shift();
          if (next) {
            this.running += 1;
            next();
          }
        });
      });
    });
  }
}

/** Shared by everything that opens a PDF, so that many at once can't exhaust the server. */
export const pdfSubprocessSemaphore = new AsyncSemaphore(
  parseInt(process.env["PDF_MAX_CONCURRENT_SUBPROCESSES"] || "4", 10)
);
