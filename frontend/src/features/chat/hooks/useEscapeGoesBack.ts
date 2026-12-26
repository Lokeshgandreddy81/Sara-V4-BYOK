import { useEffect, useRef } from "react";

/** What closes itself when Escape is pressed. */
const OPEN_LAYERS = [
  '[role="dialog"][aria-modal="true"]',
  '[role="listbox"]',
  '[role="menu"]',
  '[aria-haspopup][aria-expanded="true"]',
  '[data-testid="branched-chat-side-pane"]',
  '[data-testid="agent-inspector-drawer"]',
  '[data-benchmark-modal="open"]',
  '[data-roadmap-detail-open="true"]',
].join();

const TEXT_FIELDS =
  'textarea, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"])';

/**
 * Escape goes back, unless something that is open takes it or the user is typing. What is open is
 * looked up before anyone else hears of the key, and whether somebody took it once all have. So it
 * doesn't matter in which order the listeners were added.
 */
export function useEscapeGoesBack(isActive: boolean, goBack: () => void): void {
  const goBackRef = useRef(goBack);
  useEffect(() => {
    goBackRef.current = goBack;
  });

  useEffect(() => {
    if (!isActive) return;
    let isTaken = false;
    const beforeOthers = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      isTaken =
        document.querySelector(OPEN_LAYERS) !== null ||
        (event.target instanceof Element && event.target.closest(TEXT_FIELDS) !== null);
    };
    const afterOthers = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isTaken) return;
      setTimeout(() => {
        if (!event.defaultPrevented) goBackRef.current();
      });
    };
    window.addEventListener("keydown", beforeOthers, true);
    window.addEventListener("keydown", afterOthers);
    return () => {
      window.removeEventListener("keydown", beforeOthers, true);
      window.removeEventListener("keydown", afterOthers);
    };
  }, [isActive]);
}
