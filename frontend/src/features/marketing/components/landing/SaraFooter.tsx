import React from "react";
import { Link } from "react-router-dom";

interface FooterLinkItem {
  label: string;
  href: string;
  external?: boolean;
}

const footerGroups: Array<{
  title: string;
  items: FooterLinkItem[];
}> = [
  {
    title: "Product",
    items: [
      { label: "Product overview", href: "/features" },
      { label: "Coding workflows", href: "/coding-agents" },
      { label: "Projects", href: "/projects" },
      { label: "Roadmaps", href: "/roadmap" },
    ],
  },
  {
    title: "Explore Sara",
    items: [
      { label: "Pricing", href: "/pricing" },
      { label: "Model benchmarks", href: "/benchmarks" },
      { label: "Documentation", href: "/docs" },
    ],
  },
  {
    title: "Developers",
    items: [
      { label: "Documentation", href: "/docs" },
      { label: "API Reference", href: "/docs#reference" },
      { label: "GitHub", href: "https://github.com/Lokeshgandreddy81/OpenedUP", external: true },
    ],
  },
  {
    title: "Company",
    items: [
      { label: "About Sara", href: "/#writing" },
      { label: "Careers", href: "/#careers" },
      { label: "Privacy Policy", href: "/privacy" },
      { label: "Terms of Service", href: "/terms" },
      { label: "Security", href: "/docs#security" },
    ],
  },
];

export const SaraFooter: React.FC = () => (
  <footer className="border-t border-neutral-200/80 bg-[#fafafa] text-neutral-600">
    <div className="mx-auto max-w-[1440px] px-6 py-16 sm:px-10 sm:py-20 lg:px-12">
      <div className="grid grid-cols-2 gap-8 md:grid-cols-3 lg:gap-10">
        <div className="col-span-2 space-y-4 md:col-span-1">
          <Link
            to="/"
            aria-label="Sara Home"
            className="flex items-center gap-2.5 text-neutral-950 no-underline"
          >
            <img src="/logos/brand-logo.png" alt="" className="h-5 w-5 object-contain" />
            <span className="text-[17px] font-semibold tracking-tight">Sara</span>
          </Link>
        </div>

        {footerGroups.map((group) => (
          <div key={group.title} className="space-y-3">
            <div className="text-[12.5px] font-semibold uppercase tracking-wider text-neutral-950">
              {group.title}
            </div>
            <ul className="m-0 list-none space-y-2.5 p-0 text-[13.5px]">
              {group.items.map((item) => (
                <li key={item.label}>
                  {item.external ? (
                    <a
                      href={item.href}
                      target={item.href.startsWith("http") ? "_blank" : undefined}
                      rel={item.href.startsWith("http") ? "noopener noreferrer" : undefined}
                      className="text-neutral-600 transition-colors hover:text-neutral-950"
                    >
                      {item.label}
                    </a>
                  ) : (
                    <Link
                      to={item.href}
                      className="text-neutral-600 transition-colors hover:text-neutral-950"
                    >
                      {item.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="mt-14 flex flex-col items-center justify-between gap-4 border-t border-neutral-200/70 pt-8 text-[12.5px] text-neutral-500 sm:mt-16 sm:flex-row">
        <div>© 2026 Sara AI, Inc. All rights reserved.</div>
        <div className="flex items-center gap-6">
          <Link to="/privacy" className="transition-colors hover:text-neutral-950">
            Privacy
          </Link>
          <Link to="/terms" className="transition-colors hover:text-neutral-950">
            Terms
          </Link>
        </div>
      </div>
    </div>
  </footer>
);
