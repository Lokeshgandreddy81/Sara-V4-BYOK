import { useEffect, useRef, useState } from "react";

export const TEXT_RENDER_PACE_MS = 24;
export const TEXT_RENDER_IMMEDIATE = 512;
export const TEXT_RENDER_SNAP = /[\s.,!?;:)\]]/;

export type PacedTextPhase = "synced" | "pacing" | "disposed";

export interface PacedTextState {
  phase: PacedTextPhase;
  target: string;
  rendered: string;
  active: boolean;
}

export type PacedTextAction =
  { type: "sync"; text: string; active: boolean } | { type: "tick" } | { type: "dispose" };

/**
 * Computes the next slice end index from `start` within `text`,
 * scaling step size with remaining length and snapping to nearby
 * whitespace or punctuation boundaries.
 */
export function nextSliceEnd(text: string, start: number): number {
  const remaining = text.length - start;
  const maxStep = remaining > 1024 ? Math.min(2048, Math.ceil(remaining / 3)) : 256;
  const step = Math.min(maxStep, Math.ceil(remaining / 4));
  const end = Math.min(text.length, start + Math.max(1, step));

  if (end < text.length) {
    const limit = Math.min(text.length, end + 16);
    for (let i = end; i < limit; i += 1) {
      if (TEXT_RENDER_SNAP.test(text[i]!)) {
        return i + 1;
      }
    }
    // Never split a UTF-16 surrogate pair (e.g. emoji or CJK extension) across paced frames.
    const lastCode = text.charCodeAt(end - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      return end + 1;
    }
  }

  return end;
}

/**
 * Creates the initial state for the paced text state machine.
 */
export function createPacedTextState(text = "", active = false): PacedTextState {
  return transitionPacedText(
    { phase: "synced", target: "", rendered: "", active: false },
    { type: "sync", text, active }
  );
}

/**
 * Pure state transition for paced streaming text reveal.
 */
export function transitionPacedText(
  state: PacedTextState,
  action: PacedTextAction
): PacedTextState {
  if (state.phase === "disposed") {
    return state;
  }

  if (action.type === "dispose") {
    return { ...state, phase: "disposed", active: false };
  }

  if (action.type === "sync") {
    const { text, active } = action;
    if (
      !active ||
      text.length <= TEXT_RENDER_IMMEDIATE ||
      !text.startsWith(state.rendered) ||
      text.length <= state.rendered.length
    ) {
      return { phase: "synced", target: text, rendered: text, active };
    }

    return { phase: "pacing", target: text, rendered: state.rendered, active };
  }

  // action.type === "tick"
  if (state.phase !== "pacing") {
    return state;
  }

  if (
    !state.active ||
    state.target.length <= TEXT_RENDER_IMMEDIATE ||
    !state.target.startsWith(state.rendered) ||
    state.rendered.length >= state.target.length
  ) {
    return { ...state, phase: "synced", rendered: state.target };
  }

  const nextEnd = nextSliceEnd(state.target, state.rendered.length);
  const nextRendered = state.target.slice(0, nextEnd);
  const nextPhase: PacedTextPhase = nextEnd >= state.target.length ? "synced" : "pacing";

  return {
    ...state,
    phase: nextPhase,
    rendered: nextRendered,
  };
}

function isSameState(a: PacedTextState, b: PacedTextState): boolean {
  return (
    a.phase === b.phase &&
    a.target === b.target &&
    a.rendered === b.rendered &&
    a.active === b.active
  );
}

const PACED_TEXT_BACKGROUND_FALLBACK_MS = 120;

/**
 * React hook that paces the reveal of streaming text over 512 chars at 24ms intervals,
 * snapping immediately when inactive, under the immediate threshold, or reset.
 */
export function usePacedText(text: string, active: boolean): string {
  const [state, setState] = useState<PacedTextState>(() => createPacedTextState(text, active));
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    setState((prev) => {
      const next = transitionPacedText(prev, { type: "sync", text, active });
      return isSameState(prev, next) ? prev : next;
    });
  }, [text, active]);

  useEffect(() => {
    if (state.phase !== "pacing" || !state.active) {
      return;
    }
    const runTick = () => {
      setState((prev) => {
        const next = transitionPacedText(prev, { type: "tick" });
        return isSameState(prev, next) ? prev : next;
      });
    };
    if (typeof window.requestAnimationFrame !== "function") {
      const timer = window.setInterval(runTick, TEXT_RENDER_PACE_MS);
      return () => {
        window.clearInterval(timer);
      };
    }
    let rafId = 0;
    let fallbackTimerId: number | null = null;
    let lastTickAt = 0;
    let cancelled = false;
    const scheduleFallback = () => {
      if (fallbackTimerId !== null) {
        window.clearTimeout(fallbackTimerId);
      }
      // Background tabs throttle or pause rAF; keep paced text catching up cleanly.
      fallbackTimerId = window.setTimeout(() => {
        fallbackTimerId = null;
        if (cancelled) return;
        lastTickAt = performance.now();
        runTick();
        scheduleFallback();
      }, PACED_TEXT_BACKGROUND_FALLBACK_MS);
    };
    const step = (now: number) => {
      if (cancelled) return;
      if (lastTickAt === 0) {
        lastTickAt = now;
      } else if (now - lastTickAt >= Math.max(0, TEXT_RENDER_PACE_MS - 2)) {
        lastTickAt = now;
        runTick();
      }
      scheduleFallback();
      rafId = window.requestAnimationFrame(step);
    };
    scheduleFallback();
    rafId = window.requestAnimationFrame(step);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (fallbackTimerId !== null) {
        window.clearTimeout(fallbackTimerId);
      }
    };
  }, [state.phase, state.active]);

  useEffect(() => {
    return () => {
      stateRef.current = transitionPacedText(stateRef.current, { type: "dispose" });
    };
  }, []);

  if (!active || text.length <= TEXT_RENDER_IMMEDIATE || !text.startsWith(state.rendered)) {
    return text;
  }

  return state.rendered;
}
