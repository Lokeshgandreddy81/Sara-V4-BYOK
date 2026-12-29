import React from "react";

export type ThinkingAnimationState =
  | "thinking"
  | "planning"
  | "working"
  | "verifying"
  | "synthesizing"
  | "complete"
  | "stopped"
  | "error";

export interface TosaraThinkingAnimationProps {
  size?: "inline" | "compact" | "hero" | number;
  /** Kept for persisted call sites; stage 8 maps to the completed mark. */
  fixedStage?: number;
  className?: string;
  color?: string;
  label?: string;
  state?: ThinkingAnimationState;
}

const STATES = new Set<ThinkingAnimationState>([
  "thinking",
  "planning",
  "working",
  "verifying",
  "synthesizing",
  "complete",
  "stopped",
  "error",
]);

export const TosaraThinkingAnimation: React.FC<TosaraThinkingAnimationProps> = ({
  size = "inline",
  fixedStage,
  className = "",
  color = "var(--accent-brand, #0047ff)",
  label = "Thinking",
  state: requestedState,
}) => {
  const px =
    typeof size === "number" ? size : size === "inline" ? 18 : size === "compact" ? 24 : 36;
  const state = fixedStage === 8 ? "complete" : (requestedState ?? "thinking");
  const safeState = STATES.has(state) ? state : "thinking";
  const isTerminal = safeState === "complete" || safeState === "stopped" || safeState === "error";

  return (
    <svg
      viewBox="-40 -40 80 80"
      width={px}
      height={px}
      className={`tosara-constellation shrink-0 overflow-visible ${className}`}
      data-state={safeState}
      style={{ display: "block", color }}
      role="img"
      aria-label={isTerminal ? (safeState === "complete" ? "Done thinking" : label) : label}
    >
      <ellipse className="constellation-halo" cx="0" cy="0" rx="32" ry="21" />
      <g className="constellation-satellites" fill="var(--accent-brand, #0047ff)">
        <circle cx="0" cy="-28" r="4" />
        <circle cx="24" cy="14" r="4" />
        <circle cx="-24" cy="14" r="4" />
      </g>
      <circle className="constellation-core-glow" cx="0" cy="0" r="13" />
      <g className="constellation-core" fill={color}>
        <circle cx="0" cy="0" r="9" />
        <circle className="constellation-core-light" cx="-3" cy="-3" r="2.5" />
      </g>
    </svg>
  );
};
