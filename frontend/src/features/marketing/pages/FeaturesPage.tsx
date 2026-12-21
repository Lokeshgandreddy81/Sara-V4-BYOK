import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { LandingNavbar } from "../components/landing/LandingNavbar";
import { LandingLeftRail } from "../components/landing/LandingLeftRail";
import { SaraFooter } from "../components/landing/SaraFooter";

const productSections = [
  { id: "overview", label: "What Sara is" },
  { id: "documents", label: "Documents" },
  { id: "intelligent-ui", label: "Intelligent UI" },
  { id: "continuity", label: "Projects & artifacts" },
  { id: "learning", label: "Learn & build" },
  { id: "privacy", label: "Privacy & control" },
  { id: "questions", label: "Questions" },
  { id: "pricing", label: "Pricing" },
];

const productFlows = [
  {
    startingPoint: "A long document",
    work: "Read it by chapter, ask questions with the source in view, and follow answers back to their pages.",
    next: "Keep the reading and conversation with the project.",
  },
  {
    startingPoint: "A set of receipts",
    work: "Extract expense details, compare totals, and review likely duplicates against their source files.",
    next: "Keep the review traceable to each receipt.",
  },
  {
    startingPoint: "A question or idea",
    work: "Explore a clear answer as a diagram, chart, table, timeline, or other suitable view.",
    next: "Refine a useful result into an artifact or project.",
  },
  {
    startingPoint: "A learning goal",
    work: "Explore a role or skill roadmap and break the path into topics and checkpoints.",
    next: "Return to the plan and the work attached to it.",
  },
];

const faqs = [
  {
    question: "What is Sara for?",
    answer:
      "Sara is a workspace for study and creation. It brings model chat, long-document reading, receipt review, visual answers, projects, artifacts, roadmaps, scheduled tasks, benchmarks, and coding workflows into one place.",
  },
  {
    question: "How does Sara handle a long PDF?",
    answer:
      "Sara can divide a long PDF into chapters, let you work within a chapter, and connect answers to source pages. Text PDFs are parsed locally where possible; scanned pages may be sent to the vision provider you selected.",
  },
  {
    question: "Can I bring my own model key?",
    answer:
      "Yes. Sara supports your configured model provider and key. Saved provider keys are encrypted at rest and decrypted only for outbound requests.",
  },
  {
    question: "Does Sara use my documents to train models?",
    answer:
      "Sara does not use uploaded documents to train foundation models. When a task sends content to your selected provider, that provider’s own data-handling terms also apply.",
  },
];

export const FeaturesPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeSection, setActiveSection] = useState("overview");

  const scrollToSection = useCallback((sectionId: string) => {
    const root = containerRef.current;
    const target = root?.querySelector<HTMLElement>(`#${sectionId}`);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
    setActiveSection(sectionId);
  }, []);

  const handleScroll = useCallback(() => {
    const root = containerRef.current;
    if (!root) return;
    const threshold = root.getBoundingClientRect().top + 150;
    let current = "overview";
    for (const section of productSections) {
      const element = root.querySelector<HTMLElement>(`#${section.id}`);
      if (element && element.getBoundingClientRect().top <= threshold) current = section.id;
    }
    setActiveSection(current);
  }, []);

  useEffect(() => {
    const root = containerRef.current;
    root?.scrollTo({ top: 0 });
    if (location.hash) {
      requestAnimationFrame(() => {
        const sectionId = location.hash.slice(1);
        root?.querySelector<HTMLElement>(`#${sectionId}`)?.scrollIntoView({ behavior: "smooth" });
      });
    }
  }, [location.hash]);

  const handleStart = () => navigate("/chat");

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className="openedup-home h-dvh w-full overflow-y-auto overflow-x-hidden bg-white font-sans text-[#111418] selection:bg-neutral-900 selection:text-white"
    >
      <div className="lg:hidden">
        <LandingNavbar onGetStarted={handleStart} />
      </div>

      <div className="relative mx-auto flex w-full max-w-[956px] justify-center px-4 sm:px-6 lg:grid lg:grid-cols-[208px_minmax(0,640px)] lg:gap-x-[108px] lg:px-0 items-start">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-[264px] hidden w-px bg-[#0b10151a] lg:block"
        />

        <LandingLeftRail
          activePage="product"
          activeSection={activeSection}
          onSectionClick={scrollToSection}
          sections={productSections}
        />

        <main
          id="top"
          className="w-full max-w-[640px] pt-28 pb-24 lg:pt-16 select-none pointer-events-auto"
        >
          <section
            id="overview"
            className="scroll-mt-20 border-b border-neutral-200 pb-10 lg:scroll-mt-16"
          >
            <h1 className="m-0 text-[36px] font-normal leading-[1.12] tracking-[-0.035em] text-[#111418] sm:text-[40px]">
              <span className="block">Understand the source.</span>
              <span className="block">Shape the work.</span>
              <span className="block">Keep going.</span>
            </h1>
            <p className="mb-0 mt-6 text-[17px] leading-[1.6] text-[#5f6368] sm:text-[18px]">
              Sara brings long documents, receipts, conversations, and code into one workspace. Read
              by chapter, ask questions with the source close, turn useful answers into clear views,
              and continue the work in projects, roadmaps, or artifacts.
            </p>
          </section>

          <section
            className="border-b border-neutral-200 py-10"
            aria-labelledby="product-map-heading"
          >
            <h2
              id="product-map-heading"
              className="m-0 text-[24px] font-normal leading-[1.25] tracking-[-0.02em] text-[#111418]"
            >
              What Sara is
            </h2>
            <p className="mb-0 mt-3 text-[16px] leading-[1.55] text-[#5f6368]">
              A workspace for learning and creating, from the first source to the work it helps you
              make.
            </p>
            <div className="mt-6 divide-y divide-neutral-200 border-y border-neutral-200">
              {productFlows.map((flow) => (
                <div
                  key={flow.startingPoint}
                  className="grid gap-2 py-4 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-5"
                >
                  <h3 className="m-0 text-[15px] font-medium text-[#111418]">
                    {flow.startingPoint}
                  </h3>
                  <div>
                    <p className="m-0 text-[15px] leading-[1.55] text-[#5f6368]">{flow.work}</p>
                    <p className="mb-0 mt-2 text-[14px] leading-[1.5] text-[#7a7f85]">
                      {flow.next}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section
            id="documents"
            className="scroll-mt-20 border-b border-neutral-200 py-10 lg:scroll-mt-16"
            aria-labelledby="documents-heading"
          >
            <h2
              id="documents-heading"
              className="m-0 text-[24px] font-normal leading-[1.25] tracking-[-0.02em] text-[#111418]"
            >
              Long material, easier to work through
            </h2>
            <p className="mb-0 mt-3 text-[16px] leading-[1.6] text-[#5f6368]">
              A large PDF is more than a block of text. Sara gives it a chapter structure you can
              move through, lets you focus questions on the material you are reading, and keeps
              citations tied to the original pages so you can check the answer in context.
            </p>
            <div className="mt-6 grid gap-6 sm:grid-cols-2">
              <div>
                <h3 className="m-0 text-[16px] font-medium text-[#111418]">Read by chapter</h3>
                <p className="mb-0 mt-2 text-[15px] leading-[1.55] text-[#5f6368]">
                  Move between the document outline and its pages, then keep a chapter-focused
                  conversation beside the source.
                </p>
              </div>
              <div>
                <h3 className="m-0 text-[16px] font-medium text-[#111418]">Review receipts</h3>
                <p className="mb-0 mt-2 text-[15px] leading-[1.55] text-[#5f6368]">
                  Extract expense details, reconcile totals, and inspect possible duplicates with
                  links back to the receipt evidence.
                </p>
              </div>
            </div>
            <p className="mb-0 mt-5 text-[14px] leading-[1.55] text-[#7a7f85]">
              Text PDFs are parsed locally where possible. Scanned pages may be sent to the vision
              model you selected for processing.
            </p>
          </section>

          <section
            id="intelligent-ui"
            className="scroll-mt-20 border-b border-neutral-200 py-10 lg:scroll-mt-16"
            aria-labelledby="intelligent-ui-heading"
          >
            <h2
              id="intelligent-ui-heading"
              className="m-0 text-[24px] font-normal leading-[1.25] tracking-[-0.02em] text-[#111418]"
            >
              See an answer in the form that helps
            </h2>
            <p className="mb-0 mt-3 text-[16px] leading-[1.6] text-[#5f6368]">
              Some ideas are clearer as a picture, a comparison, or a sequence. Sara can turn
              suitable answers into diagrams, charts, tables, timelines, and other structured views
              you can inspect and use to think through what comes next.
            </p>
            <div className="mt-6 grid gap-0 divide-y divide-neutral-200 border-y border-neutral-200 sm:grid-cols-2 sm:divide-y-0 sm:gap-x-8">
              {[
                ["Compare", "Put options and evidence side by side."],
                ["Map", "See concepts, systems, or relationships as a diagram."],
                ["Follow", "Lay out steps and events as a timeline or workflow."],
                ["Explore", "Inspect supported visualizations and ask follow-up questions."],
              ].map(([title, description]) => (
                <div key={title} className="py-4 sm:border-b sm:border-neutral-200">
                  <h3 className="m-0 text-[15px] font-medium text-[#111418]">{title}</h3>
                  <p className="mb-0 mt-1.5 text-[14px] leading-[1.5] text-[#5f6368]">
                    {description}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section
            id="continuity"
            className="scroll-mt-20 border-b border-neutral-200 py-10 lg:scroll-mt-16"
            aria-labelledby="continuity-heading"
          >
            <h2
              id="continuity-heading"
              className="m-0 text-[24px] font-normal leading-[1.25] tracking-[-0.02em] text-[#111418]"
            >
              Keep the work connected as it grows
            </h2>
            <p className="mb-0 mt-3 text-[16px] leading-[1.6] text-[#5f6368]">
              A useful answer is often the beginning. Projects keep instructions, working files, and
              related conversations together. Artifacts give code and document outputs a place to be
              refined and revisited, with versions you can return to as the work changes.
            </p>
            <div className="mt-6 grid gap-6 sm:grid-cols-2">
              <div>
                <h3 className="m-0 text-[16px] font-medium text-[#111418]">Projects</h3>
                <p className="mb-0 mt-2 text-[15px] leading-[1.55] text-[#5f6368]">
                  Bring project context, files, and multiple chat sessions into one ongoing
                  workspace.
                </p>
              </div>
              <div>
                <h3 className="m-0 text-[16px] font-medium text-[#111418]">Artifacts</h3>
                <p className="mb-0 mt-2 text-[15px] leading-[1.55] text-[#5f6368]">
                  Create, revise, and keep reusable outputs close to the conversations that shaped
                  them.
                </p>
              </div>
            </div>
          </section>

          <section
            id="learning"
            className="scroll-mt-20 border-b border-neutral-200 py-10 lg:scroll-mt-16"
            aria-labelledby="learning-heading"
          >
            <h2
              id="learning-heading"
              className="m-0 text-[24px] font-normal leading-[1.25] tracking-[-0.02em] text-[#111418]"
            >
              A place to learn, practice, and build
            </h2>
            <p className="mb-0 mt-3 text-[16px] leading-[1.6] text-[#5f6368]">
              Sara is being built around the full arc of student work: understand a subject, find a
              path through it, practice a skill, and make something real. Bring together guided
              roadmaps, scheduled work, model comparisons, and coding workflows without separating
              them from the context you started with.
            </p>
            <dl className="mb-0 mt-6 divide-y divide-neutral-200 border-y border-neutral-200">
              {[
                [
                  "Roadmaps",
                  "Explore role and skill paths, or turn material into topics and progress checkpoints.",
                ],
                ["Scheduled tasks", "Set recurring prompts and return to their run history."],
                [
                  "Benchmarks",
                  "Compare models and coding agents with evaluation details and sources.",
                ],
                [
                  "Coding workflows",
                  "Use coding agents to inspect and edit code in isolated workspaces, then review the changes.",
                ],
              ].map(([title, description]) => (
                <div
                  key={title}
                  className="grid gap-1 py-3 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-5"
                >
                  <dt className="text-[15px] font-medium text-[#111418]">{title}</dt>
                  <dd className="m-0 text-[15px] leading-[1.55] text-[#5f6368]">{description}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section
            id="privacy"
            className="scroll-mt-20 border-b border-neutral-200 py-10 lg:scroll-mt-16"
            aria-labelledby="privacy-heading"
          >
            <h2
              id="privacy-heading"
              className="m-0 text-[24px] font-normal leading-[1.25] tracking-[-0.02em] text-[#111418]"
            >
              Your work and your model choice
            </h2>
            <p className="mb-0 mt-3 text-[16px] leading-[1.6] text-[#5f6368]">
              Connect a supported provider with your own key. Saved keys are encrypted at rest and
              decrypted only for outbound requests. Sara does not use uploaded documents to train
              foundation models; when a workflow sends content to a model provider, that provider’s
              data-handling terms apply too.
            </p>
            <p className="mb-0 mt-4 text-[14px] leading-[1.55] text-[#7a7f85]">
              Our direction is a no-retention model, with clear control over the models and material
              students choose to use.
            </p>
          </section>

          <section
            id="questions"
            className="scroll-mt-20 border-b border-neutral-200 py-10 lg:scroll-mt-16"
            aria-labelledby="questions-heading"
          >
            <h2
              id="questions-heading"
              className="m-0 text-[24px] font-normal leading-[1.25] tracking-[-0.02em] text-[#111418]"
            >
              Questions
            </h2>
            <div className="mt-5 divide-y divide-neutral-200 border-y border-neutral-200">
              {faqs.map((item) => (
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

          <section
            id="pricing"
            className="scroll-mt-20 border-b border-neutral-200 py-10 lg:scroll-mt-16"
            aria-labelledby="pricing-heading"
          >
            <h2
              id="pricing-heading"
              className="m-0 text-[24px] font-normal leading-[1.25] tracking-[-0.02em] text-[#111418]"
            >
              Pricing, plainly explained
            </h2>
            <p className="mb-0 mt-3 text-[16px] leading-[1.6] text-[#5f6368]">
              Sara’s hosted plans are still in development. See how model costs work today and what
              we will publish before plans launch.
            </p>
            <button
              type="button"
              onClick={() => navigate("/pricing")}
              className="mt-4 text-[15px] font-medium text-[#111418] transition-colors hover:text-[#0562ef]"
            >
              See pricing details <span aria-hidden="true">↗</span>
            </button>
          </section>

          <section className="relative isolate my-10 flex min-h-[260px] flex-col items-center justify-center overflow-hidden rounded-xl bg-neutral-950 px-6 py-12 text-center text-white">
            <video
              aria-hidden="true"
              autoPlay
              loop
              muted
              playsInline
              poster="/videos/hero-poster.jpg"
              className="absolute inset-0 h-full w-full object-cover"
            >
              <source src="/videos/hero-bg.mp4" type="video/mp4" />
            </video>
            <div aria-hidden="true" className="absolute inset-0 bg-black/70" />
            <div className="relative z-10">
              <h2 className="m-0 text-[30px] font-normal leading-[1.15] tracking-[-0.02em] text-white sm:text-[36px]">
                Start with what you’re working on.
              </h2>
              <button
                type="button"
                onClick={handleStart}
                className="mt-6 inline-flex h-10 items-center justify-center rounded-full bg-white px-6 text-[14px] font-medium text-black transition-colors hover:bg-neutral-100"
              >
                Get started
              </button>
            </div>
          </section>

          <div className="mt-12 border-t border-neutral-200 pt-8">
            <SaraFooter />
          </div>
        </main>
      </div>
    </div>
  );
};

export default FeaturesPage;
