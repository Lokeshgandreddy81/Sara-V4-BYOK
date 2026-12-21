import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

export interface LandingLeftRailProps {
  activeSection: string;
  onSectionClick: (sectionId: string) => void;
  activePage?: "home" | "product" | "pricing";
  viewMode?: "human" | "agent";
  onViewModeChange?: (mode: "human" | "agent") => void;
  sections?: Array<{ id: string; label: string }>;
}

export const LandingLeftRail: React.FC<LandingLeftRailProps> = ({
  activeSection,
  onSectionClick,
  activePage = "home",
  viewMode = "human",
  onViewModeChange,
  sections: sectionLinks,
}) => {
  const navigate = useNavigate();
  const isAgent = viewMode === "agent";

  const defaultSections = [
    { id: "top", label: "Mission" },
    { id: "what", label: "What we do" },
    { id: "production", label: "In production" },
    { id: "questions", label: "Questions" },
    { id: "writing", label: "Writing" },
  ];
  const sections = sectionLinks ?? defaultSections;
  const primaryLinks = [
    {
      label: "Home",
      current: activePage === "home",
      onClick: () => (activePage === "home" ? onSectionClick("top") : navigate("/")),
    },
    { label: "Product", current: activePage === "product", onClick: () => navigate("/features") },
    { label: "Pricing", current: activePage === "pricing", onClick: () => navigate("/pricing") },
  ];
  const activeLinkIndex = primaryLinks.findIndex(({ current }) => current);
  const [indicatorIndex, setIndicatorIndex] = useState(() => {
    try {
      const previousIndex = Number(window.sessionStorage.getItem("sara:landing-nav-origin-v2"));
      return Number.isInteger(previousIndex) &&
        previousIndex >= 0 &&
        previousIndex < primaryLinks.length
        ? previousIndex
        : activeLinkIndex;
    } catch {
      return activeLinkIndex;
    }
  });

  useEffect(() => {
    if (indicatorIndex === activeLinkIndex) return;
    let frame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(() => setIndicatorIndex(activeLinkIndex));
    });
    try {
      window.sessionStorage.removeItem("sara:landing-nav-origin-v2");
    } catch {
      // The transition still works when storage is unavailable within the page.
    }
    return () => {
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(frame);
    };
  }, [activeLinkIndex, indicatorIndex]);

  return (
    <aside className="rail rail-toc hidden lg:flex w-[208px] shrink-0 sticky top-0 flex-col pt-14 pb-12 select-none">
      {/* Sara brand */}
      <a
        href="#top"
        onClick={(e) => {
          e.preventDefault();
          onSectionClick("top");
        }}
        className={`group inline-flex w-fit items-center gap-2 no-underline transition select-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0562ef] ${
          isAgent ? "text-white" : "text-[#0b1015]"
        }`}
        aria-label="Sara Home"
      >
        <img
          src="/logos/brand-logo.png"
          alt="Sara"
          className={`h-6 w-6 object-contain shrink-0 transition-[filter] duration-300 ${
            isAgent ? "brightness-0 invert" : ""
          }`}
        />
        <img
          src="/logos/sara-wordmark.svg"
          alt="SARA"
          className={`h-4 w-auto object-contain transition-[filter] duration-300 ${
            isAgent ? "brightness-0 invert" : ""
          }`}
        />
      </a>

      {/* Human / Agent format switcher */}
      <div
        role="group"
        aria-label="Choose Sara experience"
        className={`mt-7 inline-flex w-fit items-center border p-[3px] gap-[2px] text-[12px] font-medium leading-[16px] transition-colors duration-300 ${
          isAgent ? "border-white/15 bg-white/[0.06]" : "border-[#d8dadd] bg-[#f3f4f5]"
        }`}
      >
        <button
          type="button"
          onClick={() => onViewModeChange?.("human")}
          aria-pressed={viewMode === "human"}
          className={`h-8 min-w-[62px] px-3 transition-all duration-200 flex items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0562ef] ${
            viewMode === "human"
              ? "bg-white text-[#0b1015] font-semibold shadow-[0_1px_3px_#0b10151f]"
              : isAgent
                ? "text-[#9fb0ca] hover:bg-white/10 hover:text-white"
                : "text-[#555b62] hover:bg-white/70"
          } ${onViewModeChange ? "cursor-pointer" : "cursor-default"}`}
        >
          Human
        </button>
        <button
          type="button"
          onClick={() => onViewModeChange?.("agent")}
          aria-pressed={viewMode === "agent"}
          className={`h-8 min-w-[62px] px-3 transition-all duration-300 ease-out flex items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0562ef] ${
            viewMode === "agent"
              ? "bg-[#0562ef] text-white font-semibold shadow-[0_1px_10px_rgba(5,98,239,0.45)]"
              : "text-[#555b62] hover:bg-[#0562ef12] hover:text-[#0562ef]"
          } cursor-pointer`}
          title="Preview Agent mode"
        >
          Agent
        </button>
      </div>

      {/* Primary site navigation */}
      <nav
        aria-label="Main navigation"
        className="relative mt-10 flex flex-col items-stretch gap-1 text-[15px] leading-5 tracking-[-0.01em] font-normal"
      >
        {activeLinkIndex >= 0 && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 top-0 h-10 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
              isAgent ? "bg-[#60a5fa]/15" : "bg-[#0562ef]/[0.055]"
            }`}
            style={{ transform: `translateY(${indicatorIndex * 44}px)` }}
          />
        )}
        {primaryLinks.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => {
              if (!item.current) {
                try {
                  window.sessionStorage.setItem(
                    "sara:landing-nav-origin-v2",
                    String(activeLinkIndex)
                  );
                } catch {
                  // Navigation remains available when storage is unavailable.
                }
              }
              item.onClick();
            }}
            aria-current={item.current ? "page" : undefined}
            className={`relative z-10 flex min-h-10 w-full items-center gap-3 px-3 text-left transition-colors duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0562ef] motion-reduce:transition-none ${
              item.current
                ? isAgent
                  ? "text-white font-medium"
                  : "text-[#0b1015] font-medium"
                : isAgent
                  ? "text-[#9fb0ca] hover:text-white"
                  : "text-[#555b62] hover:text-[#0b1015]"
            }`}
          >
            {item.label}
          </button>
        ))}
        <a
          href="/docs"
          className={`group flex min-h-10 w-full items-center gap-2 px-3 text-[15px] no-underline transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0562ef] ${
            isAgent
              ? "text-[#9fb0ca] hover:bg-white/[0.06] hover:text-white"
              : "text-[#555b62] hover:bg-[#0b101505] hover:text-[#0b1015]"
          }`}
        >
          <span>Docs</span>
          <span
            aria-hidden="true"
            className={`text-[13px] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${
              isAgent ? "text-[#7d93b8]" : "text-[#858b92]"
            }`}
          >
            ↗
          </span>
        </a>
      </nav>

      {/* Divider before page sections */}
      <div
        className="my-7 h-px w-full"
        style={{
          background: isAgent
            ? "repeating-linear-gradient(90deg, rgba(255,255,255,0.16) 0 4px, transparent 4px 8px)"
            : "repeating-linear-gradient(90deg, #0b10151a 0 4px, transparent 4px 8px)",
        }}
      />

      {/* On-page section navigation */}
      <div className="relative flex flex-col items-start w-full">
        <span
          className={`font-mono text-[10px] font-medium tracking-[0.12em] uppercase leading-[14px] mb-4 ${
            isAgent ? "text-[#7d93b8]" : "text-[#737981]"
          }`}
        >
          On this page
        </span>

        <div
          className={`relative flex flex-col w-full border-l ${
            isAgent ? "border-white/15" : "border-[#d9dcdf]"
          }`}
        >
          {sections.map((sec) => {
            const isActive = activeSection === sec.id;
            return (
              <div key={sec.id} className="relative w-full">
                <button
                  type="button"
                  onClick={() => onSectionClick(sec.id)}
                  aria-current={isActive ? "location" : undefined}
                  className={`group relative -ml-px flex min-h-10 w-[calc(100%+1px)] items-center border-l-2 pl-4 pr-2 text-[13px] leading-5 transition-colors duration-150 cursor-pointer text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0562ef] ${
                    isActive
                      ? isAgent
                        ? "border-[#60a5fa] text-white font-medium"
                        : "border-[#0562ef] text-[#111418] font-medium"
                      : isAgent
                        ? "border-transparent text-[#9fb0ca] hover:border-white/40 hover:text-white"
                        : "border-transparent text-[#697078] hover:border-[#9ca3aa] hover:text-[#111418]"
                  }`}
                >
                  {sec.label}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
};
