import React, { useEffect, useRef, useState } from "react";
import { ArrowUp, RotateCcw, Square } from "lucide-react";
import { getChatModels } from "@charan-interiors/contracts";
import { authenticatedChatFetch } from "../../../app/api/chatApi";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { AssistantResponse } from "../../chat/components/AssistantResponse";
import { ThinkingProgressIndicator } from "../../chat/components/ThinkingProgressIndicator";
import { getKeyForModel, getProviderChatRequestConfig } from "../../customize/publicApi";
import type { RoadmapNodeGuide } from "../data/nodeGuides";
import type { RoadmapTopicDescriptor } from "../services/roadmapProgressStore";

export interface TopicChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  isStreaming?: boolean;
  error?: string;
}

interface RoadmapTopicChatComposerProps {
  topicTitle: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop?: () => void;
  isStreaming?: boolean;
}

export const RoadmapTopicChatComposer: React.FC<RoadmapTopicChatComposerProps> = ({
  topicTitle,
  value,
  onChange,
  onSubmit,
  onStop,
  isStreaming = false,
}) => {
  const canSend = value.trim().length > 0 && !isStreaming;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) onSubmit();
      }}
      className="flex items-end gap-2 rounded-[14px] border border-[var(--border-weak)] bg-[var(--surface-raised,#fafafa)] px-3 py-2 transition-colors focus-within:border-[var(--text-muted,#808080)]"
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
        className="max-h-28 min-h-[24px] flex-1 resize-none bg-transparent py-0.5 text-[13px] leading-5 text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#808080)] focus:outline-none"
      />
      {isStreaming && onStop ? (
        <button
          type="button"
          onClick={onStop}
          aria-label="Stop generating"
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-85"
        >
          <Square size={11} fill="currentColor" aria-hidden="true" />
        </button>
      ) : (
        <button
          type="submit"
          disabled={!canSend}
          aria-label="Send message"
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
        >
          <ArrowUp size={14} strokeWidth={2.25} aria-hidden="true" />
        </button>
      )}
    </form>
  );
};

interface RoadmapTopicChatThreadProps {
  topicTitle: string;
  messages: TopicChatMessage[];
  isStreaming: boolean;
  elapsedSeconds: number;
  onReset: () => void;
}

export const RoadmapTopicChatThread: React.FC<RoadmapTopicChatThreadProps> = ({
  topicTitle,
  messages,
  isStreaming,
  elapsedSeconds,
  onReset,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  return (
    <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-weak)] pb-2.5">
        <span className="truncate text-[11.5px] font-medium text-[var(--text-muted,#808080)]">
          Topic chat · {topicTitle}
        </span>
        {!isStreaming && messages.length > 0 && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted,#808080)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)]"
          >
            <RotateCcw size={11} aria-hidden="true" />
            <span>New</span>
          </button>
        )}
      </div>

      {messages.map((msg) =>
        msg.role === "user" ? (
          <div key={msg.id} className="flex justify-end">
            <div className="max-w-[85%] rounded-[14px] bg-[var(--surface-inset,#f2f2f2)] px-3.5 py-2 text-[13px] leading-5 text-[var(--text-strong,#161616)]">
              {msg.content}
            </div>
          </div>
        ) : (
          <div key={msg.id} className="min-w-0 space-y-2 text-[13.5px] leading-6 text-[var(--text-strong,#161616)]">
            {msg.isStreaming && !msg.content && (
              <ThinkingProgressIndicator
                progress={{ mode: "status", summary: `Thinking about ${topicTitle}` }}
                elapsedSeconds={elapsedSeconds}
                collapseAfterResponse={false}
              />
            )}
            {msg.content ? (
              <AssistantResponse
                content={msg.content}
                isStreaming={Boolean(msg.isStreaming)}
              />
            ) : null}
            {msg.error ? (
              <p className="rounded-[10px] bg-red-500/10 px-3 py-2 text-[12px] text-red-500">
                {msg.error}
              </p>
            ) : null}
          </div>
        )
      )}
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
  const [messages, setMessages] = useState<TopicChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setMessages([]);
    setDraft("");
    setIsStreaming(false);
    setElapsedSeconds(0);
  }, [topic.id]);

  useEffect(() => {
    if (!isStreaming) return;
    const started = Date.now();
    const timer = setInterval(() => {
      setElapsedSeconds((Date.now() - started) / 1000);
    }, 250);
    return () => clearInterval(timer);
  }, [isStreaming]);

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

  const send = async () => {
    const question = draft.trim();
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
      .slice(-8)
      .map(({ role, content }) => ({ role, content }));

    setDraft("");
    setIsStreaming(true);
    setElapsedSeconds(0);
    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const models = getChatModels();
      const availableModel =
        models.find((m) => Boolean(getKeyForModel(m.id, user?.uid ?? null))) ??
        models.find((m) => m.id.includes("free") || m.isFree) ??
        models[0];
      const model = availableModel?.id ?? "gemini-2.5-flash";
      const provider = getProviderChatRequestConfig(model, user?.uid ?? null);
      const resourceLines = (nodeGuide?.resources ?? [])
        .map((r) => `- ${r.title} (${r.url})`)
        .join("\n");
      const evidenceText = [
        `Roadmap: ${roadmapTitle}`,
        `Topic: ${topic.title}`,
        topic.groupTitle ? `Group: ${topic.groupTitle}` : "",
        nodeGuide?.description ? `Summary: ${nodeGuide.description}` : "",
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
    elapsedSeconds,
    send,
    stop,
    reset,
    hasChat: messages.length > 0,
  };
}
