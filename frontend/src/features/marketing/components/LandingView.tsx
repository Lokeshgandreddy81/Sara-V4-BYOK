import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePrefersReducedMotion } from "../../../app/hooks/usePrefersReducedMotion";
import { LandingNavbar } from "./landing/LandingNavbar";
import { SaraFooter } from "./landing/SaraFooter";
import { LandingLeftRail } from "./landing/LandingLeftRail";

export interface LandingViewProps {
  onGetStarted?: () => void;
}

const agentSections = [
  { id: "top", label: "SARA V5" },
  { id: "agent-mission-vision", label: "Mission & Vision" },
  { id: "agent-capabilities", label: "What it can do" },
  { id: "agent-principles", label: "How we’re building it" },
];

const agentImages = [
  { src: "/img/agent-carousel/forest-mist.jpg", alt: "Blue mist drifting over a forest canopy" },
  {
    src: "/img/agent-carousel/alpine-panorama.jpg",
    alt: "Blue-toned alpine peaks rising above the clouds",
  },
  { src: "/img/agent-carousel/mountain-valley.jpg", alt: "A misty mountain valley at blue hour" },
  {
    src: "/img/agent-carousel/blossom-branch.jpg",
    alt: "Blue blossoms on a branch against a midnight sky",
  },
  { src: "/img/agent-carousel/blue-petals.jpg", alt: "Close-up of vivid blue flower petals" },
  {
    src: "/img/agent-carousel/cobalt-flower.jpg",
    alt: "A cobalt flower against a soft blue background",
  },
];

interface SaraImageCarouselProps {
  ariaLabel: string;
  aspectClassName: string;
  reducedMotion: boolean;
}

const SaraImageCarousel: React.FC<SaraImageCarouselProps> = ({
  ariaLabel,
  aspectClassName,
  reducedMotion,
}) => {
  const [activeImage, setActiveImage] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    if (reducedMotion || isPaused) return;
    const timer = window.setInterval(() => {
      setActiveImage((current) => (current + 1) % agentImages.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [isPaused, reducedMotion]);

  useEffect(() => {
    const nextImage = new Image();
    nextImage.src = agentImages[(activeImage + 1) % agentImages.length].src;
  }, [activeImage]);

  return (
    <div
      className={`relative w-full ${aspectClassName} overflow-hidden bg-[#071b3f]`}
      style={{
        backgroundImage: 'url("/img/agent-carousel/forest-mist.jpg")',
        backgroundPosition: "center",
        backgroundSize: "cover",
      }}
      role="region"
      aria-label={ariaLabel}
      aria-roledescription="carousel"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsPaused(false);
      }}
    >
      {agentImages.map((image, index) => (
        <img
          key={image.src}
          src={image.src}
          alt={image.alt}
          aria-hidden={index !== activeImage}
          loading={index === 0 ? "eager" : "lazy"}
          fetchPriority={index === activeImage ? "high" : "auto"}
          decoding="async"
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ease-in-out motion-reduce:transition-none ${index === activeImage ? `agent-slide-motion agent-slide-motion-${index + 1} opacity-100` : "pointer-events-none opacity-0"}`}
        />
      ))}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#040917]/75 via-transparent to-transparent"
      />
      <div className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-between gap-4 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="shrink-0 whitespace-nowrap font-mono text-[10px] tabular-nums tracking-[0.14em] text-white/80">
            {String(activeImage + 1).padStart(2, "0")} /{" "}
            {String(agentImages.length).padStart(2, "0")}
          </span>
          <span
            aria-hidden="true"
            className="hidden sm:inline-block h-2.5 w-px shrink-0 bg-white/25"
          />
          <span className="hidden sm:inline truncate text-[11px] tracking-[-0.005em] text-white/70">
            {agentImages[activeImage]?.alt}
          </span>
        </div>
        <div
          className="flex shrink-0 items-center gap-1"
          role="tablist"
          aria-label="Select preview slide"
        >
          {agentImages.map((image, index) => {
            const isCurrent = index === activeImage;
            return (
              <button
                key={image.src}
                type="button"
                role="tab"
                aria-selected={isCurrent}
                aria-label={`Show slide ${index + 1}: ${image.alt}`}
                onClick={() => setActiveImage(index)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight") {
                    e.preventDefault();
                    setActiveImage((activeImage + 1) % agentImages.length);
                  } else if (e.key === "ArrowLeft") {
                    e.preventDefault();
                    setActiveImage((activeImage - 1 + agentImages.length) % agentImages.length);
                  }
                }}
                style={{ minWidth: 0, minHeight: 0 }}
                className="flex h-6 items-center justify-center bg-transparent px-1 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#60a5fa]"
              >
                <span
                  aria-hidden="true"
                  className={`block h-1.5 rounded-full transition-all duration-300 ${
                    isCurrent ? "w-5 bg-[#60a5fa]" : "w-1.5 bg-white/40 hover:bg-white/70"
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>
      {!reducedMotion && (
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 z-20 h-[2px] bg-white/10">
          <div
            key={activeImage}
            className="agent-carousel-progress h-full w-full bg-[#60a5fa]"
            style={{ animationPlayState: isPaused ? "paused" : "running" }}
          />
        </div>
      )}
    </div>
  );
};

const capabilities = [
  {
    number: "01",
    tag: "Reasoning",
    title: "Learn with grounded context",
    description:
      "Break down dense chapters, connect concepts across your materials, and trace every claim back to its exact source.",
    pills: ["Source Citations", "First Principles"],
    sampleInput: "Explain entropy from Ch. 4 with equations",
    sampleOutput: "3 source-pinned derivations · 2 intuition checks",
  },
  {
    number: "02",
    tag: "Engineering",
    title: "Build and ship with code",
    description:
      "Plan multi-file changes, inspect live diffs, run checks, and understand every line before you accept it.",
    pills: ["Multi-File Edits", "Verified Diffs"],
    sampleInput: "Refactor auth state & add session tests",
    sampleOutput: "2 files updated · typecheck & tests passing",
  },
  {
    number: "03",
    tag: "Synthesis",
    title: "Create in richer forms",
    description:
      "Transform raw notes and ideas into structured writing, diagrams, visuals, and interactive interfaces.",
    pills: ["Diagrams", "Interactive UI"],
    sampleInput: "Turn lecture notes into a system diagram",
    sampleOutput: "Interactive architecture map · exportable artifact",
  },
  {
    number: "04",
    tag: "Assurance",
    title: "Review before you rely",
    description:
      "See what informed each step, surface open uncertainty, and approve consequential actions on your terms.",
    pills: ["Step Audits", "Explicit Approval"],
    sampleInput: "Audit migration before applying to DB",
    sampleOutput: "Diff preview · 0 destructive ops · awaiting approval",
  },
];

const executionSteps = [
  {
    step: "01",
    label: "Understand",
    detail: "Ground in sources",
    summary:
      "Reads your chapters, files, and constraints first—mapping key concepts and open questions before taking action.",
    checkpoint: "Source map & context summary",
  },
  {
    step: "02",
    label: "Plan",
    detail: "Decompose steps",
    summary:
      "Breaks complex study or engineering goals into small, inspectable steps with clear scope and dependencies.",
    checkpoint: "Reviewable step-by-step plan",
  },
  {
    step: "03",
    label: "Execute",
    detail: "Build & synthesize",
    summary:
      "Works across code, diagrams, and structured explanations while keeping every intermediate change visible.",
    checkpoint: "Live diffs & generated artifacts",
  },
  {
    step: "04",
    label: "Verify",
    detail: "Review & approve",
    summary:
      "Runs checks, cites sources, and surfaces uncertainty so you decide what gets kept, refined, or shipped.",
    checkpoint: "Explicit user approval",
  },
];

const AgentPreview: React.FC<{ reducedMotion: boolean }> = ({ reducedMotion }) => {
  const [activeLoopStep, setActiveLoopStep] = useState(0);
  const [activeCapability, setActiveCapability] = useState(0);
  const currentLoop = executionSteps[activeLoopStep];
  const currentCapability = capabilities[activeCapability];
  return (
    <div className="w-full">
      <section id="top" className="scroll-mt-16 border-b border-white/10 pb-12 sm:pb-14">
        <div className="mb-6 flex flex-wrap items-center gap-3 font-mono text-[10px] font-medium uppercase tracking-[0.14em]">
          <span className="inline-flex items-center gap-2 text-[#60a5fa]">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#60a5fa]" />
            SARA V5
          </span>
          <span aria-hidden="true" className="h-3 w-px bg-white/20" />
          <span className="text-[#8fa3c4] tabular-nums">Dec 7 · 7:00 PM – 8:30 PM IST</span>
        </div>
        <h1 className="m-0 max-w-[15ch] text-[38px] font-normal leading-[1.04] tracking-[-0.04em] text-[#f4f7fc] sm:text-[48px]">
          Today, we introduce SARA V5.
        </h1>
        <p className="mb-0 mt-5 max-w-[36em] text-[17px] leading-[1.6] tracking-[-0.01em] text-[#a6b7d4] sm:text-[18px]">
          From deep learning and source-grounded reasoning to building code, creating visual
          explanations, and shipping finished projects—SARA V5 carries the work forward with clear
          steps and you in control.
        </p>

        {/* Architectural Summary Strip */}
        <dl className="m-0 mt-7 grid grid-cols-1 gap-4 border-y border-white/10 py-4 sm:grid-cols-3 sm:gap-6">
          <div>
            <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7d93b8]">
              Architecture
            </dt>
            <dd className="m-0 mt-1 text-[13.5px] font-medium text-[#e5edf9]">Agentic Workspace</dd>
          </div>
          <div>
            <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7d93b8]">
              Scope
            </dt>
            <dd className="m-0 mt-1 text-[13.5px] font-medium text-[#e5edf9]">
              Learn · Build · Create
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7d93b8]">
              Agency
            </dt>
            <dd className="m-0 mt-1 text-[13.5px] font-medium text-[#e5edf9]">Human-in-the-Loop</dd>
          </div>
        </dl>

        <figure className="relative mt-8 w-full overflow-hidden border border-[#60a5fa]/25 bg-[#071b3f] shadow-[0_32px_80px_-20px_rgba(2,10,32,0.92),0_0_52px_-14px_rgba(5,98,239,0.28)] ring-1 ring-inset ring-white/10">
          <SaraImageCarousel
            ariaLabel="Sara V5 Agent visual preview"
            aspectClassName="aspect-[16/9]"
            reducedMotion={reducedMotion}
          />
        </figure>
      </section>

      <section
        id="agent-mission-vision"
        className="scroll-mt-16 border-b border-white/10 py-12 sm:py-16"
        aria-labelledby="agent-mission-vision-heading"
      >
        <p className="mb-2 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#60a5fa]">
          Mission &amp; Vision
        </p>
        <h2
          id="agent-mission-vision-heading"
          className="m-0 max-w-[24ch] text-[28px] font-normal leading-[1.15] tracking-[-0.03em] text-[#f4f7fc] sm:text-[32px]"
        >
          The next chapter isn’t just an update. It’s a new direction.
        </h2>

        <div className="mt-9 divide-y divide-white/10 border-y border-white/10">
          <article className="group grid grid-cols-1 gap-3 py-7 transition-colors duration-200 hover:bg-white/[0.015] sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-8 sm:py-8">
            <div className="flex items-baseline gap-3 sm:block">
              <span className="font-mono text-[10px] tabular-nums tracking-[0.14em] text-[#60a5fa] transition-colors group-hover:text-[#93c5fd]">
                01
              </span>
              <p className="m-0 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#7d93b8] sm:mt-1.5">
                Our Mission
              </p>
            </div>
            <div>
              <h3 className="m-0 text-[19px] font-normal leading-[1.35] tracking-[-0.02em] text-[#f4f7fc] sm:text-[21px]">
                Make AI a catalyst for human capability, not a replacement for human thought.
              </h3>
              <p className="mb-0 mt-3 max-w-[44ch] text-[14.5px] leading-[1.65] text-[#9fb0ca]">
                Most tools optimize for the fastest answer and leave the learner behind. Our mission
                is to put an active thinking partner in every student’s hands—one that sharpens how
                they reason, deepens what they understand, and strengthens what they can build on
                their own.
              </p>
            </div>
          </article>

          <article className="group grid grid-cols-1 gap-3 py-7 transition-colors duration-200 hover:bg-white/[0.015] sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-8 sm:py-8">
            <div className="flex items-baseline gap-3 sm:block">
              <span className="font-mono text-[10px] tabular-nums tracking-[0.14em] text-[#60a5fa] transition-colors group-hover:text-[#93c5fd]">
                02
              </span>
              <p className="m-0 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#7d93b8] sm:mt-1.5">
                Our Vision
              </p>
            </div>
            <div>
              <h3 className="m-0 text-[19px] font-normal leading-[1.35] tracking-[-0.02em] text-[#f4f7fc] sm:text-[21px]">
                A world where every curious mind can turn understanding into creation.
              </h3>
              <p className="mb-0 mt-3 max-w-[44ch] text-[14.5px] leading-[1.65] text-[#9fb0ca]">
                We’re building toward a future where learning and making are no longer
                separated—where anyone with a question has the agency, clarity, and momentum to
                carry an idea from first principles to reality.
              </p>
            </div>
          </article>
        </div>
      </section>

      <section
        id="agent-capabilities"
        className="scroll-mt-16 border-b border-white/10 py-12 sm:py-16"
        aria-labelledby="agent-capabilities-heading"
      >
        <p className="mb-2 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#60a5fa]">
          What we’re building towards
        </p>
        <h2
          id="agent-capabilities-heading"
          className="m-0 max-w-[24ch] text-[28px] font-normal leading-[1.15] tracking-[-0.03em] text-[#f4f7fc] sm:text-[32px]"
        >
          One task, carried from question to result.
        </h2>
        <p className="mb-0 mt-3 max-w-[38em] text-[15px] leading-[1.65] text-[#9fb0ca] sm:text-[16px]">
          SARA V5 moves beyond static Q&amp;A—adapting to what you’re studying, engineering, or
          designing so every step stays connected.
        </p>

        <div
          role="tablist"
          aria-label="SARA V5 capabilities"
          className="mt-9 grid grid-cols-1 border-y border-white/10 sm:grid-cols-2"
        >
          {capabilities.map(({ number, tag, title, description, pills }, idx) => {
            const isSelected = idx === activeCapability;
            return (
              <button
                key={title}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveCapability(idx)}
                className={`group relative flex flex-col justify-between border-white/10 py-6 text-left transition-colors duration-200 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#60a5fa] sm:py-7 ${
                  isSelected ? "bg-white/[0.04]" : "hover:bg-white/[0.02]"
                } ${idx % 2 === 0 ? "sm:pr-7 sm:border-r" : "sm:pl-7"} ${
                  idx < 2 ? "border-b" : idx === 2 ? "border-b sm:border-b-0" : ""
                }`}
              >
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#0562ef] via-[#60a5fa] to-transparent"
                  />
                )}
                <div>
                  <div className="mb-3 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.14em]">
                    <span className={isSelected ? "text-[#93c5fd]" : "text-[#60a5fa]"}>{tag}</span>
                    <span className="tabular-nums text-[#5b7094]">{number}</span>
                  </div>
                  <h3 className="m-0 text-[16.5px] font-medium tracking-[-0.015em] text-[#f4f7fc]">
                    {title}
                  </h3>
                  <p className="mb-0 mt-2 text-[14px] leading-[1.6] text-[#9fb0ca]">
                    {description}
                  </p>
                </div>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {pills.map((pill) => (
                    <span
                      key={pill}
                      className="rounded-full bg-[#0562ef]/15 px-2.5 py-0.5 font-mono text-[10px] tracking-[0.04em] text-[#93c5fd]"
                    >
                      {pill}
                    </span>
                  ))}
                </div>
              </button>
            );
          })}
        </div>

        {/* Live Capability Trace Bar */}
        <div
          role="tabpanel"
          aria-label={`${currentCapability.tag} capability example`}
          className="mt-4 flex flex-col gap-2 border border-white/10 bg-[#08132d]/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
        >
          <div className="flex min-w-0 items-center gap-2.5 text-[13px]">
            <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.12em] text-[#60a5fa]">
              {currentCapability.number} · {currentCapability.tag}
            </span>
            <span aria-hidden="true" className="text-white/25">
              /
            </span>
            <span className="truncate text-[#cbd5e1]">“{currentCapability.sampleInput}”</span>
          </div>
          <span className="shrink-0 font-mono text-[10.5px] tracking-[0.03em] text-[#93c5fd]">
            → {currentCapability.sampleOutput}
          </span>
        </div>
      </section>

      <section
        id="agent-principles"
        className="scroll-mt-16 py-12 sm:py-16"
        aria-labelledby="agent-principles-heading"
      >
        <p className="mb-2 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#60a5fa]">
          How we’re building it
        </p>
        <h2
          id="agent-principles-heading"
          className="m-0 max-w-[24ch] text-[28px] font-normal leading-[1.15] tracking-[-0.03em] text-[#f4f7fc] sm:text-[32px]"
        >
          Student agency comes first.
        </h2>
        <p className="mb-0 mt-3 max-w-[38em] text-[15px] leading-[1.65] text-[#9fb0ca] sm:text-[16px]">
          SARA V5 is engineered to help students grow into stronger thinkers and makers—not simply
          automate work on their behalf.
        </p>

        {/* Interactive Execution Track */}
        <div aria-label="SARA V5 execution loop" className="relative mt-9">
          <div className="relative">
            <div
              aria-hidden="true"
              className="hidden sm:block absolute left-2 right-2 top-[7px] h-px bg-white/10"
            />
            <div
              aria-hidden="true"
              className="hidden sm:block absolute left-2 top-[7px] h-px bg-gradient-to-r from-[#0562ef] to-[#60a5fa] transition-all duration-300"
              style={{ width: `${(activeLoopStep / (executionSteps.length - 1)) * 75}%` }}
            />
            <div
              role="tablist"
              aria-label="SARA V5 execution stages"
              className="grid grid-cols-2 gap-4 sm:grid-cols-4 sm:gap-4"
            >
              {executionSteps.map(({ step, label, detail }, idx) => {
                const isActive = idx === activeLoopStep;
                const isPassed = idx <= activeLoopStep;
                return (
                  <button
                    key={step}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveLoopStep(idx)}
                    className="group relative text-left cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#60a5fa]"
                  >
                    <div className="mb-3 flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={`h-3.5 w-3.5 rounded-full border flex items-center justify-center transition-colors duration-200 bg-[#060e22] ${
                          isPassed
                            ? "border-[#60a5fa]"
                            : "border-white/25 group-hover:border-white/50"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full transition-all duration-200 ${
                            isActive
                              ? "bg-[#60a5fa] scale-110 shadow-[0_0_8px_#60a5fa]"
                              : isPassed
                                ? "bg-[#60a5fa]/70"
                                : "bg-white/25 group-hover:bg-white/50"
                          }`}
                        />
                      </span>
                      <span
                        className={`font-mono text-[10px] tabular-nums tracking-[0.12em] transition-colors ${
                          isActive
                            ? "text-[#93c5fd]"
                            : "text-[#60a5fa]/75 group-hover:text-[#93c5fd]"
                        }`}
                      >
                        {step}
                      </span>
                    </div>
                    <span
                      className={`block text-[14.5px] font-medium transition-colors ${
                        isActive ? "text-white" : "text-[#cbd5e1] group-hover:text-white"
                      }`}
                    >
                      {label}
                    </span>
                    <span className="mt-0.5 block text-[12.5px] text-[#7d93b8]">{detail}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div
            role="tabpanel"
            aria-label={`${currentLoop.label} stage details`}
            className="mt-5 flex flex-col gap-2 border border-white/10 bg-white/[0.025] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
          >
            <p className="m-0 text-[13.5px] leading-[1.55] text-[#cbd5e1]">
              <span className="font-medium text-[#f4f7fc]">{currentLoop.label}:</span>{" "}
              {currentLoop.summary}
            </p>
            <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.1em] text-[#60a5fa]">
              Output · {currentLoop.checkpoint}
            </span>
          </div>
        </div>

        <div className="mt-8 grid grid-cols-1 border-y border-white/10 sm:grid-cols-2">
          {[
            [
              "01",
              "Learning first",
              "Reasoning steps stay legible so students build real intuition, not just collect answers.",
            ],
            [
              "02",
              "Connected context",
              "Sources, plans, codebases, and finished artifacts live together in one continuous workspace.",
            ],
            [
              "03",
              "Human-in-the-loop control",
              "Every action is visible and every result is reviewable, with you deciding what happens next.",
            ],
            [
              "04",
              "Privacy by architecture",
              "Zero training on student work, strict boundary isolation, and clear control over data access.",
            ],
          ].map(([num, title, description], idx) => (
            <article
              key={title}
              className={`grid grid-cols-[28px_minmax(0,1fr)] gap-x-3 border-white/10 py-6 sm:py-7 ${
                idx % 2 === 0 ? "sm:pr-7 sm:border-r" : "sm:pl-7"
              } ${idx < 2 ? "border-b" : idx === 2 ? "border-b sm:border-b-0" : ""}`}
            >
              <span className="pt-0.5 font-mono text-[10px] tabular-nums tracking-[0.08em] text-[#60a5fa]">
                {num}
              </span>
              <div>
                <h3 className="m-0 text-[15.5px] font-medium text-[#f4f7fc]">{title}</h3>
                <p className="mb-0 mt-2 text-[14px] leading-[1.6] text-[#9fb0ca]">{description}</p>
              </div>
            </article>
          ))}
        </div>

        <div className="mt-8 flex items-start gap-3 border-l-2 border-[#3b82f6] bg-[#0b1836]/75 px-4 py-3.5 text-[13px] leading-[1.6] text-[#cbd5e1]">
          <span aria-hidden="true" className="mt-[7px] h-1.5 w-1.5 shrink-0 bg-[#60a5fa]" />
          <p className="m-0">
            <span className="font-medium text-white">
              SARA V5 · Built for capability, designed for agency.
            </span>{" "}
            A new foundation for how students learn, reason, and create.
          </p>
        </div>
      </section>
    </div>
  );
};

export const LandingView: React.FC<LandingViewProps> = ({ onGetStarted }) => {
  const navigate = useNavigate();
  const reducedMotion = usePrefersReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  const [isScrolled, setIsScrolled] = useState(false);
  const [activeSection, setActiveSection] = useState("top");
  const [viewMode, setViewMode] = useState<"human" | "agent">("human");

  const scrollToSection = useCallback(
    (id: string) => {
      const container = containerRef.current;
      if (!container) return;
      const target = container.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
      if (!target) return;

      requestAnimationFrame(() => {
        target.scrollIntoView({
          behavior: reducedMotion ? "auto" : "smooth",
          block: "start",
        });
      });
    },
    [reducedMotion]
  );

  // Scrollspy to update active section in the left rail
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const sectionIds =
      viewMode === "agent"
        ? agentSections.map(({ id }) => id)
        : ["top", "what", "production", "questions", "writing"];
    const handleScrollSpy = () => {
      const scrollPos = container.scrollTop + 160;
      for (let i = sectionIds.length - 1; i >= 0; i--) {
        const id = sectionIds[i];
        const el = container.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
        if (el) {
          const top = el.offsetTop;
          if (scrollPos >= top) {
            setActiveSection(id);
            break;
          }
        }
      }
    };

    container.addEventListener("scroll", handleScrollSpy, { passive: true });
    handleScrollSpy();
    return () => container.removeEventListener("scroll", handleScrollSpy);
  }, [viewMode]);

  // Hash link resolver
  useEffect(() => {
    const scrollToHash = () => {
      const hash = window.location.hash.replace("#", "");
      if (!hash) return;
      scrollToSection(hash);
    };

    scrollToHash();
    window.addEventListener("hashchange", scrollToHash);
    return () => window.removeEventListener("hashchange", scrollToHash);
  }, [scrollToSection]);

  const handleStart = useCallback(() => {
    if (onGetStarted) {
      onGetStarted();
    } else {
      navigate("/chat");
    }
  }, [navigate, onGetStarted]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    setIsScrolled(e.currentTarget.scrollTop > 20);
  };

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className={`openedup-home relative h-full w-full overflow-y-auto overflow-x-hidden font-sans transition-colors duration-500 motion-reduce:transition-none ${
        viewMode === "agent"
          ? "bg-[#060e22] text-[#edf2fa] selection:bg-[#0562ef] selection:text-white"
          : "bg-white text-neutral-900 selection:bg-neutral-900 selection:text-white"
      }`}
      style={{
        scrollBehavior: reducedMotion ? "auto" : "smooth",
        fontFamily: 'Inter, "Geist", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      }}
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-0 transition-opacity duration-700 ease-out motion-reduce:transition-none ${
          viewMode === "agent" ? "opacity-100" : "opacity-0"
        }`}
        style={{
          background:
            "radial-gradient(ellipse 90% 52% at 58% 0%, rgba(11, 79, 214, 0.24), rgba(7, 27, 63, 0.08) 55%, transparent 82%)",
        }}
      />

      {/* Mobile Top Navbar (visible on mobile / tablet, hidden on desktop where left rail is present) */}
      <div className="lg:hidden">
        <LandingNavbar
          isScrolled={isScrolled}
          onGetStarted={handleStart}
          viewMode={viewMode}
          onViewModeChange={(mode) => {
            setViewMode(mode);
            setActiveSection("top");
            containerRef.current?.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
          }}
        />
      </div>

      {/* Two-column home layout */}
      <div className="relative z-10 mx-auto flex w-full max-w-[956px] justify-center px-4 sm:px-6 lg:px-0 lg:grid lg:grid-cols-[208px_minmax(0,640px)] lg:gap-x-[108px] items-start">
        {/* Column divider */}
        <div
          aria-hidden="true"
          className={`hidden lg:block pointer-events-none absolute inset-y-0 left-[264px] w-px transition-colors duration-500 ${
            viewMode === "agent" ? "bg-white/10" : "bg-[#0b10151a]"
          }`}
        />

        {/* Page navigation */}
        <LandingLeftRail
          activeSection={activeSection}
          onSectionClick={scrollToSection}
          viewMode={viewMode}
          onViewModeChange={(mode) => {
            setViewMode(mode);
            setActiveSection(mode === "agent" ? "top" : "top");
            containerRef.current?.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
          }}
          sections={viewMode === "agent" ? agentSections : undefined}
        />

        {/* Home content */}
        <main id="top" className="w-full max-w-[640px] pt-16 pb-24 select-none pointer-events-auto">
          <div key={viewMode} className={reducedMotion ? undefined : "landing-mode-reveal"}>
            {viewMode === "agent" ? (
              <AgentPreview reducedMotion={reducedMotion} />
            ) : (
              <>
                {/* Hero Section */}
                <section className="relative w-full">
                  <div className="flex flex-col items-start text-left">
                    <p className="mb-5 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[#0562ef]">
                      A workspace for students
                    </p>

                    <h1
                      className="text-[36px] sm:text-[40px] lg:text-[40px] font-normal tracking-[-0.035em] text-[#0b1015] leading-[1.12] antialiased [text-wrap:balance]"
                      style={{ fontWeight: 400 }}
                    >
                      AI can answer a question. Learning takes a place to keep going.
                    </h1>

                    <p
                      className="mt-[24px] text-[17px] sm:text-[18px] text-[#5f6368] tracking-[-0.008em] leading-[1.55] max-w-[32em] font-normal antialiased"
                      style={{ fontWeight: 400 }}
                    >
                      Sara brings class materials, questions, and projects into one workspace—so
                      students can understand the source, develop skills, and carry ideas through to
                      work of their own.
                    </p>

                    <div className="mt-[32px] flex flex-wrap items-center gap-3.5">
                      <button
                        type="button"
                        onClick={handleStart}
                        className="relative inline-flex h-[46px] min-w-[218px] items-center gap-3.5 rounded-none bg-[#0562ef] p-[2px] pr-[14px] text-[12.5px] font-medium uppercase tracking-[0.06em] text-[#fffbf5] transition-transform active:scale-[0.985] cursor-pointer select-none"
                        style={{ fontFamily: 'var(--font-mono, "Geist Mono", monospace)' }}
                      >
                        <span className="flex h-[40px] w-[40px] shrink-0 items-center justify-center bg-white text-[#0562ef]">
                          <img
                            src="/logos/brand-logo.png"
                            alt="Sara"
                            className="h-4 w-4 object-contain"
                          />
                        </span>
                        <span className="flex-1 text-center font-medium">START WITH SARA</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollToSection("what")}
                        className="relative inline-flex h-[46px] items-center justify-center gap-3 rounded-none bg-[#0562ef12] px-[14px] py-[1px] text-[12.5px] font-medium uppercase tracking-[0.06em] text-[#0b1015] hover:bg-[#0562ef1c] transition-colors cursor-pointer select-none"
                        style={{ fontFamily: 'var(--font-mono, "Geist Mono", monospace)' }}
                      >
                        <span>EXPLORE THE PRODUCT</span>
                      </button>
                    </div>

                    <p className="mt-4 text-[12px] leading-5 text-[#737981]">
                      Bring a supported provider key. Provider usage may cost extra.
                    </p>

                    {/* Human experience keeps the original cinematic product video. */}
                    <figure
                      className="mt-8 mb-12 overflow-hidden rounded-none bg-[#0562ef] aspect-[2/1] w-full relative"
                      style={{ outline: "1px solid rgba(0,0,0,0.1)", outlineOffset: "-1px" }}
                    >
                      <video
                        autoPlay={!reducedMotion}
                        loop={!reducedMotion}
                        muted
                        playsInline
                        preload={reducedMotion ? "none" : "metadata"}
                        poster="/videos/hero-poster.jpg"
                        className="h-full w-full object-cover"
                      >
                        <source src="/videos/hero-bg.mp4" type="video/mp4" />
                      </video>
                      <div className="absolute inset-0 bg-neutral-950/10 pointer-events-none" />
                    </figure>

                    {/* Sara's problem statement and product promise. */}
                    <div className="mb-12 border-y border-neutral-200 py-7 text-left">
                      <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.08em] text-neutral-500">
                        Our mission
                      </p>
                      <h2 className="m-0 text-[23px] font-normal leading-[1.25] tracking-[-0.02em] text-[#111418]">
                        Put a place to learn, grow, and create in every student’s hands.
                      </h2>
                      <p className="mb-0 mt-3 max-w-[38em] text-[15px] leading-[1.65] text-[#5f6368] sm:text-[16px]">
                        Students deserve AI that helps them become more capable, not just faster at
                        finding answers. Sara brings learning and making together so students can
                        study deeply, build real skills, and turn ideas into work of their own—with
                        control over their learning and personal information.
                      </p>
                    </div>

                    <section
                      id="what"
                      className="w-full mb-12 scroll-mt-16"
                      aria-labelledby="what-heading"
                    >
                      <div className="mb-7">
                        <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.08em] text-neutral-500">
                          What Sara does
                        </p>
                        <h2
                          id="what-heading"
                          className="m-0 text-[24px] sm:text-[24px] font-normal tracking-[-0.02em] leading-[1.25] text-[#111418]"
                        >
                          Keep the work and its context together.
                        </h2>
                        <p className="mt-3 max-w-[560px] text-[16px] leading-[1.55] text-[#5f6368]">
                          Move from a question to a source-grounded answer, a reviewed expense, or a
                          code change in the same workspace.
                        </p>
                      </div>
                      <div className="divide-y divide-neutral-200 border-y border-neutral-200">
                        {[
                          {
                            title: "Understand",
                            items: [
                              [
                                "Long documents",
                                "Read PDFs by chapter, ask questions in context, and trace answers to their source pages.",
                              ],
                              [
                                "Receipts",
                                "Extract expense details, compare totals, and review likely duplicates against the original files.",
                              ],
                              [
                                "Intelligent UI",
                                "Explore suitable answers as diagrams, charts, tables, or timelines.",
                              ],
                            ],
                          },
                          {
                            title: "Create",
                            items: [
                              [
                                "Projects & artifacts",
                                "Keep files and conversations together; create, refine, and revisit useful work.",
                              ],
                              [
                                "Coding workflows",
                                "Inspect and edit code in an isolated workspace, then review the changes.",
                              ],
                            ],
                          },
                          {
                            title: "Grow",
                            items: [
                              [
                                "Learning roadmaps",
                                "Build skill paths from topics and checkpoints, then return to your progress.",
                              ],
                              [
                                "Scheduled work",
                                "Set recurring prompts and review their run history.",
                              ],
                              [
                                "Benchmarks",
                                "Compare models and coding agents with evaluation details and sources.",
                              ],
                            ],
                          },
                        ].map((group, groupIndex) => (
                          <div
                            key={group.title}
                            className="grid gap-3 py-5 sm:grid-cols-[112px_minmax(0,1fr)] sm:gap-6 sm:py-6"
                          >
                            <h3 className="m-0 font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-[#737981]">
                              <span className="mr-2 text-[#0562ef]">0{groupIndex + 1}</span>
                              {group.title}
                            </h3>
                            <div className="divide-y divide-neutral-100">
                              {group.items.map(([title, description]) => (
                                <article
                                  key={title}
                                  className="grid gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(120px,0.75fr)_minmax(0,1.25fr)] sm:gap-5"
                                >
                                  <h4 className="m-0 text-[14px] font-medium tracking-[-0.01em] text-[#111418]">
                                    {title}
                                  </h4>
                                  <p className="m-0 text-[13px] leading-[1.55] text-[#5f6368] sm:text-[14px]">
                                    {description}
                                  </p>
                                </article>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  </div>
                </section>

                <section
                  id="production"
                  className="scroll-mt-16 w-full border-y border-neutral-200 py-12"
                  aria-labelledby="production-heading"
                >
                  <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.08em] text-neutral-500">
                    In production
                  </p>
                  <h2
                    id="production-heading"
                    className="m-0 text-[24px] sm:text-[24px] font-normal tracking-[-0.02em] leading-[1.25] text-[#111418]"
                  >
                    From source to something you can use.
                  </h2>
                  <p className="mb-0 mt-3 max-w-[560px] text-[16px] leading-[1.55] text-[#5f6368]">
                    Sara keeps the steps of a task connected: understand the material, shape a
                    useful result, and continue the work in context.
                  </p>
                  <ol className="mt-7 grid list-none gap-0 border-y border-neutral-200 p-0 sm:grid-cols-3 sm:divide-x sm:divide-neutral-200">
                    {[
                      {
                        title: "Read the source",
                        description:
                          "Open a long PDF, explore it by chapter, and follow answers back to their source pages.",
                      },
                      {
                        title: "See the structure",
                        description:
                          "Turn suitable answers into diagrams, charts, timelines, or comparison tables you can inspect.",
                      },
                      {
                        title: "Keep the thread",
                        description:
                          "Bring files and sessions into a project, return to that work, or schedule a prompt and review its runs.",
                      },
                    ].map((workflow, index) => (
                      <li
                        key={workflow.title}
                        className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-3 border-b border-neutral-200 py-5 last:border-b-0 sm:border-b-0 sm:px-5 sm:first:pl-0 sm:last:pr-0"
                      >
                        <span className="pt-0.5 font-mono text-[10px] text-[#0562ef]">
                          0{index + 1}
                        </span>
                        <div>
                          <h3 className="m-0 text-[14px] font-medium text-[#111418]">
                            {workflow.title}
                          </h3>
                          <p className="mb-0 mt-2 text-[13px] leading-[1.55] text-[#5f6368]">
                            {workflow.description}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </section>

                <section
                  id="questions"
                  className="scroll-mt-16 bg-white py-16 w-full"
                  aria-labelledby="questions-heading"
                >
                  <div className="flex flex-col items-start text-left">
                    <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.08em] text-neutral-500">
                      Questions
                    </p>
                    <h2
                      id="questions-heading"
                      className="m-0 text-[24px] sm:text-[24px] font-normal tracking-[-0.02em] leading-[1.25] text-[#111418]"
                    >
                      Clear answers about how Sara works.
                    </h2>
                    <div className="mt-7 w-full divide-y divide-neutral-200 border-y border-neutral-200">
                      {[
                        {
                          question: "Can I use my own model keys?",
                          answer:
                            "Yes. Saved provider keys are encrypted at rest and decrypted only for outbound requests.",
                        },
                        {
                          question: "How does Sara handle documents?",
                          answer:
                            "Text PDFs are parsed locally when possible. Scanned pages may be sent to your selected vision provider. Sara does not use uploaded documents to train foundation models.",
                        },
                        {
                          question: "Does Sara retain my documents?",
                          answer:
                            "Sara does not use uploaded documents to train foundation models. Some workflows send content to your selected model provider, whose data-handling terms also apply. We are building toward a no-retention model.",
                        },
                      ].map((item) => (
                        <article key={item.question} className="py-5">
                          <h3 className="m-0 text-[16px] font-medium text-[#111418]">
                            {item.question}
                          </h3>
                          <p className="mb-0 mt-2 text-[15px] leading-[1.55] text-[#5f6368]">
                            {item.answer}
                          </p>
                        </article>
                      ))}
                    </div>
                  </div>
                </section>

                <section
                  id="writing"
                  className="scroll-mt-16 bg-white py-16 w-full"
                  aria-labelledby="story-heading"
                >
                  <div className="flex flex-col items-start text-left">
                    <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.08em] text-neutral-500">
                      Writing
                    </p>
                    <h2
                      id="story-heading"
                      className="m-0 text-[24px] sm:text-[24px] font-normal tracking-[-0.02em] leading-[1.25] text-[#111418]"
                    >
                      Sara began with a simple question: how do you find the right thing to learn?
                    </h2>
                    <p className="mt-4 max-w-[560px] text-[16px] leading-[1.55] text-[#5f6368]">
                      The first Sara helped students find the right reading for a subject and
                      module. That grew into a larger idea: give people a place to bring the
                      material they work with, ask better questions of it, and keep useful context
                      close as they learn and build.
                    </p>
                  </div>
                </section>

                <section
                  id="careers"
                  className="scroll-mt-16 border-t border-neutral-200 py-16"
                  aria-labelledby="careers-heading"
                >
                  <h2
                    id="careers-heading"
                    className="m-0 text-[24px] sm:text-[24px] font-normal tracking-[-0.02em] leading-[1.25] text-[#111418]"
                  >
                    Careers
                  </h2>
                  <p className="mt-5 max-w-[640px] text-[17px] sm:text-[18px] leading-[1.55] text-[#111418]">
                    We’re a small team in Hyderabad, building Sara to put an all-round learning and
                    creation workspace in students’ hands. We want to help students learn deeply,
                    develop skills, explore ideas, and make things of their own—all in one
                    thoughtful place. If that is a problem you want to work on, we’d like to hear
                    from you.
                  </p>
                  <a
                    href="mailto:saraversion4@gmail.com?subject=Careers%20at%20Sara%20(Hyderabad)"
                    className="mt-7 inline-flex items-center gap-2 text-[16px] font-medium text-neutral-950 hover:underline"
                  >
                    Get in touch{" "}
                    <span aria-hidden="true" className="text-neutral-500">
                      ↗
                    </span>
                  </a>
                </section>

                {/* Bottom Call to Action Section */}
                <section className="relative isolate overflow-hidden rounded-none border border-neutral-200/80 bg-neutral-900 text-white min-h-[300px] flex flex-col items-center justify-center px-6 py-14 text-center select-none my-12">
                  <video
                    aria-hidden="true"
                    autoPlay={!reducedMotion}
                    loop={!reducedMotion}
                    muted
                    playsInline
                    poster="/videos/hero-poster.jpg"
                    className="absolute inset-0 h-full w-full object-cover"
                  >
                    <source src="/videos/hero-bg.mp4" type="video/mp4" />
                  </video>
                  <div aria-hidden="true" className="absolute inset-0 bg-black/65" />
                  <div className="relative z-10 flex flex-col items-center justify-center max-w-lg mx-auto">
                    <h2 className="m-0 text-[32px] sm:text-[36px] font-normal tracking-[-0.02em] text-white leading-[1.12]">
                      Start building with Sara
                    </h2>
                    <div className="mt-6 flex items-center justify-center">
                      <button
                        type="button"
                        onClick={handleStart}
                        className="inline-flex items-center justify-center rounded-full bg-white hover:bg-neutral-100 text-black px-6 py-2.5 text-[13.5px] font-medium shadow-sm transition-all hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
                      >
                        Get Started
                      </button>
                    </div>
                  </div>
                </section>

                {/* Footer Component */}
                <div className="mt-16 border-t border-neutral-200/80 pt-8">
                  <SaraFooter />
                </div>
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};
