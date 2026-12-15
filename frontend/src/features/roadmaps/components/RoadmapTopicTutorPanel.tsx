import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Check, ChevronRight, Square, X } from "lucide-react";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { AssistantResponse, SubagentProgressIndicator } from "../../chat/publicApi";
import { getCustomModelId, useProviderKeys } from "../../customize/publicApi";
import type { RoadmapTopicDescriptor, RoadmapTopicStatus } from "../services/roadmapProgressStore";
import {
  buildExplainPrompt,
  buildFullChatHandoffPrompt,
  buildMasteryCheckPrompt,
  parseMasteryQuizResponse,
  resolveRoadmapTutorModel,
  streamRoadmapTutorReply,
} from "../services/roadmapTutorService";
import { useRoadmapChatNavigation } from "./RoadmapIdContext";

type TutorMode = "explain" | "quiz";

interface CachedTutorState {
  mode: TutorMode;
  reply: string;
  answers: Record<string, number>;
}

const tutorCache = new Map<string, CachedTutorState>();

function cacheKey(roadmapTitle: string, topicId: string): string {
  return `${roadmapTitle}::${topicId}`;
}

function setCachedState(key: string, value: CachedTutorState): void {
  if (tutorCache.has(key)) tutorCache.delete(key);
  tutorCache.set(key, value);
  if (tutorCache.size > 50) {
    const oldest = tutorCache.keys().next().value;
    if (oldest) tutorCache.delete(oldest);
  }
}

export interface RoadmapTopicTutorPanelProps {
  roadmapTitle: string;
  topic: RoadmapTopicDescriptor;
  status: RoadmapTopicStatus;
  note?: string;
  onMarkCompleted: () => void;
  onAppendNote?: (addition: string) => void;
}

export const RoadmapTopicTutorPanel: React.FC<RoadmapTopicTutorPanelProps> = ({
  roadmapTitle,
  topic,
  status,
  note,
  onMarkCompleted,
  onAppendNote,
}) => {
  const { user } = useChatAuth();
  const { hasKeyForModel } = useProviderKeys();
  const tutorModel = resolveRoadmapTutorModel(
    getCustomModelId(user?.uid ?? null),
    hasKeyForModel("custom-model")
  );
  const onNavigateToChat = useRoadmapChatNavigation();
  const key = cacheKey(roadmapTitle, topic.id);

  const [mode, setMode] = useState<TutorMode>(() => tutorCache.get(key)?.mode ?? "explain");
  const [reply, setReply] = useState<string>(() => tutorCache.get(key)?.reply ?? "");
  const [answers, setAnswers] = useState<Record<string, number>>(
    () => tutorCache.get(key)?.answers ?? {}
  );
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    const cached = tutorCache.get(key);
    setMode(cached?.mode ?? "explain");
    setReply(cached?.reply ?? "");
    setAnswers(cached?.answers ?? {});
    setIsStreaming(false);
    setError(null);
    setSavedNotice(false);
  }, [key]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const runPrompt = async (nextMode: TutorMode, prompt: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setMode(nextMode);
    setReply("");
    setAnswers({});
    setError(null);
    setSavedNotice(false);
    setIsStreaming(true);

    try {
      const fullReply = await streamRoadmapTutorReply({
        prompt,
        roadmapTitle,
        userId: user?.uid ?? null,
        model: tutorModel,
        signal: controller.signal,
        onDelta: (accumulated) => {
          if (controller.signal.aborted) return;
          setReply(accumulated);
        },
      });
      if (!controller.signal.aborted) {
        setReply(fullReply);
        setCachedState(key, { mode: nextMode, reply: fullReply, answers: {} });
      }
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError" || controller.signal.aborted) {
        return;
      }
      setError(err instanceof Error ? err.message : "Could not reach Sara right now.");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setIsStreaming(false);
      }
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
    if (reply.trim()) {
      setCachedState(key, { mode, reply, answers });
    }
  };

  const handleSelectOption = (questionId: string, optionIndex: number) => {
    setAnswers((current) => {
      if (typeof current[questionId] === "number") return current;
      const next = { ...current, [questionId]: optionIndex };
      setCachedState(key, { mode, reply, answers: next });
      return next;
    });
  };

  const parsedQuiz = useMemo(
    () => (mode === "quiz" && !isStreaming && reply ? parseMasteryQuizResponse(reply) : null),
    [mode, isStreaming, reply]
  );

  const quizQuestions = parsedQuiz?.questions ?? [];
  const answeredCount = quizQuestions.filter((q) => typeof answers[q.id] === "number").length;
  const correctCount = quizQuestions.filter((q) => answers[q.id] === q.correctIndex).length;

  const handleSaveTakeaway = () => {
    if (!onAppendNote || !reply.trim()) return;
    const summaryLine = reply
      .replace(/```[\s\S]*?```/g, "")
      .replace(/(\*\*|__|~~|`)/g, "")
      .replace(/^[-*]\s+/gm, "• ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 320);
    if (!summaryLine) return;
    onAppendNote(summaryLine);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  };

  return (
    <section aria-label="Ask Sara" data-testid="roadmap-topic-tutor" className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-neutral-500">
          Ask Sara
        </h3>
        {onNavigateToChat && (
          <button
            type="button"
            onClick={() =>
              onNavigateToChat(buildFullChatHandoffPrompt(roadmapTitle, topic, note, reply))
            }
            className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-neutral-500 transition-colors hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
          >
            <span>Open in full chat</span>
            <ArrowUpRight size={12} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* OpenCode 8px task rows */}
      <div className="space-y-1.5">
        <button
          type="button"
          data-component="task-tool-card"
          disabled={isStreaming}
          onClick={() => runPrompt("explain", buildExplainPrompt(roadmapTitle, topic, note))}
          className="group flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-none border-0 bg-transparent p-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <div
            data-component="task-tool-surface"
            className="flex min-w-0 flex-1 items-center gap-2 rounded-[8px] bg-[var(--surface-inset,#f2f2f2)] px-3 py-2 transition-colors group-hover:bg-[var(--surface-raised,#eaeaea)]"
          >
            <span className="shrink-0 text-[13px] font-[530] leading-5 tracking-[-0.04px] text-[var(--text-strong,#161616)]">
              Explain & trade-offs
            </span>
            <span className="min-w-0 flex-1 truncate text-[13px] font-[440] leading-5 tracking-[-0.04px] text-[var(--text-weak,#5c5c5c)]">
              Mental model & pitfalls
            </span>
          </div>
          <div
            data-component="task-tool-action"
            className="-translate-x-1 flex w-0 shrink-0 items-center justify-center overflow-hidden text-[var(--text-muted,#808080)] opacity-0 transition-[width,margin,opacity,transform] duration-150 group-hover:ml-0.5 group-hover:w-4 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:ml-0.5 group-focus-visible:w-4 group-focus-visible:translate-x-0 group-focus-visible:opacity-100 [@media(hover:none)]:ml-0.5 [@media(hover:none)]:w-4 [@media(hover:none)]:translate-x-0 [@media(hover:none)]:opacity-100"
          >
            <ChevronRight size={13} aria-hidden="true" />
          </div>
        </button>

        <button
          type="button"
          data-component="task-tool-card"
          disabled={isStreaming}
          onClick={() => runPrompt("quiz", buildMasteryCheckPrompt(roadmapTitle, topic, note))}
          className="group flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-none border-0 bg-transparent p-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <div
            data-component="task-tool-surface"
            className="flex min-w-0 flex-1 items-center gap-2 rounded-[8px] bg-[var(--surface-inset,#f2f2f2)] px-3 py-2 transition-colors group-hover:bg-[var(--surface-raised,#eaeaea)]"
          >
            <span className="shrink-0 text-[13px] font-[530] leading-5 tracking-[-0.04px] text-[var(--text-strong,#161616)]">
              Mastery check
            </span>
            <span className="min-w-0 flex-1 truncate text-[13px] font-[440] leading-5 tracking-[-0.04px] text-[var(--text-weak,#5c5c5c)]">
              3-question diagnostic quiz
            </span>
          </div>
          <div
            data-component="task-tool-action"
            className="-translate-x-1 flex w-0 shrink-0 items-center justify-center overflow-hidden text-[var(--text-muted,#808080)] opacity-0 transition-[width,margin,opacity,transform] duration-150 group-hover:ml-0.5 group-hover:w-4 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:ml-0.5 group-focus-visible:w-4 group-focus-visible:translate-x-0 group-focus-visible:opacity-100 [@media(hover:none)]:ml-0.5 [@media(hover:none)]:w-4 [@media(hover:none)]:translate-x-0 [@media(hover:none)]:opacity-100"
          >
            <ChevronRight size={13} aria-hidden="true" />
          </div>
        </button>
      </div>

      {/* OpenCode 36px live streaming row */}
      {isStreaming && (
        <div
          role="status"
          aria-live="polite"
          data-component="task-tool-delegating"
          className="flex h-9 items-center justify-between gap-2 rounded-[8px] bg-[var(--surface-inset,#f2f2f2)] px-3 text-[13px] font-[530] leading-5 tracking-[-0.04px] text-[var(--text-strong,#161616)]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <SubagentProgressIndicator testId="roadmap-tutor-spinner" />
            <span className="opencode-shimmer-text min-w-0 truncate">
              {mode === "quiz"
                ? `Preparing mastery check for ${topic.title}…`
                : `Thinking through ${topic.title}…`}
            </span>
          </div>
          <button
            type="button"
            onClick={handleStop}
            aria-label="Stop response"
            className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-[6px] px-2 text-xs font-medium text-neutral-600 transition-colors hover:bg-white hover:text-neutral-950"
          >
            <Square size={10} fill="currentColor" aria-hidden="true" />
            <span>Stop</span>
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-[8px] border border-red-200/80 bg-red-50/70 px-3 py-2 text-[12.5px] leading-5 text-red-800"
        >
          {error}
        </div>
      )}

      {/* Interactive Mastery Check */}
      {quizQuestions.length > 0 && (
        <div
          data-testid="roadmap-mastery-quiz"
          className="space-y-3 rounded-[8px] border border-neutral-200/80 bg-[var(--surface-raised,#fafafa)] p-3.5"
        >
          <div className="flex items-center justify-between border-b border-neutral-200/70 pb-2 text-[11px] font-medium text-neutral-500 tabular-nums">
            <span>
              Mastery check · {answeredCount}/{quizQuestions.length} answered
            </span>
            {answeredCount === quizQuestions.length && (
              <span className="font-[530] text-[var(--text-strong,#161616)]">
                Score {correctCount}/{quizQuestions.length}
              </span>
            )}
          </div>

          <div className="space-y-4">
            {quizQuestions.map((question, qIndex) => {
              const chosen = answers[question.id];
              const hasAnswered = typeof chosen === "number";
              return (
                <div key={question.id} className="space-y-1.5">
                  <p className="text-[13px] font-[530] leading-5 text-[var(--text-strong,#161616)]">
                    <span className="mr-1.5 text-neutral-400 tabular-nums">{qIndex + 1}.</span>
                    {question.question}
                  </p>
                  <div className="space-y-1">
                    {question.options.map((option, optIndex) => {
                      const isChosen = chosen === optIndex;
                      const isCorrect = optIndex === question.correctIndex;
                      const letter = String.fromCharCode(65 + optIndex);
                      const stateClass = !hasAnswered
                        ? "bg-white text-[var(--text-strong,#161616)] ring-1 ring-neutral-200/80 hover:bg-[var(--surface-inset,#f2f2f2)]"
                        : isCorrect
                          ? "bg-emerald-50 text-emerald-900 ring-1 ring-emerald-300"
                          : isChosen
                            ? "bg-red-50 text-red-800 ring-1 ring-red-200"
                            : "bg-white/60 text-neutral-400 ring-1 ring-neutral-200/50";
                      return (
                        <button
                          key={`${question.id}-${optIndex}`}
                          type="button"
                          disabled={hasAnswered}
                          onClick={() => handleSelectOption(question.id, optIndex)}
                          className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left text-[12.5px] leading-5 transition-colors disabled:cursor-default ${stateClass}`}
                        >
                          <span className="flex min-w-0 flex-1 items-baseline gap-2">
                            <span className="font-mono text-[10px] font-semibold text-neutral-400">
                              {letter}
                            </span>
                            <span className="min-w-0 flex-1">{option}</span>
                          </span>
                          {hasAnswered && isCorrect && (
                            <Check
                              size={13}
                              className="shrink-0 text-emerald-700"
                              aria-hidden="true"
                            />
                          )}
                          {hasAnswered && isChosen && !isCorrect && (
                            <X size={13} className="shrink-0 text-red-600" aria-hidden="true" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {hasAnswered && question.explanation && (
                    <p className="rounded-[6px] bg-white px-2.5 py-1.5 text-[12px] leading-5 text-neutral-600">
                      {question.explanation}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {answeredCount === quizQuestions.length && status !== "completed" && (
            <button
              type="button"
              onClick={onMarkCompleted}
              className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-neutral-900 px-3.5 text-[12px] font-medium text-white transition-colors hover:bg-black"
            >
              <Check size={13} aria-hidden="true" />
              <span>Mark topic Done</span>
            </button>
          )}
        </div>
      )}

      {/* Markdown Tutor Reply */}
      {reply && quizQuestions.length === 0 && (mode !== "quiz" || !isStreaming) && (
        <div
          data-testid="roadmap-tutor-reply"
          className="space-y-2.5 rounded-[8px] border border-neutral-200/80 bg-[var(--surface-raised,#fafafa)] px-3.5 py-3 text-[13px] leading-6 text-neutral-800"
        >
          <AssistantResponse content={reply} isStreaming={isStreaming} showSpeechPlayback={false} />
          {!isStreaming && (
            <div className="flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-2.5">
              {onAppendNote && (
                <button
                  type="button"
                  onClick={handleSaveTakeaway}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-neutral-100 px-2.5 py-1 text-[11px] font-medium text-neutral-700 transition-colors hover:bg-neutral-200"
                >
                  {savedNotice ? (
                    <>
                      <Check size={11} aria-hidden="true" />
                      <span>Added to notes</span>
                    </>
                  ) : (
                    <span>Save takeaway to notes</span>
                  )}
                </button>
              )}
              {onNavigateToChat && (
                <button
                  type="button"
                  onClick={() =>
                    onNavigateToChat(buildFullChatHandoffPrompt(roadmapTitle, topic, note, reply))
                  }
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-neutral-100 px-2.5 py-1 text-[11px] font-medium text-neutral-700 transition-colors hover:bg-neutral-200"
                >
                  <span>Continue in chat</span>
                  <ArrowUpRight size={11} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
