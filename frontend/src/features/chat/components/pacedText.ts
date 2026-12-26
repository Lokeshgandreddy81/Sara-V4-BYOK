import { useEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "../../../app/hooks/usePrefersReducedMotion";

/** How far the visible text trails what has arrived. Long enough to even out bursty providers. */
const TRAIL_MS = 300;
/** How quickly the reveal speed follows a change in arrival speed. */
const SPEED_EASE_MS = 120;
/** Slowest reveal, in characters per millisecond, so the last few characters never linger. */
const MIN_SPEED = 0.06;
/** Once the answer is complete, the rest appears at a steady speed within this time. */
const FINISH_MS = 250;
/** Longest partial word held back, so a long URL still appears bit by bit. */
const MAX_HELD_WORD_CHARS = 24;
/** From here up, Unicode is mostly scripts written without spaces, and emoji. */
const FIRST_UNSPACED_CODE = 0x2e80;

export interface RevealState {
  /** Characters revealed so far. Fractional, so slow speeds still advance evenly. */
  shown: number;
  /** Characters per millisecond. */
  speed: number;
}

/** Moves the reveal forward by `elapsedMs`. A `finishSpeed` replaces the eased speed. */
export function advanceReveal(
  { shown, speed }: RevealState,
  targetLength: number,
  elapsedMs: number,
  finishSpeed?: number
): RevealState {
  const waiting = targetLength - shown;
  if (waiting <= 0) return { shown: targetLength, speed: 0 };
  const eased = speed + (waiting / TRAIL_MS - speed) * Math.min(1, elapsedMs / SPEED_EASE_MS);
  const nextSpeed = finishSpeed ?? eased;
  const nextShown = shown + Math.max(nextSpeed, MIN_SPEED) * elapsedMs;
  return nextShown >= targetLength
    ? { shown: targetLength, speed: 0 }
    : { shown: nextShown, speed: nextSpeed };
}

/** Where to cut `text` so that no half word or half emoji is shown. */
export function revealEnd(text: string, shown: number): number {
  if (shown >= text.length) return text.length;
  const end = Math.floor(shown);
  for (let i = end; i > 0 && i > end - MAX_HELD_WORD_CHARS; i -= 1) {
    const code = text.charCodeAt(i - 1);
    const splitsEmoji = code >= 0xd800 && code <= 0xdbff;
    if (!splitsEmoji && (code >= FIRST_UNSPACED_CODE || /\s/.test(text[i - 1]!))) return i;
  }
  return Math.max(0, end - MAX_HELD_WORD_CHARS);
}

function pacingIsOff(): boolean {
  return (
    typeof window === "undefined" ||
    typeof window.requestAnimationFrame !== "function" ||
    // Hidden tabs get no animation frames, so nothing would advance the reveal.
    document.visibilityState === "hidden" ||
    document.documentElement.getAttribute("data-streaming-feel") === "instant"
  );
}

/**
 * Reveals streaming text at an even speed, however unevenly it arrives. `isRevealing` stays true
 * after `active` ends until the last of the text is on screen.
 */
export function usePacedText(
  text: string,
  active: boolean
): { text: string; isRevealing: boolean } {
  const reducedMotion = usePrefersReducedMotion();
  // Whatever is there on mount was already read, for example when returning to a chat.
  const [end, setEnd] = useState(text.length);
  const reveal = useRef<RevealState>({ shown: text.length, speed: 0 });
  const finishSpeed = useRef<number | undefined>(undefined);
  const latestText = useRef(text);
  const frame = useRef<number | null>(null);

  // A replaced or shortened text is a correction, not more text to reveal.
  const continues = text.startsWith(latestText.current.slice(0, end));

  useEffect(() => {
    const stop = () => {
      if (frame.current !== null) window.cancelAnimationFrame(frame.current);
      frame.current = null;
    };
    latestText.current = text;
    if (!continues || reducedMotion || pacingIsOff()) {
      stop();
      reveal.current = { shown: text.length, speed: 0 };
      setEnd(text.length);
      return;
    }
    const waiting = text.length - reveal.current.shown;
    finishSpeed.current = active
      ? undefined
      : Math.max(finishSpeed.current ?? 0, waiting / FINISH_MS);
    if (waiting <= 0 || frame.current !== null) return;

    let last = performance.now();
    const step = (now: number) => {
      frame.current = null;
      const target = latestText.current;
      reveal.current = advanceReveal(
        reveal.current,
        target.length,
        Math.max(0, now - last),
        finishSpeed.current
      );
      last = now;
      const nextEnd = revealEnd(target, reveal.current.shown);
      // A word that was shown when the text paused must not disappear when it goes on.
      setEnd((shownEnd) => Math.max(shownEnd, nextEnd));
      if (reveal.current.shown < target.length) frame.current = window.requestAnimationFrame(step);
    };
    frame.current = window.requestAnimationFrame(step);
  }, [text, active, continues, reducedMotion]);

  useEffect(
    () => () => {
      if (frame.current !== null) window.cancelAnimationFrame(frame.current);
      frame.current = null;
    },
    []
  );

  if (!continues) return { text, isRevealing: active };
  return { text: text.slice(0, end), isRevealing: active || end < text.length };
}
