import React, { useEffect, useState } from "react";
import {
  SEASONAL_GREETING_MS,
  SEASONAL_GREETING_SESSION_KEY,
  seasonalGreetingText,
} from "./seasonalEffects";

type Phase = "greeting" | "fading" | "done";

const FADE_MS = 700;
let shownThisPage = false;

function greetingAlreadyShown(): boolean {
  if (shownThisPage) return true;
  try {
    return window.sessionStorage.getItem(SEASONAL_GREETING_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

function markGreetingShown(): void {
  shownThisPage = true;
  try {
    window.sessionStorage.setItem(SEASONAL_GREETING_SESSION_KEY, "1");
  } catch {
    // The page-level flag still prevents repeats until reload.
  }
}

/**
 * Shows "Season's greetings, {name}" over the home wordmark for a few seconds,
 * once per tab session, then cross-fades to the wordmark. Absolutely positioned
 * so the swap never moves the composer.
 */
export function SeasonalGreeting({
  enabled,
  displayName,
  children,
}: {
  enabled: boolean;
  displayName: string | null | undefined;
  children: React.ReactNode;
}) {
  const [phase, setPhase] = useState<Phase>(() =>
    enabled && !greetingAlreadyShown() ? "greeting" : "done"
  );

  useEffect(() => {
    if (phase === "greeting") markGreetingShown();
  }, [phase]);

  useEffect(() => {
    if (!enabled) {
      setPhase("done");
      return;
    }
    if (phase === "done") return;
    const timer = window.setTimeout(
      () => setPhase(phase === "greeting" ? "fading" : "done"),
      phase === "greeting" ? SEASONAL_GREETING_MS : FADE_MS
    );
    return () => window.clearTimeout(timer);
  }, [enabled, phase]);

  // The wrapper is always rendered so the wordmark keeps its DOM node when the
  // greeting ends (swapping the tree shape would remount it and can flicker).
  const showingGreeting = phase === "greeting";
  return (
    <div className="relative">
      <div
        className={`transition-opacity duration-700 ease-out motion-reduce:transition-none ${
          showingGreeting ? "opacity-0" : "opacity-100"
        }`}
      >
        {children}
      </div>
      {phase !== "done" && (
        <p
          data-testid="seasonal-greeting"
          className={`pointer-events-none absolute top-1/2 left-1/2 m-0 w-max max-w-[min(90vw,44rem)] -translate-x-1/2 -translate-y-1/2 text-center font-serif text-[clamp(26px,5.4vw,42px)] leading-tight font-normal tracking-tight text-balance text-[var(--text-strong)] transition-opacity duration-700 ease-out motion-reduce:transition-none ${
            showingGreeting ? "opacity-100" : "opacity-0"
          }`}
        >
          {seasonalGreetingText(displayName)}
        </p>
      )}
    </div>
  );
}
