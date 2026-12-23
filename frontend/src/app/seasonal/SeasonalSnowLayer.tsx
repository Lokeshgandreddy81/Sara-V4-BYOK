import React, { useEffect, useRef } from "react";
import { createFlake, createRng, snowFlakeCount, stepFlake, type Flake } from "./seasonalEffects";

const MAX_DPR = 2;
const MAX_FRAME_SECONDS = 0.05;
/** Slow flakes gain nothing above 60 fps; this halves the work on 120 Hz screens. */
const MIN_FRAME_MS = 1000 / 60 - 1;
const FALLBACK_FLAKE_COLOR = "#a9c1e6";
const WATCHED_ROOT_ATTRIBUTES = [
  "data-color-theme",
  "data-color-scheme",
  "data-theme-reduce-motion",
  "data-theme-high-contrast-borders",
];

function readNumberVar(style: CSSStyleDeclaration, name: string, fallback: number): number {
  const value = Number.parseFloat(style.getPropertyValue(name));
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Falling snow behind the empty chat home. Fills its positioned parent, never
 * touches React state per frame, pauses when the tab is hidden or the pane has
 * no size, and holds a still frame when reduced motion is requested.
 */
export const SnowCanvas = React.memo(function SnowCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const root = document.documentElement;
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const rng = createRng(Math.floor(Math.random() * 2 ** 32));

    let width = 0;
    let height = 0;
    let dpr = 1;
    const flakes: Flake[] = [];
    let color = FALLBACK_FLAKE_COLOR;
    let opacity = 0.8;
    let density = 1;
    let still = false;
    let raf = 0;
    let lastTime = 0;
    let elapsed = 0;

    const readTheme = () => {
      const style = getComputedStyle(canvas);
      color = style.getPropertyValue("--sara-snow-flake").trim() || FALLBACK_FLAKE_COLOR;
      opacity = readNumberVar(style, "--sara-snow-opacity", 0.8);
      density = readNumberVar(style, "--sara-snow-density", 1);
      still = motionQuery.matches || root.getAttribute("data-theme-reduce-motion") === "true";
    };

    const fillToDensity = () => {
      const target = snowFlakeCount(width, height, density);
      if (flakes.length > target) flakes.length = target;
      while (flakes.length < target) flakes.push(createFlake(rng, width, height, true));
    };

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = color;
      for (const flake of flakes) {
        ctx.globalAlpha = flake.alpha * opacity;
        ctx.beginPath();
        ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const canRun = () => !still && !document.hidden && width > 0 && height > 0;

    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      lastTime = 0;
    };

    const frame = (time: number) => {
      raf = 0;
      if (lastTime && time - lastTime < MIN_FRAME_MS) {
        schedule();
        return;
      }
      const dt = lastTime ? Math.min((time - lastTime) / 1000, MAX_FRAME_SECONDS) : 0;
      lastTime = time;
      elapsed += dt;
      for (let i = 0; i < flakes.length; i += 1) {
        flakes[i] = stepFlake(flakes[i]!, dt, elapsed, width, height, rng);
      }
      draw();
      schedule();
    };

    function schedule() {
      if (!raf && canRun()) raf = requestAnimationFrame(frame);
    }

    const resize = () => {
      // Visual size (after Sara's CSS zoom): one backing pixel per device pixel,
      // and flake sizes stay the same at every zoom level.
      const rect = canvas.getBoundingClientRect();
      const nextWidth = Math.round(rect.width);
      const nextHeight = Math.round(rect.height);
      if (width > 0 && nextWidth > 0 && nextWidth !== width) {
        const scale = nextWidth / width;
        for (const flake of flakes) flake.baseX *= scale;
      }
      width = nextWidth;
      height = nextHeight;
      dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      fillToDensity();
      draw();
      if (canRun()) schedule();
      else stop();
    };

    const onThemeOrMotionChange = () => {
      readTheme();
      fillToDensity();
      draw();
      if (canRun()) schedule();
      else stop();
    };

    const onVisibilityChange = () => {
      if (document.hidden) stop();
      else schedule();
    };

    readTheme();
    resize();

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    const themeObserver = new MutationObserver(onThemeOrMotionChange);
    themeObserver.observe(root, { attributes: true, attributeFilter: WATCHED_ROOT_ATTRIBUTES });
    motionQuery.addEventListener("change", onThemeOrMotionChange);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      stop();
      resizeObserver.disconnect();
      themeObserver.disconnect();
      motionQuery.removeEventListener("change", onThemeOrMotionChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="seasonal-snow"
      className="pointer-events-none absolute inset-0 z-0 h-full w-full"
    />
  );
});

const DRIFT_HEIGHT_PX = 54;
const DRIFT_OVERLAP_PX = 8;
const DRIFT_OVERHANG_PX = 6;
/** The drift only shows when nothing (team pill, queued rows) sits above the shell. */
const MAX_SHELL_INSET_PX = 2;
const COMPOSER_SHELL_SELECTOR = '[data-testid="chat-composer-shell"]';

/**
 * Layout offset of `node` inside `ancestor`. Uses offsetLeft/offsetTop rather
 * than getBoundingClientRect because Sara applies CSS `zoom` (and an entrance
 * transform) above the composer: client rects are in zoomed, transformed pixels,
 * while the drift's `left`/`top` are layout pixels.
 */
function layoutOffsetWithin(
  node: HTMLElement,
  ancestor: HTMLElement
): { left: number; top: number } | null {
  let left = 0;
  let top = 0;
  let current: HTMLElement | null = node;
  while (current && current !== ancestor) {
    left += current.offsetLeft;
    top += current.offsetTop;
    const parent: Element | null = current.offsetParent;
    if (!(parent instanceof HTMLElement) || !ancestor.contains(parent)) return null;
    current = parent;
  }
  return current === ancestor ? { left, top } : null;
}

/**
 * A soft snow drift resting on the composer's top edge. Rendered inside the
 * composer's positioned wrapper (below its popovers) and placed from the
 * composer shell's layout box, so `ChatInput` needs no changes. Hidden when
 * anything is stacked above the shell, so it never covers real UI.
 */
export const SnowDrift = React.memo(function SnowDrift() {
  const driftRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const drift = driftRef.current;
    const container = drift?.parentElement;
    if (!drift || !container) return;

    let raf = 0;
    let observedShell: HTMLElement | null = null;
    const resizeObserver = new ResizeObserver(() => schedule());

    const measure = () => {
      raf = 0;
      const shell = container.querySelector<HTMLElement>(COMPOSER_SHELL_SELECTOR);
      if (shell !== observedShell) {
        if (observedShell) resizeObserver.unobserve(observedShell);
        if (shell) resizeObserver.observe(shell);
        observedShell = shell;
      }
      const offset = shell ? layoutOffsetWithin(shell, container) : null;
      if (!shell || !offset || shell.offsetWidth === 0 || offset.top > MAX_SHELL_INSET_PX) {
        drift.style.visibility = "hidden";
        return;
      }
      drift.style.visibility = "visible";
      drift.style.left = `${offset.left - DRIFT_OVERHANG_PX}px`;
      drift.style.width = `${shell.offsetWidth + DRIFT_OVERHANG_PX * 2}px`;
      drift.style.top = `${offset.top - DRIFT_HEIGHT_PX + DRIFT_OVERLAP_PX}px`;
    };

    function schedule() {
      if (!raf) raf = requestAnimationFrame(measure);
    }

    // Layout offsets ignore transforms, so only size changes can move the
    // shell: its own, or the wrapper's (chips, panels, viewport width).
    resizeObserver.observe(container);
    schedule();

    return () => {
      if (raf) cancelAnimationFrame(raf);
      resizeObserver.disconnect();
    };
  }, []);

  return (
    <div
      ref={driftRef}
      aria-hidden="true"
      data-testid="seasonal-snow-drift"
      className="sara-snow-drift"
      style={{ height: DRIFT_HEIGHT_PX, visibility: "hidden" }}
    />
  );
});
