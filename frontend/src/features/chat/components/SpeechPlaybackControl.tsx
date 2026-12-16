import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Square, Volume2 } from "lucide-react";
import { normalizeVisualFences } from "@charan-interiors/contracts";

export interface SpeechSynthesisLike {
  speak: (utterance: SpeechSynthesisUtteranceLike) => void;
  cancel: () => void;
}

export interface SpeechSynthesisUtteranceLike {
  text: string;
  onend: ((event?: unknown) => void) | null;
  onerror: ((event?: { error?: string }) => void) | null;
}

export interface SpeechRuntime {
  synthesis: SpeechSynthesisLike;
  createUtterance: (text: string) => SpeechSynthesisUtteranceLike;
}

type PlaybackListener = () => void;

const activeStopListeners = new Set<PlaybackListener>();
let activePlaybackToken: symbol | null = null;

function notifyOtherPlaybacksToStop(except?: PlaybackListener) {
  for (const listener of [...activeStopListeners]) {
    if (listener !== except) {
      listener();
    }
  }
}

export function resetSpeechPlaybackCoordinatorForTests() {
  activeStopListeners.clear();
  activePlaybackToken = null;
}

export function getBrowserSpeechRuntime(): SpeechRuntime | null {
  if (
    typeof window === "undefined" ||
    !("speechSynthesis" in window) ||
    typeof window.speechSynthesis?.speak !== "function" ||
    typeof window.speechSynthesis?.cancel !== "function" ||
    typeof window.SpeechSynthesisUtterance !== "function"
  ) {
    return null;
  }

  return {
    synthesis: window.speechSynthesis as unknown as SpeechSynthesisLike,
    createUtterance: (text: string) =>
      new window.SpeechSynthesisUtterance(text) as unknown as SpeechSynthesisUtteranceLike,
  };
}

/**
 * Extracts only user-visible final prose from an assistant reply.
 * Strips visual/code fences, hidden reasoning tags, and Markdown syntax so
 * internal tool payloads, keys, and markup are never spoken aloud.
 */
export function extractSpeakableAssistantProse(content: string): string {
  const normalized = normalizeVisualFences(content).replace(/\r\n/g, "\n");
  // Extract optional spoken takeaway from validated comparison table recommendations.
  const tableTakeaways: string[] = [];
  for (const match of normalized.matchAll(/```sara-ui:table\s*\n([\s\S]*?)```/gi)) {
    try {
      const parsed = JSON.parse((match[1] ?? "").trim()) as {
        recommendation?: { optionId?: unknown; rationale?: unknown };
      };
      const optionId =
        typeof parsed.recommendation?.optionId === "string"
          ? parsed.recommendation.optionId.trim()
          : "";
      const rationale =
        typeof parsed.recommendation?.rationale === "string"
          ? parsed.recommendation.rationale.trim()
          : "";
      if (optionId && rationale) {
        tableTakeaways.push(`Recommended option: ${optionId}. ${rationale}`);
      } else if (optionId) {
        tableTakeaways.push(`Recommended option: ${optionId}.`);
      }
    } catch {
      // Ignore malformed/partial table blocks; never speak raw JSON.
    }
  }

  // Remove fenced code and visual blocks (e.g. sara-ui:*, mermaid, svg, html, json).
  let text = normalized.replace(/```[\s\S]*?```/g, " ");
  // Remove any hidden reasoning/comment tags if present.
  text = text.replace(/<(thinking|reasoning|analysis|internal)[^>]*>[\s\S]*?<\/\1>/gi, " ");
  text = text.replace(/<!--[\s\S]*?-->/g, " ");
  // Convert Markdown links [label](url) -> label.
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  // Strip inline math/code/emphasis/heading/list markers while keeping readable words.
  text = text
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\$\$?([^$]+)\$\$?/g, "$1")
    .replace(/(\*\*|__|\*|_|~~)/g, "");

  const prose = text.replace(/\s+/g, " ").trim();
  if (tableTakeaways.length === 0) return prose;
  return [prose, ...tableTakeaways].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

export interface SpeechPlaybackController {
  isSupported: boolean;
  isPlaying: boolean;
  statusMessage: string;
  errorMessage: string | null;
  toggle: () => void;
  stop: () => void;
}

export function createSpeechPlaybackController(options: {
  text: string;
  runtime: SpeechRuntime | null;
  onStateChange: (next: {
    isPlaying: boolean;
    statusMessage: string;
    errorMessage: string | null;
  }) => void;
}): SpeechPlaybackController {
  const { text, runtime, onStateChange } = options;
  let isPlaying = false;
  let statusMessage = "";
  let errorMessage: string | null = null;
  let ownToken: symbol | null = null;

  const emit = () => {
    onStateChange({ isPlaying, statusMessage, errorMessage });
  };

  const stopLocally: PlaybackListener = () => {
    if (!isPlaying && ownToken === null) return;
    isPlaying = false;
    ownToken = null;
    statusMessage = "Stopped reading aloud.";
    emit();
  };

  activeStopListeners.add(stopLocally);

  const stop = () => {
    if (runtime && activePlaybackToken === ownToken && ownToken !== null) {
      try {
        runtime.synthesis.cancel();
      } catch {
        // Ignore cancel errors from browser speech synthesis.
      }
      activePlaybackToken = null;
    }
    stopLocally();
  };

  const toggle = () => {
    if (!runtime) {
      isPlaying = false;
      errorMessage = "Read aloud is unavailable in this browser.";
      statusMessage = errorMessage;
      emit();
      return;
    }

    if (!text.trim()) {
      return;
    }

    if (isPlaying) {
      stop();
      return;
    }

    notifyOtherPlaybacksToStop(stopLocally);

    try {
      runtime.synthesis.cancel();
    } catch {
      // Ignore pre-speak cancel failures.
    }

    const token = Symbol("speech-playback");
    ownToken = token;
    activePlaybackToken = token;
    errorMessage = null;

    try {
      const utterance = runtime.createUtterance(text);
      utterance.onend = () => {
        if (activePlaybackToken !== token) return;
        activePlaybackToken = null;
        ownToken = null;
        isPlaying = false;
        statusMessage = "Finished reading aloud.";
        emit();
      };
      utterance.onerror = (event) => {
        if (activePlaybackToken !== token) return;
        activePlaybackToken = null;
        ownToken = null;
        isPlaying = false;
        const code = event?.error;
        if (code === "canceled" || code === "interrupted") {
          statusMessage = "Stopped reading aloud.";
        } else {
          errorMessage = "Couldn't read aloud in this browser.";
          statusMessage = errorMessage;
        }
        emit();
      };

      isPlaying = true;
      statusMessage = "Reading aloud.";
      emit();
      runtime.synthesis.speak(utterance);
    } catch {
      activePlaybackToken = null;
      ownToken = null;
      isPlaying = false;
      errorMessage = "Couldn't read aloud in this browser.";
      statusMessage = errorMessage;
      emit();
    }
  };

  const cleanup = () => {
    stop();
    activeStopListeners.delete(stopLocally);
  };

  return {
    get isSupported() {
      return runtime !== null;
    },
    get isPlaying() {
      return isPlaying;
    },
    get statusMessage() {
      return statusMessage;
    },
    get errorMessage() {
      return errorMessage;
    },
    toggle,
    stop: cleanup,
  };
}

interface SpeechPlaybackControlProps {
  content: string;
  isStreaming: boolean;
  runtimeOverride?: SpeechRuntime | null;
  /** Icon-only button for the response action row. */
  compact?: boolean;
}

export const SpeechPlaybackControl: React.FC<SpeechPlaybackControlProps> = React.memo(
  function SpeechPlaybackControl({ content, isStreaming, runtimeOverride, compact = false }) {
    const statusId = useId();
    const speakableText = useMemo(
      () => (isStreaming ? "" : extractSpeakableAssistantProse(content)),
      [content, isStreaming]
    );
    const runtime = useMemo(
      () => (runtimeOverride !== undefined ? runtimeOverride : getBrowserSpeechRuntime()),
      [runtimeOverride]
    );
    const isSupported = runtime !== null;

    const [playbackState, setPlaybackState] = useState<{
      isPlaying: boolean;
      statusMessage: string;
      errorMessage: string | null;
    }>({
      isPlaying: false,
      statusMessage: "",
      errorMessage: null,
    });

    const controllerRef = useRef<SpeechPlaybackController | null>(null);

    useEffect(() => {
      if (isStreaming || !speakableText) {
        controllerRef.current?.stop();
        controllerRef.current = null;
        setPlaybackState((prev) =>
          prev.isPlaying || prev.statusMessage || prev.errorMessage
            ? { isPlaying: false, statusMessage: "", errorMessage: null }
            : prev
        );
        return;
      }

      const controller = createSpeechPlaybackController({
        text: speakableText,
        runtime,
        onStateChange: (next) => setPlaybackState(next),
      });
      controllerRef.current = controller;

      return () => {
        controller.stop();
        if (controllerRef.current === controller) {
          controllerRef.current = null;
        }
      };
    }, [isStreaming, speakableText, runtime]);

    if (isStreaming || !speakableText) {
      return null;
    }

    const label = !isSupported
      ? "Read aloud unavailable"
      : playbackState.isPlaying
        ? "Stop reading"
        : "Read aloud";

    if (compact) {
      if (!isSupported) return null;
      return (
        <span className="inline-flex items-center gap-1.5" data-testid="speech-playback-control">
          <button
            type="button"
            aria-pressed={playbackState.isPlaying}
            aria-label={label}
            title={label}
            aria-describedby={playbackState.errorMessage ? statusId : undefined}
            onClick={() => controllerRef.current?.toggle()}
            className={`inline-flex h-6 w-6 items-center justify-center rounded-md border-0 transition-colors motion-reduce:transition-none hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
              playbackState.isPlaying
                ? "text-[var(--text-strong,#161616)]"
                : "text-[var(--text-muted,#808080)]"
            }`}
          >
            {playbackState.isPlaying ? (
              <Square size={11} strokeWidth={2} aria-hidden="true" />
            ) : (
              <Volume2 size={14} strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>
          {playbackState.errorMessage ? (
            <span id={statusId} role="status" aria-live="polite" className="text-[11px]">
              {playbackState.errorMessage}
            </span>
          ) : (
            <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
              {playbackState.statusMessage}
            </span>
          )}
        </span>
      );
    }

    return (
      <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="speech-playback-control">
        <button
          type="button"
          disabled={!isSupported}
          aria-pressed={isSupported ? playbackState.isPlaying : undefined}
          aria-label={!isSupported ? "Read aloud unavailable in this browser" : label}
          aria-describedby={playbackState.errorMessage || !isSupported ? statusId : undefined}
          onClick={() => controllerRef.current?.toggle()}
          style={{ outline: "none" }}
          className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border-0 px-3 py-1 text-xs font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-neutral-500 focus-visible:ring-offset-0 ${
            !isSupported
              ? "cursor-not-allowed bg-neutral-50 text-neutral-400"
              : playbackState.isPlaying
                ? "bg-neutral-100 text-neutral-900 hover:bg-neutral-200/70"
                : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200/70 hover:text-neutral-900"
          }`}
        >
          {playbackState.isPlaying ? (
            <Square size={12} strokeWidth={2} aria-hidden="true" />
          ) : (
            <Volume2 size={13} strokeWidth={2} aria-hidden="true" />
          )}
          <span>{label}</span>
        </button>

        {!isSupported ? (
          <span id={statusId} className="text-xs text-neutral-500">
            Speech synthesis is unavailable in this browser.
          </span>
        ) : playbackState.errorMessage ? (
          <span id={statusId} role="status" aria-live="polite" className="text-xs text-neutral-600">
            {playbackState.errorMessage}
          </span>
        ) : (
          <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
            {playbackState.statusMessage}
          </span>
        )}
      </div>
    );
  }
);
