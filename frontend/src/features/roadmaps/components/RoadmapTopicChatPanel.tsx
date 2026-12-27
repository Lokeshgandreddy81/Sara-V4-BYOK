import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, Check, ChevronDown, Sparkles, Square, Trash2 } from "lucide-react";
import {
  getChatModels,
  getModelMeta,
  isProviderRetired,
  PROVIDER_CATALOG,
} from "@charan-interiors/contracts";
import { authenticatedChatFetch } from "../../../app/api/chatApi";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { AssistantResponse } from "../../chat/publicApi";
import { getProviderChatRequestConfig, useProviderKeys } from "../../customize/publicApi";
import type { RoadmapNodeGuide } from "../data/nodeGuides";
import type { RoadmapTopicDescriptor } from "../services/roadmapProgressStore";

export interface TopicChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  isStreaming?: boolean;
  error?: string;
}

export interface TopicChatModelOption {
  id: string;
  name: string;
  badge?: string;
}

const QUICK_PROMPTS: ReadonlyArray<{ label: string; prompt: (topic: string) => string }> = [
  {
    label: "Explain simply",
    prompt: (topic) => `Explain "${topic}" simply with a clear mental model and key takeaways.`,
  },
  {
    label: "Real example",
    prompt: (topic) => `Show a practical real-world example of "${topic}" with annotated steps.`,
  },
  {
    label: "Quiz me",
    prompt: (topic) => `Give me 3 concise quiz questions to test my understanding of "${topic}".`,
  },
  {
    label: "Interview Qs",
    prompt: (topic) =>
      `What are the most common interview questions about "${topic}" and how should I answer them?`,
  },
];

interface RoadmapTopicChatComposerProps {
  topicTitle: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (overridePrompt?: string) => void;
  onStop?: () => void;
  isStreaming?: boolean;
  showQuickPrompts?: boolean;
  models?: readonly TopicChatModelOption[];
  selectedModelId?: string;
  onSelectModel?: (modelId: string) => void;
}

export const RoadmapTopicChatComposer: React.FC<RoadmapTopicChatComposerProps> = ({
  topicTitle,
  value,
  onChange,
  onSubmit,
  onStop,
  isStreaming = false,
  showQuickPrompts = false,
  models = [],
  selectedModelId,
  onSelectModel,
}) => {
  const canSend = value.trim().length > 0 && !isStreaming;
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!modelMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setModelMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [modelMenuOpen]);

  const activeModel = models.find((m) => m.id === selectedModelId) ?? models[0];

  return (
    <div className="space-y-2">
      {/* Roadmap.sh-style contextual quick-prompt chips */}
      {showQuickPrompts && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Suggested questions">
          {QUICK_PROMPTS.map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={isStreaming}
              onClick={() => onSubmit(item.prompt(topicTitle))}
              className="inline-flex h-7 cursor-pointer items-center rounded-full border border-[var(--border-weak)] bg-[var(--surface-raised)] px-2.5 text-[11px] font-medium text-[var(--text-weak)] transition-colors hover:border-[var(--text-muted)] hover:text-[var(--text-strong)] disabled:opacity-40"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {/* Full Chat-style Composer with integrated Model Picker */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canSend) onSubmit();
        }}
        className="rounded-2xl border border-[var(--border-weak)] bg-[var(--surface-raised)] px-3 pt-2.5 pb-2 transition-colors focus-within:border-[var(--text-muted)]"
      >
        <textarea
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (canSend) onSubmit();
            }
          }}
          placeholder={`Ask about "${topicTitle}"…`}
          aria-label={`Ask about ${topicTitle}`}
          className="max-h-32 min-h-[24px] w-full resize-none border-0 bg-transparent p-0 text-[13px] leading-5 text-[var(--text-strong)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />

        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            {models.length > 0 && activeModel && onSelectModel && (
              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  data-testid="roadmap-chat-model-picker"
                  aria-haspopup="listbox"
                  aria-expanded={modelMenuOpen}
                  onClick={() => setModelMenuOpen((prev) => !prev)}
                  className="inline-flex h-6 max-w-[190px] cursor-pointer items-center gap-1 rounded-full border-0 bg-[var(--surface-inset)] px-2 text-[11px] font-medium text-[var(--text-weak)] transition-colors hover:text-[var(--text-strong)]"
                >
                  <span className="truncate">{activeModel.name}</span>
                  <ChevronDown
                    size={11}
                    className={`shrink-0 text-[var(--text-muted)] transition-transform ${
                      modelMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {modelMenuOpen && (
                  <div
                    role="listbox"
                    aria-label="Choose model"
                    className="absolute bottom-[calc(100%+6px)] left-0 z-[90] max-h-60 w-60 overflow-y-auto rounded-xl border border-[var(--border-weak)] bg-[var(--surface-base)] p-1 shadow-[0_12px_36px_rgba(0,0,0,0.22)] cool-scrollbar"
                  >
                    {models.map((m) => {
                      const isSelected = m.id === activeModel.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => {
                            onSelectModel(m.id);
                            setModelMenuOpen(false);
                          }}
                          className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border-0 px-2.5 py-1.5 text-left text-[12px] transition-colors ${
                            isSelected
                              ? "bg-[var(--surface-inset)] font-medium text-[var(--text-strong)]"
                              : "bg-transparent font-normal text-[var(--text-weak)] hover:bg-[var(--surface-raised)] hover:text-[var(--text-strong)]"
                          }`}
                        >
                          <span className="truncate">{m.name}</span>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {m.badge && (
                              <span className="text-[10px] text-[var(--text-muted)]">
                                {m.badge}
                              </span>
                            )}
                            {isSelected && (
                              <Check
                                size={12}
                                strokeWidth={2}
                                className="text-[var(--text-strong)]"
                              />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <span
              title="Roadmap topic, summary, and resources are attached to this chat"
              className="hidden items-center gap-1 rounded-full px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)] sm:inline-flex"
            >
              <Sparkles size={10} aria-hidden="true" />
              <span className="truncate max-w-[90px]">Topic context</span>
            </span>
          </div>

          {isStreaming && onStop ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop generating"
              className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-[var(--text-strong)] text-[var(--surface-base)] transition-opacity hover:opacity-85"
            >
              <Square size={10} fill="currentColor" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!canSend}
              aria-label="Send message"
              className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-[var(--text-strong)] text-[var(--surface-base)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <ArrowUp size={14} strokeWidth={2.25} aria-hidden="true" />
            </button>
          )}
        </div>
      </form>
    </div>
  );
};

interface RoadmapTopicChatThreadProps {
  topicTitle: string;
  messages: TopicChatMessage[];
  isStreaming: boolean;
  startedAt?: number | undefined;
  onReset: () => void;
  onBackToGuide?: () => void;
}

export const RoadmapTopicChatThread: React.FC<RoadmapTopicChatThreadProps> = ({
  topicTitle,
  messages,
  isStreaming,
  startedAt,
  onReset,
  onBackToGuide,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  return (
    <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-4 sm:px-6 cool-scrollbar">
      <div className="mx-auto w-full max-w-3xl space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-weak)] pb-2.5">
          <div className="flex min-w-0 items-center gap-2">
            {onBackToGuide && (
              <button
                type="button"
                onClick={onBackToGuide}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
              >
                <ArrowLeft size={11} aria-hidden="true" />
                <span>Guide</span>
              </button>
            )}
            <span className="truncate text-[11.5px] font-medium text-[var(--text-muted)]">
              {topicTitle}
            </span>
          </div>
          {!isStreaming && messages.length > 0 && (
            <button
              type="button"
              onClick={onReset}
              aria-label="Clear chat"
              title="Clear chat history"
              className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--border-weak)] bg-transparent px-2.5 text-[11px] font-medium text-[var(--text-weak)] transition-colors hover:border-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
            >
              <Trash2 size={11} aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {messages.map((msg) =>
          msg.role === "user" ? (
            <div key={msg.id} className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl bg-[var(--surface-inset)] px-3.5 py-2 text-[13px] leading-5 text-[var(--text-strong)]">
                {msg.content}
              </div>
            </div>
          ) : (
            <div
              key={msg.id}
              className="min-w-0 space-y-2 text-[13.5px] leading-6 text-[var(--text-strong)]"
            >
              {msg.content || msg.isStreaming ? (
                <AssistantResponse
                  content={msg.content}
                  isStreaming={Boolean(msg.isStreaming)}
                  workLabel={`Thinking about ${topicTitle}`}
                  runStartedAt={startedAt}
                />
              ) : null}
              {msg.error ? (
                <p className="rounded-xl bg-rose-500/10 px-3 py-2 text-[12px] text-rose-500">
                  {msg.error}
                </p>
              ) : null}
            </div>
          )
        )}
      </div>
    </div>
  );
};

async function readTopicChatStream(
  response: Response,
  onDelta: (delta: string) => void
): Promise<void> {
  if (!response.body) throw new Error("No response stream returned.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";

  const processLine = (line: string) => {
    if (!line.startsWith("data: ")) return;
    const raw = line.slice(6).trim();
    if (!raw || raw === "[DONE]") return;
    try {
      const data = JSON.parse(raw) as { type?: string; delta?: string; error?: string };
      if (data.type === "delta" && typeof data.delta === "string") {
        onDelta(data.delta);
      } else if (data.type === "error") {
        throw new Error(typeof data.error === "string" ? data.error : "Topic chat failed.");
      }
    } catch (err) {
      if (err instanceof Error && err.message !== "Unexpected end of JSON input") {
        throw err;
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    pending += decoder.decode(value, { stream: !done });
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) processLine(line);
    if (done) break;
  }
  if (pending.trim()) processLine(pending);
}

export function useRoadmapTopicChat({
  roadmapId,
  roadmapTitle,
  topic,
  nodeGuide,
}: {
  roadmapId?: string;
  roadmapTitle: string;
  topic: RoadmapTopicDescriptor;
  nodeGuide?: RoadmapNodeGuide | null;
}) {
  const { user } = useChatAuth();
  const { hasKey, hasAccessToFreeModels } = useProviderKeys();
  const [messages, setMessages] = useState<TopicChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [startedAt, setStartedAt] = useState<number>();
  const abortRef = useRef<AbortController | null>(null);

  const modelOptions = useMemo<TopicChatModelOption[]>(() => {
    const all = getChatModels();
    return all
      .filter((m) => {
        if (m.id === "custom-model") return false;
        const meta = getModelMeta(m.id);
        if (isProviderRetired(meta.provider)) return false;
        return meta.isFree ? hasAccessToFreeModels : hasKey(meta.provider);
      })
      .map((m) => {
        const meta = getModelMeta(m.id);
        return {
          id: m.id,
          name: m.name,
          badge: meta.isFree ? "Free" : PROVIDER_CATALOG[meta.provider]?.name,
        };
      });
  }, [hasAccessToFreeModels, hasKey]);

  const [selectedModelId, setSelectedModelId] = useState<string>(() => modelOptions[0]?.id ?? "");

  useEffect(() => {
    if (modelOptions.length === 0) {
      if (selectedModelId) setSelectedModelId("");
      return;
    }
    if (!modelOptions.some((m) => m.id === selectedModelId)) {
      setSelectedModelId(modelOptions[0]!.id);
    }
  }, [modelOptions, selectedModelId]);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setMessages([]);
    setDraft("");
    setIsStreaming(false);
  }, [topic.id]);

  const stop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
    setMessages((prev) => prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)));
  };

  const reset = () => {
    stop();
    setMessages([]);
    setDraft("");
  };

  const send = async (overridePrompt?: string) => {
    const question = (overridePrompt ?? draft).trim();
    if (!question || isStreaming) return;

    const userMsg: TopicChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: question,
    };
    const assistantId = `assistant-${Date.now() + 1}`;
    const assistantMsg: TopicChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      isStreaming: true,
    };

    const history = messages
      .filter((m) => !m.error && m.content.trim().length > 0)
      .slice(-12)
      .map(({ role, content }) => ({ role, content }));

    setDraft("");
    setIsStreaming(true);
    setStartedAt(Date.now());
    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const model = selectedModelId || modelOptions[0]?.id;
      if (!model) {
        throw new Error("Connect a provider key in Customize → Providers to chat.");
      }
      const provider = getProviderChatRequestConfig(model, user?.uid ?? null);
      const resourceLines = (nodeGuide?.resources ?? [])
        .map((r) => `- ${r.title} (${r.url})`)
        .join("\n");
      const subTopicLines = (topic.subTopics ?? []).map((s) => `- ${s.text}`).join("\n");
      const evidenceText = [
        `Roadmap: ${roadmapTitle}`,
        `Topic: ${topic.title}`,
        topic.sectionTitle ? `Section: ${topic.sectionTitle}` : "",
        topic.groupTitle ? `Group: ${topic.groupTitle}` : "",
        nodeGuide?.description ? `Summary: ${nodeGuide.description}` : "",
        subTopicLines ? `Subtopics:\n${subTopicLines}` : "",
        resourceLines ? `Resources:\n${resourceLines}` : "",
      ]
        .filter(Boolean)
        .join("\n\n")
        .slice(0, 8_000);

      const init: RequestInit = {
        method: "POST",
        headers: provider.headers,
        signal: controller.signal,
        body: JSON.stringify({
          chapterId: `roadmap:${roadmapId ?? "map"}:${topic.id}`.slice(0, 200),
          chapterTitle: `${roadmapTitle} — ${topic.title}`.slice(0, 300),
          startPage: 1,
          endPage: 1,
          question: question.slice(0, 8_000),
          model,
          ...provider.customModelFields,
          history,
          evidence: [
            {
              id: `topic-context-${topic.id}`.slice(0, 300),
              pageNumber: 1,
              text: evidenceText || topic.title.slice(0, 8_000),
            },
          ],
        }),
      };

      const res = await (user?.uid
        ? authenticatedChatFetch("/api/chat/chapter/stream", init, user.uid)
        : fetch("/api/chat/chapter/stream", init));

      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errPayload.error || `Request failed (${res.status})`);
      }

      await readTopicChatStream(res, (delta) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + delta } : m))
        );
      });
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        const message = err instanceof Error ? err.message : "Could not complete response.";
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, error: message, isStreaming: false } : m))
        );
      }
    } finally {
      setIsStreaming(false);
      setMessages((prev) => prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)));
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  return {
    messages,
    draft,
    setDraft,
    isStreaming,
    startedAt,
    send,
    stop,
    reset,
    hasChat: messages.length > 0,
    modelOptions,
    selectedModelId,
    setSelectedModelId,
  };
}
