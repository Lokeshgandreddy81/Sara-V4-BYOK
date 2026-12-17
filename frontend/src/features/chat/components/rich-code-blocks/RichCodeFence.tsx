import React, { useEffect, useState } from "react";
import { RichCodeBlockCard } from "./RichCodeBlockCard.js";
import { renderRichSource, type RenderableRichLanguage } from "./richRenderers.js";

const LABELS: Record<RenderableRichLanguage, string> = {
  smiles: "Chemical structure",
  abc: "Musical notation",
};

/** A `smiles` or `abc` fence in a reply, rendered once the fence is complete. */
export function RichCodeFence({
  language,
  source,
  complete,
  interrupted = false,
}: {
  language: RenderableRichLanguage;
  source: string;
  complete: boolean;
  /** The reply ended before the fence closed: show the source, never a partial render. */
  interrupted?: boolean;
}): React.ReactElement {
  const [result, setResult] = useState<{ svg?: string; error?: string } | null>(null);

  useEffect(() => {
    if (!complete) return;
    let cancelled = false;
    setResult(null);
    renderRichSource(language, source).then(
      (svg) => !cancelled && setResult({ svg }),
      (error: unknown) =>
        !cancelled &&
        setResult({
          error: error instanceof Error ? error.message : "Could not render this block.",
        })
    );
    return () => {
      cancelled = true;
    };
  }, [complete, language, source]);

  const shown: { svg?: string; error?: string } | null = interrupted
    ? { error: "This block was cut off before it finished, so it is shown as code." }
    : result;

  return (
    <RichCodeBlockCard
      kind="svg"
      language={language}
      label={LABELS[language]}
      source={source}
      renderedSvg={shown?.svg}
      incomplete={!shown}
      {...(shown?.error
        ? { diagnostics: [{ severity: "error" as const, message: shown.error }] }
        : {})}
    />
  );
}
