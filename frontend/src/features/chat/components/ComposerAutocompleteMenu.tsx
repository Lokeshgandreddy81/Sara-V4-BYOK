import React, { useEffect, useRef } from "react";
import {
  BarChart3,
  BookOpen,
  Bookmark,
  Bot,
  Boxes,
  Bug,
  CalendarClock,
  Code2,
  Cpu,
  Database,
  Download,
  FileCheck2,
  FileDiff,
  FileText,
  Ghost,
  GitBranch,
  GitFork,
  Globe,
  GraduationCap,
  Layers,
  ListChecks,
  MessageSquarePlus,
  MessageSquareQuote,
  MessageSquareText,
  Minimize2,
  MoveRight,
  Network,
  Palette,
  Paperclip,
  Pen,
  Plug,
  Puzzle,
  Route,
  Search,
  SlidersHorizontal,
  SquarePen,
  Stethoscope,
  StickyNote,
  Target,
  Timer,
  Trash2,
  Zap,
} from "lucide-react";
import type {
  ComposerMentionCategory,
  ComposerMentionItem,
  ComposerSlashCommand,
  ComposerSlashCommandId,
  ComposerTriggerKind,
} from "./composerAutocomplete";

export interface ComposerAutocompleteMenuProps {
  id: string;
  kind: ComposerTriggerKind;
  query: string;
  commands: readonly ComposerSlashCommand[];
  mentions: readonly ComposerMentionItem[];
  activeIndex: number;
  placement: "up" | "down";
  onHoverIndex: (index: number) => void;
  onSelectCommand: (command: ComposerSlashCommand) => void;
  onSelectMention: (item: ComposerMentionItem) => void;
}

const MENTION_CATEGORY_LABELS: Record<ComposerMentionCategory, string> = {
  agent: "Agent",
  file: "File",
  skill: "Skill",
  project: "Project",
  artifact: "Artifact",
  action: "Action",
};

function renderSlashIcon(commandId: ComposerSlashCommandId, disabled?: boolean) {
  const className = `shrink-0 ${
    disabled ? "text-[var(--text-muted,#808080)] opacity-60" : "text-[var(--text-weak,#5c5c5c)]"
  }`;
  const props = { size: 15, strokeWidth: 1.75, className, "aria-hidden": true as const };

  switch (commandId) {
    case "btw":
      return <MessageSquarePlus {...props} />;
    case "goal":
      return <Timer {...props} />;
    case "new":
      return <SquarePen {...props} />;
    case "temp":
      return <Ghost {...props} />;
    case "compact":
      return <Minimize2 {...props} />;
    case "auto":
      return <Route {...props} />;
    case "swarm":
      return <GitBranch {...props} />;
    case "teamwork":
      return <Network {...props} />;
    case "direct":
      return <MoveRight {...props} />;
    case "browser":
      return <Globe {...props} />;
    case "files":
      return <Paperclip {...props} />;
    case "skills":
      return <Puzzle {...props} />;
    case "projects":
      return <Layers {...props} />;
    case "providers":
      return <Boxes {...props} />;
    case "plugins":
      return <Plug {...props} />;
    case "benchmarks":
      return <BarChart3 {...props} />;
    case "roadmaps":
      return <GitFork {...props} />;
    case "export":
      return <Download {...props} />;
    case "find":
      return <Search {...props} />;
    case "instructions":
      return <SlidersHorizontal {...props} />;
    case "learn":
      return <GraduationCap {...props} />;
    case "boost":
      return <Zap {...props} />;
    case "model":
      return <Cpu {...props} />;
    case "theme":
      return <Palette {...props} />;
    case "review":
      return <FileCheck2 {...props} />;
    case "diff":
      return <FileDiff {...props} />;
    case "plan":
      return <ListChecks {...props} />;
    case "grill-me":
      return <MessageSquareQuote {...props} />;
    case "schedule":
      return <CalendarClock {...props} />;
    case "teaching":
      return <BookOpen {...props} />;
    case "practice":
      return <Target {...props} />;
    case "diagnose":
      return <Stethoscope {...props} />;
    case "flashcards":
      return <Layers {...props} />;
    case "coding":
      return <Code2 {...props} />;
    case "debug":
      return <Bug {...props} />;
    case "teachback":
      return <MessageSquareText {...props} />;
    case "sql":
      return <Database {...props} />;
    case "notes":
      return <StickyNote {...props} />;
    case "draw":
      return <Pen {...props} />;
    case "side":
      return <MessageSquarePlus {...props} />;
    case "clear":
      return <Trash2 {...props} />;
  }
}

function renderMentionIcon(item: ComposerMentionItem) {
  const props = {
    size: 15,
    strokeWidth: 1.75,
    className: "shrink-0 text-[var(--text-weak,#5c5c5c)]",
    "aria-hidden": true as const,
  };

  switch (item.category) {
    case "agent":
      return <Bot {...props} />;
    case "file":
      return <FileText {...props} />;
    case "skill":
      return <Puzzle {...props} />;
    case "project":
      return <Layers {...props} />;
    case "artifact":
      return <Bookmark {...props} />;
    case "action":
      return item.action === "attach_file" ? <Paperclip {...props} /> : <Puzzle {...props} />;
  }
}

export const ComposerAutocompleteMenu: React.FC<ComposerAutocompleteMenuProps> = ({
  id,
  kind,
  query,
  commands,
  mentions,
  activeIndex,
  placement,
  onHoverIndex,
  onSelectCommand,
  onSelectMention,
}) => {
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const itemCount = kind === "slash" ? commands.length : mentions.length;

  useEffect(() => {
    if (itemCount === 0) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, itemCount, kind]);

  return (
    <div
      data-testid="composer-autocomplete-menu"
      data-query={query}
      className={`absolute left-0 right-0 z-50 max-w-md overflow-hidden rounded-[10px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#ffffff)] text-[12px] shadow-[0_8px_28px_rgba(0,0,0,0.18)] select-none max-md:left-0 max-md:right-0 max-md:max-w-none ${
        placement === "up" ? "bottom-full mb-2" : "top-full mt-2"
      }`}
    >
      <div className="px-3 pt-2 pb-1.5 text-[11px] font-medium text-[var(--text-muted,#808080)] border-b border-[var(--border-weak,rgba(0,0,0,0.06))] flex items-center justify-between">
        <span>{kind === "slash" ? "Commands" : "Add context"}</span>
        {kind === "slash" && itemCount > 0 && (
          <span className="tabular-nums text-[10.5px] opacity-70">{itemCount}</span>
        )}
      </div>

      <div
        role="listbox"
        id={id}
        aria-label={kind === "slash" ? "Slash commands" : "Context mentions"}
        className="max-h-[min(360px,52dvh)] overflow-y-auto cool-scrollbar space-y-0.5 p-1.5"
      >
        {itemCount === 0 ? (
          <div className="px-2.5 py-2 text-[12px] text-[var(--text-muted,#808080)]">
            {kind === "slash" ? "No matching commands" : "No matching context"}
          </div>
        ) : kind === "slash" ? (
          commands.map((command, index) => {
            const isActive = index === activeIndex;
            const isDisabled = Boolean(command.disabled);
            const subtitle =
              isDisabled && command.disabledReason ? command.disabledReason : command.description;
            const showGroupHeader =
              !query.trim() &&
              Boolean(command.category) &&
              (index === 0 || commands[index - 1]?.category !== command.category);

            return (
              <React.Fragment key={command.id}>
                {showGroupHeader && (
                  <div
                    role="presentation"
                    data-testid={`slash-group-${command.category}`}
                    className={`px-2.5 pb-1 text-[10px] font-semibold tracking-[0.04em] uppercase text-[var(--text-muted,#808080)] opacity-80 ${
                      index === 0 ? "pt-1" : "pt-3"
                    }`}
                  >
                    {command.category}
                  </div>
                )}
                <button
                  ref={(el) => {
                    optionRefs.current[index] = el;
                  }}
                  id={`${id}-option-${index}`}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  aria-disabled={isDisabled || undefined}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => onHoverIndex(index)}
                  onClick={() => {
                    if (!isDisabled) {
                      onSelectCommand(command);
                    }
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-[8px] flex items-center justify-between gap-2.5 transition-colors border-0 focus-visible:outline-none ${
                    isDisabled
                      ? isActive
                        ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-muted,#808080)] cursor-not-allowed"
                        : "text-[var(--text-muted,#808080)] cursor-not-allowed opacity-65"
                      : isActive
                        ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] cursor-pointer"
                        : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#f2f2f2)]/70 cursor-pointer"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {renderSlashIcon(command.id, isDisabled)}
                    <div className="min-w-0 flex-1">
                      <div
                        className={`truncate text-[12px] font-medium leading-[1.35] ${
                          isDisabled
                            ? "text-[var(--text-muted,#808080)]"
                            : "text-[var(--text-strong,#161616)]"
                        }`}
                      >
                        {command.label}
                      </div>
                      <div
                        className={`truncate text-[11px] leading-[1.35] ${
                          isDisabled
                            ? "text-[var(--text-muted,#808080)]"
                            : "text-[var(--text-weak,#5c5c5c)]"
                        }`}
                      >
                        {subtitle}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-1.5 py-0.5 font-mono text-[10.5px] font-medium border-0 bg-transparent ${
                      isActive
                        ? "text-[var(--text-strong,#161616)]"
                        : "text-[var(--text-muted,#808080)]"
                    }`}
                  >
                    {command.command}
                  </span>
                </button>
              </React.Fragment>
            );
          })
        ) : (
          mentions.map((item, index) => {
            const isActive = index === activeIndex;

            return (
              <button
                key={item.id}
                ref={(el) => {
                  optionRefs.current[index] = el;
                }}
                id={`${id}-option-${index}`}
                type="button"
                role="option"
                aria-selected={isActive}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => onHoverIndex(index)}
                onClick={() => onSelectMention(item)}
                className={`w-full text-left px-2.5 py-2 rounded-[8px] flex items-center justify-between gap-2.5 transition-colors border-0 cursor-pointer focus-visible:outline-none ${
                  isActive
                    ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)]"
                    : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#f2f2f2)]/70"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {renderMentionIcon(item)}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-medium text-[var(--text-strong,#161616)]">
                      {item.label}
                    </div>
                    {item.subtitle && (
                      <div className="truncate text-[11px] text-[var(--text-weak,#5c5c5c)]">
                        {item.subtitle}
                      </div>
                    )}
                  </div>
                </div>
                <span
                  className={`shrink-0 px-1.5 py-0.5 text-[10px] font-medium border-0 bg-transparent ${
                    isActive
                      ? "text-[var(--text-weak,#5c5c5c)]"
                      : "text-[var(--text-muted,#808080)]"
                  }`}
                >
                  {MENTION_CATEGORY_LABELS[item.category]}
                </span>
              </button>
            );
          })
        )}
      </div>
      <div className="hidden sm:flex items-center justify-between border-t border-[var(--border-weak,rgba(0,0,0,0.06))] bg-[var(--surface-base,#fafafa)] px-3 py-1.5 text-[11px] text-[var(--text-muted,#808080)]">
        <span>↑↓ Navigate · ↵ Select · Esc Close</span>
      </div>
    </div>
  );
};
