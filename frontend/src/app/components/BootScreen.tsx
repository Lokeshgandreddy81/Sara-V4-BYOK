import React, { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { SaraLogoMark } from "../../features/benchmarks/publicApi";

/** How long a load may take before the logo and label fade in. */
export const BOOT_SCREEN_REVEAL_DELAY_MS = 400;
/** A boot screen mounting within this window of another one leaving takes over its state. */
const HANDOFF_WINDOW_MS = 150;

let lastRevealedUnmountAt = Number.NEGATIVE_INFINITY;

/**
 * Pure timing rule, exported for tests: a boot screen that replaces one whose content was
 * already showing (auth wait -> chat code download) shows its content at once, so the logo never
 * blinks out and back in. Any other boot screen waits the full delay from its own mount.
 */
export function bootScreenRevealDelay(now: number, lastRevealedUnmount: number): number {
  return now - lastRevealedUnmount <= HANDOFF_WINDOW_MS ? 0 : BOOT_SCREEN_REVEAL_DELAY_MS;
}

/**
 * The one screen shown while Sara opens: the sign-in check, the profile check and the first
 * download of a page's code. It is drawn on the page background itself (no fill of its own),
 * so a fast load shows nothing but that background and then the app, in one step. Only a slow
 * load reveals the logo and label, with a short fade.
 */
export const BootScreen: React.FC<{ label?: string }> = ({ label = "Loading your workspace" }) => {
  const [timing] = useState(() => {
    const mountedAt = performance.now();
    return { mountedAt, delay: bootScreenRevealDelay(mountedAt, lastRevealedUnmountAt) };
  });

  useEffect(
    () => () => {
      const now = performance.now();
      if (now >= timing.mountedAt + timing.delay) lastRevealedUnmountAt = now;
    },
    [timing]
  );

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      data-testid="boot-loader"
      className="sara-boot-loader flex min-h-dvh w-full flex-col items-center justify-center gap-3.5 bg-transparent px-4 text-[var(--text-muted,#737373)]"
      data-reveal={timing.delay === 0 ? "instant" : "delayed"}
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface-raised,#f5f5f5)] text-[var(--text-strong,#171717)]">
        <SaraLogoMark size={22} color="currentColor" aria-hidden="true" />
      </div>
      <div className="flex items-center gap-2 text-[13px] font-medium tracking-tight text-[var(--text-weak,#525252)]">
        <LoaderCircle aria-hidden="true" className="animate-spin opacity-70" size={14} />
        <span>{label}</span>
      </div>
    </div>
  );
};
