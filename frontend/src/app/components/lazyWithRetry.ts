import { lazy, type ComponentType } from "react";

const CHUNK_LOAD_RETRY_KEY = "chunk_load_retried";

export function isRecoverableChunkError(error: unknown): boolean {
  const err = error as { message?: string; name?: string } | null;
  const errorMessage = String(err?.message || error || "");
  return (
    errorMessage.includes("MIME type") ||
    errorMessage.includes("Failed to fetch dynamically imported module") ||
    errorMessage.includes("Importing a module script failed") ||
    errorMessage.includes("error loading dynamically imported module") ||
    errorMessage.includes("Lazy module resolved without a default export") ||
    errorMessage.includes("Lazy element type must resolve") ||
    errorMessage.includes("Minified React error #306") ||
    errorMessage.includes("react.dev/errors/306") ||
    err?.name === "ChunkLoadError"
  );
}

function isValidLazyDefault(value: unknown): boolean {
  return typeof value === "function" || (typeof value === "object" && value !== null);
}

/**
 * Loads a lazy module and validates its default export before handing it to React.
 * Reloads once on stale chunk or missing-export failures after a deploy rollover.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadLazyWithRetry<T extends ComponentType<any>>(
  componentImport: () => Promise<{ default: T }>
): Promise<{ default: T }> {
  const alreadyRetried =
    typeof window !== "undefined" && window.sessionStorage.getItem(CHUNK_LOAD_RETRY_KEY) === "true";

  try {
    const component = await componentImport();
    if (!component || !isValidLazyDefault(component.default)) {
      const error = new Error("Lazy module resolved without a default export.");
      error.name = "ChunkLoadError";
      throw error;
    }
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem(CHUNK_LOAD_RETRY_KEY);
    }
    return component;
  } catch (error: unknown) {
    if (typeof window !== "undefined" && !alreadyRetried && isRecoverableChunkError(error)) {
      window.sessionStorage.setItem(CHUNK_LOAD_RETRY_KEY, "true");
      window.location.reload();
      return new Promise(() => {}); // Suspend execution while reloading
    }

    throw error;
  }
}

/**
 * Wraps dynamic component imports with automatic recovery.
 * If a module fails to load (e.g. after a rebuild/deployment or MIME type mismatch),
 * it reloads the page once to pull the updated HTML and new chunk hashes.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  componentImport: () => Promise<{ default: T }>
) {
  return lazy(() => loadLazyWithRetry(componentImport));
}
