import React from "react";
import { AlertTriangle, Bot, FileText, Files, Info, SquareTerminal } from "lucide-react";
import type { SkillContents } from "../services/skillsApi";

const SCRIPT = /^scripts\/|\.(?:sh|py|js|mjs|cjs|ts|rb|pl|php|ps1)$/i;

interface SkillReviewProps {
  skill: SkillContents;
  /** Someone else wants to share it, and an admin decides. */
  isSubmission: boolean;
  onShowFile: (path: string) => void;
}

function Brought({
  icon: Icon,
  title,
  names = [],
}: {
  icon: typeof FileText;
  title: string;
  names?: string[];
}) {
  return (
    <li className="flex items-start gap-2.5 py-2.5">
      <Icon size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-neutral-500" />
      <div className="min-w-0">
        <p className="text-[12.5px] text-neutral-900">{title}</p>
        {names.length > 0 && (
          <p className="mt-0.5 break-words font-mono text-[11px] text-neutral-500">
            {names.join(", ")}
          </p>
        )}
      </div>
    </li>
  );
}

const count = (items: readonly unknown[], one: string, many: string) =>
  `${items.length} ${items.length === 1 ? one : many}`;

/** What a skill brings along and what stands out in it, for the person who decides about it. */
export function SkillReview({ skill, isSubmission, onShowFile }: SkillReviewProps) {
  const paths = skill.files.map((file) => file.relativePath);
  const specialists = skill.agents.map((agent) => agent.name);
  const scripts = paths.filter((path) => SCRIPT.test(path));
  const others = paths.filter(
    (path) => path !== "SKILL.md" && !SCRIPT.test(path) && !/^agents\/[^/]+\.md$/.test(path)
  );
  return (
    <div className="flex-1 space-y-7 overflow-y-auto p-6 sm:p-8">
      <div>
        <h3 className="font-serif text-[20px] font-normal tracking-tight text-neutral-900">
          {isSubmission ? "Review this submission" : "Review this skill before you use it"}
        </h3>
        <p className="mt-1.5 max-w-2xl text-[12.5px] leading-relaxed text-neutral-600">
          {isSubmission
            ? "Everyone who can see this skill will get exactly this version. Later changes come back to you first."
            : "It came from a file, so it is still off. Once you trust it, Sara follows its instructions in the chats where you turn it on."}
        </p>
      </div>

      <section aria-label="What it brings">
        <h4 className="text-[12.5px] font-medium text-neutral-900">What it brings</h4>
        <ul className="mt-1 divide-y divide-neutral-100">
          <Brought icon={FileText} title="Instructions for Sara" names={["SKILL.md"]} />
          {scripts.length > 0 && (
            <Brought
              icon={SquareTerminal}
              title={`${count(scripts, "script", "scripts")} that Sara can run in the sandbox`}
              names={scripts}
            />
          )}
          {specialists.length > 0 && (
            <Brought
              icon={Bot}
              title={`${count(specialists, "specialist", "specialists")} that can work for Sara`}
              names={specialists}
            />
          )}
          {others.length > 0 && (
            <Brought
              icon={Files}
              title={count(others, "other file", "other files")}
              names={others.length > 8 ? [...others.slice(0, 8), "…"] : others}
            />
          )}
        </ul>
      </section>

      <section aria-label="What stands out">
        <h4 className="text-[12.5px] font-medium text-neutral-900">What stands out</h4>
        {skill.findings.length === 0 ? (
          <p className="mt-1.5 max-w-2xl text-[12.5px] leading-relaxed text-neutral-600">
            Nothing. That does not prove the skill is safe, so read what it tells Sara to do.
          </p>
        ) : (
          <ul className="mt-2.5 space-y-2">
            {skill.findings.map((finding) => (
              <li key={`${finding.path}:${finding.title}`}>
                <button
                  type="button"
                  onClick={() => onShowFile(finding.path)}
                  className="flex w-full cursor-pointer items-start gap-2.5 rounded-2xl border border-neutral-200/80 bg-white px-4 py-3 text-left transition-colors hover:bg-neutral-50"
                >
                  {finding.isWarning ? (
                    <AlertTriangle
                      size={14}
                      strokeWidth={1.75}
                      aria-label="Warning"
                      className="mt-0.5 shrink-0 text-amber-700"
                    />
                  ) : (
                    <Info
                      size={14}
                      strokeWidth={1.75}
                      aria-label="Note"
                      className="mt-0.5 shrink-0 text-neutral-500"
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-4">
                      <span className="text-[12.5px] text-neutral-900">{finding.title}</span>
                      <span className="break-all font-mono text-[11px] tabular-nums text-neutral-500">
                        {finding.path}
                        {finding.line ? `, line ${finding.line}` : ""}
                        {(finding.count ?? 1) > 1 ? ` (${finding.count}×)` : ""}
                      </span>
                    </span>
                    {finding.excerpt && (
                      <code className="mt-1.5 block whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-neutral-600">
                        {finding.excerpt}
                      </code>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
