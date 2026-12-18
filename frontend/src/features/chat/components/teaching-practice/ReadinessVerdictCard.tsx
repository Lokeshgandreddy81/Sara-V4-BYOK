import React from "react";
import type { DiagnosticProgressMetadata, ReadinessVerdict } from "@charan-interiors/contracts";

export interface ReadinessVerdictCardProps {
  verdict: ReadinessVerdict;
  anchor?: DiagnosticProgressMetadata["anchor"];
  answered?: number | undefined;
}

const PILL =
  "rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[11.5px] text-[var(--text-strong,#161616)]";
const LABEL =
  "mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[var(--text-muted,#737373)]";

/** The /diagnose readiness verdict: what to skip, the exact gap, and where teaching starts. */
export const ReadinessVerdictCard: React.FC<ReadinessVerdictCardProps> = ({
  verdict,
  anchor,
  answered,
}) => (
  <section
    data-testid="readiness-verdict-card"
    className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#ffffff)] p-4"
  >
    <header className="mb-3 flex items-baseline justify-between gap-3">
      <h3 className="font-serif text-[17px] font-medium tracking-tight text-[var(--text-strong,#161616)]">
        Readiness verdict
      </h3>
      {answered !== undefined && (
        <span className="text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
          {answered} {answered === 1 ? "check" : "checks"}
        </span>
      )}
    </header>
    {anchor && (
      <p
        data-testid="readiness-verdict-anchor"
        className="mb-3 text-[12px] text-[var(--text-muted,#737373)]"
      >
        {anchor.roadmapTitle ?? anchor.roadmapId} · {anchor.nodeTitle}
        {anchor.stageContext ? ` · ${anchor.stageContext}` : ""}
      </p>
    )}
    <div className="space-y-3">
      <div data-testid="readiness-verdict-verified">
        <div className={LABEL}>Verified — skip</div>
        {verdict.verified.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {verdict.verified.map((concept) => (
              <li key={concept} className={PILL}>
                {concept}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-[var(--text-muted,#737373)]">Nothing verified yet.</p>
        )}
      </div>
      <div data-testid="readiness-verdict-gap">
        <div className={LABEL}>Exact gap</div>
        <p className="text-[13.5px] font-medium text-[var(--text-strong,#161616)]">{verdict.gap}</p>
      </div>
      <div data-testid="readiness-verdict-next">
        <div className={LABEL}>Next step</div>
        <p className="text-[13px] text-[var(--text-strong,#161616)]">{verdict.nextStep}</p>
        {anchor?.nextNodeTitles && anchor.nextNodeTitles.length > 0 && (
          <p className="mt-1 text-[12px] text-[var(--text-muted,#737373)]">
            Unlocks next: {anchor.nextNodeTitles.join(", ")}
          </p>
        )}
      </div>
    </div>
  </section>
);
