import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { LandingNavbar } from "../components/landing/LandingNavbar";
import { LandingLeftRail } from "../components/landing/LandingLeftRail";
import { SaraFooter } from "../components/landing/SaraFooter";

const pricingSections = [
  { id: "today", label: "Today" },
  { id: "model-costs", label: "Model costs" },
  { id: "hosted-plans", label: "Hosted plans" },
  { id: "questions", label: "Questions" },
];

const pricingQuestions = [
  {
    question: "Is Sara free to use?",
    answer:
      "Sara does not currently publish or sell a paid subscription plan. To use model-powered features today, connect a supported provider with your own key; that provider may charge you for its model usage under its own terms.",
  },
  {
    question: "Does Sara charge me for model usage?",
    answer:
      "Sara has no hosted-model plan or subscription checkout available today. When you use your own provider key, model usage is billed by that provider, not by Sara. Any future Sara plans will clearly separate Sara’s price from provider charges.",
  },
  {
    question: "How much will a model request cost?",
    answer:
      "The provider sets the rate. It can vary by provider, model, and how much input and output the request uses. Check the provider’s current pricing and usage dashboard before running work that may be large.",
  },
  {
    question: "When will hosted plans be available?",
    answer:
      "Hosted plans are still in development. We will publish the plan price, included usage, and any limits before making a paid plan available.",
  },
];

export const PricingPage: React.FC = () => {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeSection, setActiveSection] = useState("today");

  const scrollToSection = useCallback((sectionId: string) => {
    const target = containerRef.current?.querySelector<HTMLElement>(`#${sectionId}`);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
    setActiveSection(sectionId);
  }, []);

  const handleScroll = useCallback(() => {
    const root = containerRef.current;
    if (!root) return;
    const threshold = root.getBoundingClientRect().top + 150;
    let current = "today";
    for (const section of pricingSections) {
      const element = root.querySelector<HTMLElement>(`#${section.id}`);
      if (element && element.getBoundingClientRect().top <= threshold) current = section.id;
    }
    setActiveSection(current);
  }, []);

  useEffect(() => {
    containerRef.current?.scrollTo({ top: 0 });
  }, []);

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className="openedup-home h-dvh w-full overflow-y-auto overflow-x-hidden bg-white font-sans text-[#111418] selection:bg-neutral-900 selection:text-white"
    >
      <div className="lg:hidden">
        <LandingNavbar onGetStarted={() => navigate("/chat")} />
      </div>

      <div className="relative mx-auto flex w-full max-w-[956px] justify-center px-4 sm:px-6 lg:grid lg:grid-cols-[208px_minmax(0,640px)] lg:gap-x-[108px] lg:px-0 items-start">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-[264px] hidden w-px bg-[#0b10151a] lg:block"
        />

        <LandingLeftRail
          activePage="pricing"
          activeSection={activeSection}
          onSectionClick={scrollToSection}
          sections={pricingSections}
        />

        <main className="w-full max-w-[640px] pt-28 pb-24 lg:pt-16 select-none pointer-events-auto">
          <section
            id="today"
            className="scroll-mt-20 border-b border-neutral-200 pb-10 lg:scroll-mt-16"
          >
            <h1 className="m-0 text-[36px] font-normal leading-[1.12] tracking-[-0.035em] text-[#111418] sm:text-[40px]">
              Know what you pay for.
            </h1>
            <p className="mb-0 mt-6 text-[17px] leading-[1.6] text-[#5f6368] sm:text-[18px]">
              Sara is built to make serious study and creative work accessible. Today, connect a
              model provider with your own key. The provider bills its model usage directly; Sara
              does not currently offer a paid subscription or hosted-model plan.
            </p>

            <div className="mt-8 border-y border-neutral-200">
              <div className="grid gap-2 border-b border-neutral-200 py-5 sm:grid-cols-[170px_minmax(0,1fr)] sm:gap-6">
                <h2 className="m-0 text-[15px] font-medium text-[#111418]">Sara today</h2>
                <p className="m-0 text-[15px] leading-[1.55] text-[#5f6368]">
                  No paid Sara plan or subscription checkout is available today.
                </p>
              </div>
              <div className="grid gap-2 border-b border-neutral-200 py-5 sm:grid-cols-[170px_minmax(0,1fr)] sm:gap-6">
                <h2 className="m-0 text-[15px] font-medium text-[#111418]">Model usage</h2>
                <p className="m-0 text-[15px] leading-[1.55] text-[#5f6368]">
                  Your selected provider sets the rates and charges for requests made with your key.
                </p>
              </div>
              <div className="grid gap-2 py-5 sm:grid-cols-[170px_minmax(0,1fr)] sm:gap-6">
                <h2 className="m-0 text-[15px] font-medium text-[#111418]">What comes next</h2>
                <p className="m-0 text-[15px] leading-[1.55] text-[#5f6368]">
                  Hosted Sara plans are in development. We will publish prices, usage, and limits
                  before launch.
                </p>
              </div>
            </div>
          </section>

          <section
            id="model-costs"
            className="scroll-mt-20 border-b border-neutral-200 py-10 lg:scroll-mt-16"
            aria-labelledby="model-costs-heading"
          >
            <h2
              id="model-costs-heading"
              className="m-0 text-[24px] font-normal leading-[1.25] tracking-[-0.02em] text-[#111418]"
            >
              Model costs depend on your provider
            </h2>
            <p className="mb-0 mt-3 text-[16px] leading-[1.6] text-[#5f6368]">
              Different models charge different rates, and longer requests can use more tokens. A
              document-heavy task may involve more input than a short question. Review the model
              rate and your provider’s usage dashboard to understand the cost before you begin.
            </p>
            <div className="mt-6 grid gap-0 divide-y divide-neutral-200 border-y border-neutral-200 sm:grid-cols-2 sm:divide-y-0 sm:gap-x-8">
              <div className="py-4 sm:border-b sm:border-neutral-200">
                <h3 className="m-0 text-[15px] font-medium text-[#111418]">Choose the model</h3>
                <p className="mb-0 mt-1.5 text-[14px] leading-[1.5] text-[#5f6368]">
                  Provider rates vary across models and can change over time.
                </p>
              </div>
              <div className="py-4 sm:border-b sm:border-neutral-200">
                <h3 className="m-0 text-[15px] font-medium text-[#111418]">Keep track of use</h3>
                <p className="mb-0 mt-1.5 text-[14px] leading-[1.5] text-[#5f6368]">
                  Your provider’s console is the source for current usage and billing.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate("/benchmarks")}
              className="mt-5 inline-flex items-center gap-1.5 text-[15px] font-medium text-[#111418] transition-colors hover:text-[#0562ef]"
            >
              Compare models and their listed rates <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          </section>

          <section
            id="hosted-plans"
            className="scroll-mt-20 border-b border-neutral-200 py-10 lg:scroll-mt-16"
            aria-labelledby="hosted-plans-heading"
          >
            <h2
              id="hosted-plans-heading"
              className="m-0 text-[24px] font-normal leading-[1.25] tracking-[-0.02em] text-[#111418]"
            >
              Hosted plans are being developed
            </h2>
            <p className="mb-0 mt-3 text-[16px] leading-[1.6] text-[#5f6368]">
              We want students to know what a plan includes before they commit: its price, model
              access, usage limits, and how their work is handled. Those details are not finalized,
              so we are not listing plan tiers or taking payment yet.
            </p>
            <p className="mb-0 mt-4 text-[14px] leading-[1.55] text-[#7a7f85]">
              Sara’s direction is a dependable place for the whole arc of student work, with costs
              and data practices explained plainly at every step.
            </p>
          </section>

          <section
            id="questions"
            className="scroll-mt-20 border-b border-neutral-200 py-10 lg:scroll-mt-16"
            aria-labelledby="pricing-questions-heading"
          >
            <h2
              id="pricing-questions-heading"
              className="m-0 text-[24px] font-normal leading-[1.25] tracking-[-0.02em] text-[#111418]"
            >
              Questions
            </h2>
            <div className="mt-5 divide-y divide-neutral-200 border-y border-neutral-200">
              {pricingQuestions.map((item) => (
                <details key={item.question} className="group py-4">
                  <summary className="cursor-pointer list-none text-[16px] font-medium text-[#111418] marker:hidden">
                    {item.question}
                  </summary>
                  <p className="mb-0 mt-3 text-[15px] leading-[1.6] text-[#5f6368]">
                    {item.answer}
                  </p>
                </details>
              ))}
            </div>
          </section>

          <section className="my-10 border-y border-neutral-200 py-8">
            <h2 className="m-0 text-[22px] font-normal leading-[1.25] tracking-[-0.02em] text-[#111418]">
              Start with the model you choose.
            </h2>
            <p className="mb-0 mt-3 text-[15px] leading-[1.6] text-[#5f6368]">
              Read how to connect a provider key, then check that provider’s current rates before
              using a model.
            </p>
            <button
              type="button"
              onClick={() => navigate("/docs")}
              className="mt-5 inline-flex items-center gap-1.5 text-[15px] font-medium text-[#111418] transition-colors hover:text-[#0562ef]"
            >
              Read the setup guide <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          </section>

          <div className="mt-12 border-t border-neutral-200 pt-8">
            <SaraFooter />
          </div>
        </main>
      </div>
    </div>
  );
};
