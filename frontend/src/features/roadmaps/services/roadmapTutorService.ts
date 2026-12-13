import {
  authenticatedChatFetch,
  consumeChatStream,
  formatChatRequestError,
} from "../../../app/api/chatApi";
import { getProviderChatRequestConfig } from "../../customize/publicApi";
import type { RoadmapTopicDescriptor } from "./roadmapProgressStore";

export const DEFAULT_ROADMAP_TUTOR_MODEL = "openrouter-nemotron-3.5-lightning-free";

/** Use the learner's configured custom model once its provider key is connected; otherwise stay on the free tier. */
export function resolveRoadmapTutorModel(
  customModelId: string,
  hasCustomModelKey: boolean
): string {
  return customModelId.trim() && hasCustomModelKey ? "custom-model" : DEFAULT_ROADMAP_TUTOR_MODEL;
}

export interface RoadmapQuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface ParsedMasteryResponse {
  markdown: string;
  questions: RoadmapQuizQuestion[];
}

export function buildTopicContextSummary(
  roadmapTitle: string,
  topic: RoadmapTopicDescriptor,
  note?: string
): string {
  const parts = [
    `Roadmap: ${roadmapTitle}`,
    topic.sectionTitle ? `Section: ${topic.sectionTitle}` : "",
    topic.stageTitle && topic.stageTitle !== topic.title ? `Stage: ${topic.stageTitle}` : "",
    topic.groupTitle && topic.groupTitle !== topic.title ? `Group: ${topic.groupTitle}` : "",
    `Topic: ${topic.title}`,
    topic.summary ? `Overview: ${topic.summary}` : "",
    topic.noteAfter ? `Track note: ${topic.noteAfter}` : "",
    topic.projectIdea ? `Checkpoint project: ${topic.projectIdea}` : "",
    note?.trim() ? `Learner notes: ${note.trim()}` : "",
  ].filter(Boolean);

  return parts.join("\n");
}

export function buildExplainPrompt(
  roadmapTitle: string,
  topic: RoadmapTopicDescriptor,
  note?: string
): string {
  const context = buildTopicContextSummary(roadmapTitle, topic, note);
  return [
    `Teach me "${topic.title}" in the context of the ${roadmapTitle} roadmap.`,
    "",
    context,
    "",
    "Keep it sharp and practical (around 200-300 words):",
    "1. **Core mental model** — what problem it solves and how it works.",
    "2. **Concrete example** — a short snippet, command, or real engineering scenario.",
    "3. **Common pitfalls & trade-offs** — what engineers get wrong in production.",
  ].join("\n");
}

export function buildMasteryCheckPrompt(
  roadmapTitle: string,
  topic: RoadmapTopicDescriptor,
  note?: string
): string {
  const context = buildTopicContextSummary(roadmapTitle, topic, note);
  return [
    `Create a concise 3-question diagnostic quiz to verify practical mastery of "${topic.title}" for the ${roadmapTitle} roadmap.`,
    "",
    context,
    "",
    "Return ONLY a JSON code block tagged `roadmap-quiz` matching this exact schema (no extra prose outside the fence):",
    "```roadmap-quiz",
    "{",
    '  "questions": [',
    "    {",
    '      "question": "Practical scenario question?",',
    '      "options": ["Option A", "Option B", "Option C", "Option D"],',
    '      "correctIndex": 0,',
    '      "explanation": "One-sentence explanation of why."',
    "    }",
    "  ]",
    "}",
    "```",
  ].join("\n");
}

export function buildCustomTopicPrompt(
  roadmapTitle: string,
  topic: RoadmapTopicDescriptor,
  question: string,
  note?: string
): string {
  const context = buildTopicContextSummary(roadmapTitle, topic, note);
  return [
    `Context:\n${context}`,
    "",
    `Question about "${topic.title}": ${question.trim()}`,
    "",
    "Answer concisely with practical engineering depth.",
  ].join("\n");
}

export function buildFullChatHandoffPrompt(
  roadmapTitle: string,
  topic: RoadmapTopicDescriptor,
  note?: string,
  latestReply?: string
): string {
  const context = buildTopicContextSummary(roadmapTitle, topic, note);
  const lines = [
    `I am studying **${topic.title}** in the **${roadmapTitle}** roadmap and want to go deeper.`,
    "",
    context,
  ];
  if (latestReply?.trim()) {
    lines.push("", "What we covered so far:", latestReply.trim().slice(0, 1200));
  }
  lines.push("", "Help me master the next practical details, edge cases, or exercises.");
  return lines.join("\n");
}

function isValidQuizQuestion(value: unknown): value is Omit<RoadmapQuizQuestion, "id"> {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.question !== "string" || !candidate.question.trim()) return false;
  if (!Array.isArray(candidate.options) || candidate.options.length < 2) return false;
  if (!candidate.options.every((opt) => typeof opt === "string" && opt.trim().length > 0)) {
    return false;
  }
  if (
    typeof candidate.correctIndex !== "number" ||
    !Number.isInteger(candidate.correctIndex) ||
    candidate.correctIndex < 0 ||
    candidate.correctIndex >= candidate.options.length
  ) {
    return false;
  }
  if (typeof candidate.explanation !== "string") return false;
  return true;
}

/**
 * Extracts structured diagnostic questions from a `roadmap-quiz` fenced block when present,
 * falling back gracefully to raw markdown if the model returned free-form text.
 */
export function parseMasteryQuizResponse(rawContent: string): ParsedMasteryResponse {
  const fenceMatch = rawContent.match(/```(?:roadmap-quiz|json)\s*([\s\S]*?)```/i);
  const jsonCandidate = fenceMatch?.[1]?.trim() ?? rawContent.trim();

  if (jsonCandidate.startsWith("{")) {
    try {
      const parsed = JSON.parse(jsonCandidate) as { questions?: unknown };
      if (Array.isArray(parsed.questions)) {
        const questions: RoadmapQuizQuestion[] = parsed.questions
          .filter(isValidQuizQuestion)
          .slice(0, 5)
          .map((item, index) => ({
            id: `q-${index + 1}`,
            question: item.question.trim(),
            options: item.options.map((opt) => opt.trim()),
            correctIndex: item.correctIndex,
            explanation: item.explanation.trim(),
          }));

        if (questions.length > 0) {
          const strippedMarkdown = fenceMatch ? rawContent.replace(fenceMatch[0], "").trim() : "";
          return { markdown: strippedMarkdown, questions };
        }
      }
    } catch {
      // Partial stream or malformed JSON falls back to markdown display until valid.
    }
  }

  return { markdown: rawContent, questions: [] };
}

export interface StreamRoadmapTutorOptions {
  prompt: string;
  roadmapTitle: string;
  userId?: string | null;
  signal?: AbortSignal;
  model?: string;
  onDelta: (accumulatedText: string) => void;
}

export async function streamRoadmapTutorReply({
  prompt,
  roadmapTitle,
  userId = null,
  signal,
  model = DEFAULT_ROADMAP_TUTOR_MODEL,
  onDelta,
}: StreamRoadmapTutorOptions): Promise<string> {
  const providerConfig = getProviderChatRequestConfig(model, userId);
  const requestInit: RequestInit = {
    method: "POST",
    headers: providerConfig.headers,
    body: JSON.stringify({
      messages: [{ role: "user", content: prompt }],
      model,
      ...providerConfig.customModelFields,
      context: {
        docTitle: `${roadmapTitle} Roadmap`,
      },
    }),
    signal,
  };

  const response = await (userId
    ? authenticatedChatFetch("/api/chat/stream", requestInit, userId)
    : fetch("/api/chat/stream", requestInit));

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (
      response.status === 401 &&
      typeof payload?.error === "string" &&
      payload.error.startsWith("MISSING_API_KEY:")
    ) {
      throw new Error(
        `Connect a provider API key in Customize → Providers to ask Sara about ${roadmapTitle}.`
      );
    }
    throw new Error(formatChatRequestError(payload, response.status));
  }

  let accumulated = "";
  const finalResult = await consumeChatStream(response, (delta) => {
    accumulated += delta;
    onDelta(accumulated);
  });

  if (typeof finalResult === "string" && finalResult.trim() && !accumulated.trim()) {
    accumulated = finalResult;
    onDelta(accumulated);
  }

  return accumulated;
}
