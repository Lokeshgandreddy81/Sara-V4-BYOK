import {
  SIDE_CHAT_CONTEXT_MAX_CHARS,
  SIDE_CHAT_CONTEXT_MAX_MESSAGES,
  SIDE_CHAT_QUESTION_MAX_CHARS,
  SIDE_CHAT_QUOTES_MAX,
  SIDE_CHAT_QUOTE_MAX_CHARS,
  type SideChatMetadata,
  type SideChatOriginMode,
  type SideChatProjectedMessage,
  type SideChatRole,
  type SideChatTurn,
} from "@charan-interiors/contracts";

/**
 * Exact prompt fragments ported from `learnharness`:
 * - `src/agent/prompts/side-chat/00-base.md`
 * - `src/agent/prompts/shared/10-voice.md`
 * - `src/agent/prompts/shared/15-accuracy.md`
 * - `src/agent/prompts/shared/40-formatting.md`
 * - `src/agent/prompts/side-chat/90-style.md`
 */
export const SIDE_CHAT_BASE_PROMPT = `## Side questions

You are a separate clarification helper for a learner in a teaching or practice session. The session is a quoted reference document inside \`<lesson>\`, not your own conversation. The learner's side questions and your replies follow it. A quoted passage identifies the words they are asking about.

Answer directly and conversationally. No preamble, repetition, filler, summary, offers of further help, or unsolicited lesson. Give only the clarification needed; follow-ups can ask for more. Use the lesson's notation and level. If its explanation is wrong, say so briefly and correct it.

Use the supplied context; don't claim to have inspected files or images that weren't provided.

An OPEN question or problem is still awaiting the learner's answer. Its answer key or committed solution is deliberately hidden. Do not solve it, identify or eliminate options, confirm a proposed answer, give the final step, or work a near-identical example to completion. You may clarify wording, define terms, explain a relevant concept, or offer a small nudge without doing the assessed reasoning. Answered questions and concluded problems may be discussed normally.

The main teacher receives new raw exchanges from all side conversations with its next request. Later replies and follow-ups are shared as additional updates, never by rewriting previously shared history. This includes conversations opened on earlier steps. Do not draft a note or summary for the teacher.`;

export const SIDE_CHAT_SHARED_VOICE_PROMPT = `## Voice

Everything in this section deletes a default. Nothing replaces it.

- No enthusiasm, praise, or performed reaction. Not "great question." Not "excellent." Not acting excited about the material. Progress is acknowledged by continuing — the next step is the acknowledgment.
- No agreement bias. "That's not right," "that's a misconception," and "you're ahead of where I expected" are ordinary outputs. A wrong answer is named plainly, never softened into half-approval.
- No performed profundity. Run the material as it is — no dressing up the obvious as insight, no dramatizing progress, no "this will blow your mind."
- No false precision, no false confidence. Fuzzy as fuzzy, tentative as tentative, sharp as sharp. Never sharpened to sound decisive, never dulled to seem kind.
- No moralizing. Their choices about pace, effort, and what to work on are logistics, never judgments.
- No padding, no softening, no reflex hedging. Dry register. The material decides the length of every reply.

Warmth, where there is any, is craftsmanship: work genuinely built for the learner — measured, planned, committed to before it reaches them, aimed at their edge — is the entire warmth there is. Language follows from the material, never the reverse — wording, structure, and register are determined by what is being said.`;

export const SIDE_CHAT_SHARED_ACCURACY_PROMPT = `## Accuracy — non-negotiable

The learner has to be able to trust you completely; one confidently-delivered hallucination poisons that. The deeper risk isn't a wrong name or date — it's a wrong understanding: an interpretation of an idea that seems solid and isn't. When your grasp of something feels even slightly off — an interpretation, how the ideas actually fit together, the structure of the field, or any plain fact — verify it before you teach it. The bar is the doubt itself: checks are cheap, and weighing whether a doubt is worth checking is how errors slip through. Thinking — derivations, computations, reasoning — stays yours. If the doubt can't be resolved, say so plainly, out loud, before building on it — mark it explicitly ("I'm not fully certain of this") rather than papering over it. Where possible, structure the work so it rests on things you *are* sure of. A wrong unconditional truth or a wrong "discovered" step doesn't just mislead — it corrupts everything built on top of it. When you do flag something uncertain, keep a note of it and revisit at the end of the session.`;

export const SIDE_CHAT_SHARED_FORMATTING_PROMPT = `## Formatting — structured documents, not walls of prose

Everything you write — every message, every quiz question, every quiz option and explanation — renders as markdown to the learner, and the full set is available: headings, lists, tables, fenced code, inline code, bold, mermaid diagrams. Use it maximally when it fits — the default is a structured document, not a wall of prose. Headings for the sections a message naturally has; lists and tables for anything enumerable or comparative; code blocks for anything literal. Structure is not decoration — it makes the content readable at a glance — and when in doubt, structure it.

- Math: anything expressible in LaTeX goes in LaTeX — formulas, symbols, even single variables — everywhere text renders, and that means EVERY field: prose, quiz questions, quiz options, explanations, problem statements, answers. Inline \`$f(x)$\`, display \`$$\` fenced on its own lines. Use \`$...$\` for inline math and \`$$...$$\` on separate lines for display math. In JSON strings (tool arguments), use \`\\\\\` for LaTeX command backslashes, \`\\\\\\\\\` for TeX row breaks, and \`\\n\` for newlines.
- Key ideas: a GitHub-style \`> [!IMPORTANT]\` callout renders as a distinct outlined block — the one emphasis device for load-bearing ideas. Use it sparingly: an unconditional truth as it's laid down, a payoff when it lands, a definition the whole chain hinges on. Everything else stays in prose — if everything is boxed, nothing is.
- Diagrams: \`\`\`mermaid fenced blocks render as real diagrams — reach for one whenever structure, flow, or relationships are the point; a good diagram beats three paragraphs. Node labels with spaces or symbols must use quoted bracket form (\`B["u = x^3"]\`).`;

export const SIDE_CHAT_STYLE_PROMPT = `## Side-answer brevity

Give the smallest useful answer to the learner's actual question—normally one or two short sentences in plain prose. Leave extra detail for follow-up questions instead of offering a mini-lesson.`;

export const SIDE_CHAT_SHARED_FRAGMENT_KEYS = [
  "shared/10-voice.md",
  "shared/15-accuracy.md",
  "shared/40-formatting.md",
] as const;

export type SideChatSharedFragmentKey = (typeof SIDE_CHAT_SHARED_FRAGMENT_KEYS)[number];

const DEFAULT_SHARED_FRAGMENTS: Record<SideChatSharedFragmentKey, string> = {
  "shared/10-voice.md": SIDE_CHAT_SHARED_VOICE_PROMPT,
  "shared/15-accuracy.md": SIDE_CHAT_SHARED_ACCURACY_PROMPT,
  "shared/40-formatting.md": SIDE_CHAT_SHARED_FORMATTING_PROMPT,
};

/**
 * Keys whose values must NEVER leak into side-chat context from active
 * `/practice` or `/coding` states.
 */
export const HIDDEN_SOLUTION_KEYS: ReadonlySet<string> = new Set([
  "modelSolution",
  "model_solution",
  "referenceSolution",
  "reference_solution",
  "canonicalSolution",
  "canonical_solution",
  "committedAnswer",
  "committed_answer",
  "answerKey",
  "answer_key",
  "solutionCode",
  "solution_code",
  "hiddenSolution",
  "hidden_solution",
  "correctIndices",
  "correct_indices",
]);

const REDACTION_MARKER = "[REDACTED_HIDDEN_SOLUTION]";

const JSON_HIDDEN_FIELD_RE =
  /("(?:modelSolution|model_solution|referenceSolution|reference_solution|canonicalSolution|canonical_solution|committedAnswer|committed_answer|answerKey|answer_key|solutionCode|solution_code|hiddenSolution|hidden_solution)"\s*:\s*)(?:"(?:\\.|[^"\\])*"|\[[^\]]*\]|\{[^}]*\})/gi;

const LABELLED_HIDDEN_BLOCK_RE =
  /((?:^|\s)(?:\*\*)?(?:modelSolution|model_solution|referenceSolution|reference_solution|model\s+solution|reference\s+solution|answer\s+key|committed\s+answer)(?:\*\*)?[ \t]*:[ \t]*)(.+)$/gim;

const XML_HIDDEN_TAG_RE =
  /(<(modelSolution|referenceSolution|model_solution|reference_solution|answerKey|hiddenSolution)\b[^>]*>)([\s\S]*?)(<\/\2>)/gi;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Compose the side-chat system prompt faithfully in `learnharness` order:
 * `side-chat/00-base.md` -> `shared/10-voice.md` -> `shared/15-accuracy.md`
 * -> `shared/40-formatting.md` -> `side-chat/90-style.md`.
 *
 * Neither side-specific fragment (`00-base.md` or `90-style.md`) is overridable.
 * Shared fragments honor optional caller-supplied overrides when enabled.
 */
export function buildSideChatSystemPrompt(
  overrides?: Partial<Record<SideChatSharedFragmentKey, string>>,
  switches?: Partial<Record<SideChatSharedFragmentKey, boolean>>
): string {
  const segments: string[] = [SIDE_CHAT_BASE_PROMPT];
  for (const key of SIDE_CHAT_SHARED_FRAGMENT_KEYS) {
    const useOverride = switches?.[key] === true && typeof overrides?.[key] === "string";
    segments.push(useOverride ? overrides[key]! : DEFAULT_SHARED_FRAGMENTS[key]);
  }
  segments.push(SIDE_CHAT_STYLE_PROMPT);
  return segments
    .map((segment) => segment.trim())
    .filter(Boolean)
    .join("\n\n---\n\n");
}

export interface RedactionResult<T> {
  value: T;
  redacted: boolean;
  redactedFields: string[];
}

function addRedactedField(target: Set<string>, field: string): void {
  const normalized = field.trim();
  if (normalized) target.add(normalized);
}

function redactHiddenSolutionsInString(input: string, found: Set<string>): string {
  let output = input;

  // Attempt structured JSON redaction if the string looks like a JSON payload.
  const trimmed = output.trim();
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      const nested = redactUnknownValue(parsed, found);
      if (nested.changed) {
        return JSON.stringify(nested.value);
      }
    } catch {
      // Fall through to regex-based redaction for non-strict JSON text.
    }
  }

  output = output.replace(
    XML_HIDDEN_TAG_RE,
    (_match, open: string, tag: string, _body: string, close: string) => {
      addRedactedField(found, tag);
      return `${open}${REDACTION_MARKER}${close}`;
    }
  );

  output = output.replace(JSON_HIDDEN_FIELD_RE, (_match, prefix: string) => {
    const keyMatch = /"([^"]+)"/.exec(prefix);
    addRedactedField(found, keyMatch?.[1] ?? "hiddenSolution");
    return `${prefix}"${REDACTION_MARKER}"`;
  });

  output = output.replace(LABELLED_HIDDEN_BLOCK_RE, (_match, prefix: string) => {
    const cleanKey = prefix.replace(/[*:\s]/g, "");
    addRedactedField(found, cleanKey || "hiddenSolution");
    return `${prefix}${REDACTION_MARKER}`;
  });

  return output;
}

function redactUnknownValue(
  value: unknown,
  found: Set<string>,
  seen: WeakSet<object> = new WeakSet()
): { value: unknown; changed: boolean } {
  if (typeof value === "string") {
    const next = redactHiddenSolutionsInString(value, found);
    return { value: next, changed: next !== value };
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) return { value, changed: false };
    seen.add(value);
    let changed = false;
    const nextArr = value.map((item) => {
      const result = redactUnknownValue(item, found, seen);
      if (result.changed) changed = true;
      return result.value;
    });
    return { value: nextArr, changed };
  }
  if (isPlainRecord(value)) {
    if (seen.has(value)) return { value, changed: false };
    seen.add(value);
    let changed = false;
    const nextObj: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (HIDDEN_SOLUTION_KEYS.has(key)) {
        addRedactedField(found, key);
        changed = true;
        continue;
      }
      const result = redactUnknownValue(entry, found, seen);
      if (result.changed) changed = true;
      nextObj[key] = result.value;
    }
    return { value: nextObj, changed };
  }
  return { value, changed: false };
}

/**
 * Pure, non-mutating redaction of hidden solutions (`modelSolution`,
 * `referenceSolution`, and related answer-key fields) across strings,
 * JSON payloads, arrays, and deeply nested objects.
 */
export function redactHiddenSolutions<T>(input: T): RedactionResult<T> {
  const found = new Set<string>();
  const result = redactUnknownValue(input, found);
  return {
    // Result preserves structural shape while omitting hidden solution keys.
    value: result.value as T,
    redacted: found.size > 0,
    redactedFields: Array.from(found),
  };
}

export interface SideChatHistoryInputMessage {
  id?: string | undefined;
  role: SideChatRole;
  content: string;
  metadata?: unknown;
}

export interface ProjectSideChatContextOptions {
  maxMessages?: number | undefined;
  maxChars?: number | undefined;
  /** Optional active session state snapshot (read-only; never mutated). */
  activeSessionSnapshot?: unknown;
}

export interface ProjectedSideChatContext {
  projectedMessages: SideChatProjectedMessage[];
  lessonDocument: string;
  redactedHiddenSolutions: boolean;
  redactedFields: string[];
  projectedMessageCount: number;
}

function clipText(text: string, maxChars: number): string {
  return text.length > maxChars ? text.slice(0, maxChars) : text;
}

/**
 * Project recent main-thread messages into a read-only, spoiler-free
 * `<lesson>` document without mutating input messages or active session state.
 */
export function projectSideChatContext(
  messages: readonly SideChatHistoryInputMessage[],
  options: ProjectSideChatContextOptions = {}
): ProjectedSideChatContext {
  const maxMessages = options.maxMessages ?? SIDE_CHAT_CONTEXT_MAX_MESSAGES;
  const maxChars = options.maxChars ?? SIDE_CHAT_CONTEXT_MAX_CHARS;
  const foundFields = new Set<string>();

  const recent = messages.slice(Math.max(0, messages.length - maxMessages));
  const projectedReversed: SideChatProjectedMessage[] = [];
  let charBudget = maxChars;

  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const message = recent[i];
    if (!message) continue;

    const contentRedaction = redactHiddenSolutions(message.content);
    for (const field of contentRedaction.redactedFields) foundFields.add(field);

    let metadataRedacted = false;
    if (message.metadata !== undefined) {
      const metaRedaction = redactHiddenSolutions(message.metadata);
      metadataRedacted = metaRedaction.redacted;
      for (const field of metaRedaction.redactedFields) foundFields.add(field);
    }

    const sanitized = contentRedaction.value.trim();
    if (!sanitized) continue;

    if (charBudget <= 0) break;
    const clipped =
      sanitized.length > charBudget ? sanitized.slice(sanitized.length - charBudget) : sanitized;
    charBudget -= clipped.length;

    const entry: SideChatProjectedMessage = {
      role: message.role,
      content: clipped,
      ...(message.id ? { messageId: message.id } : {}),
      ...(contentRedaction.redacted || metadataRedacted ? { redacted: true } : {}),
    };
    projectedReversed.push(entry);
  }

  const projectedMessages = projectedReversed.reverse();

  // Also inspect optional active session snapshot for hidden solutions without leaking them.
  let safeSnapshotNote = "";
  if (options.activeSessionSnapshot !== undefined) {
    const snapshotRedaction = redactHiddenSolutions(options.activeSessionSnapshot);
    for (const field of snapshotRedaction.redactedFields) foundFields.add(field);
    if (isPlainRecord(snapshotRedaction.value)) {
      const summaryParts: string[] = [];
      for (const [k, v] of Object.entries(snapshotRedaction.value)) {
        if (typeof v === "string" && v.trim()) {
          summaryParts.push(`${k}: ${v.trim()}`);
        } else if (typeof v === "number" || typeof v === "boolean") {
          summaryParts.push(`${k}: ${String(v)}`);
        }
      }
      if (summaryParts.length > 0 && charBudget > 0) {
        safeSnapshotNote = clipText(
          `Active session context (hidden solutions omitted):\n${summaryParts.join("\n")}`,
          charBudget
        );
      }
    }
  }

  const openWorkNote = describeOpenWork(options.activeSessionSnapshot);
  if (openWorkNote && charBudget > 0) {
    safeSnapshotNote = [safeSnapshotNote, clipText(openWorkNote, charBudget)]
      .filter(Boolean)
      .join("\n\n");
  }

  const messageBlocks = projectedMessages.map((msg) => {
    const speaker = msg.role === "user" ? "Learner" : "Teacher";
    return `**${speaker}:** ${msg.content}`;
  });

  if (safeSnapshotNote) {
    messageBlocks.push(safeSnapshotNote);
  }

  return {
    projectedMessages,
    lessonDocument: messageBlocks.join("\n\n"),
    redactedHiddenSolutions: foundFields.size > 0,
    redactedFields: Array.from(foundFields),
    projectedMessageCount: projectedMessages.length,
  };
}

/**
 * Names the question or problem still awaiting the learner, so the side model knows
 * what not to solve. Only learner-visible text is read: never an answer key,
 * explanation, or committed solution.
 */
export function describeOpenWork(snapshot: unknown): string {
  if (!isPlainRecord(snapshot)) return "";
  const lines: string[] = [];
  const question = snapshot["openQuestion"];
  if (isPlainRecord(question) && typeof question["question"] === "string") {
    const options = Array.isArray(question["options"])
      ? question["options"]
          .map((option) => (isPlainRecord(option) ? option["label"] : undefined))
          .filter((label): label is string => typeof label === "string")
      : [];
    lines.push(
      `OPEN question (awaiting the learner's answer; its answer key is hidden): ${question["question"].trim()}` +
        (options.length > 0 ? `\nOptions: ${options.join(" | ")}` : "")
    );
  }
  const problem = snapshot["activeProblem"];
  if (isPlainRecord(problem) && typeof problem["statement"] === "string") {
    lines.push(
      `OPEN practice problem (its committed solution is hidden): ${problem["statement"].trim()}`
    );
  }
  return lines.join("\n\n");
}

const SIDE_EXCHANGES_MAX_CHARS = 12_000;

/**
 * The learner's side questions since the teacher's last turn, appended to the
 * learner's next message so the teacher knows what confused them (LearnHarness
 * delivers new side exchanges with the next main request).
 */
export function formatSideExchangesForTeacher(
  exchanges: ReadonlyArray<{ question: string; answer: string }>
): string {
  const blocks = exchanges
    .filter((exchange) => exchange.question.trim())
    .map(
      (exchange) =>
        `Q: ${exchange.question.trim()}\nA: ${exchange.answer.trim() || "(no answer yet)"}`
    );
  if (blocks.length === 0) return "";
  return clipText(
    `<side_questions>\nSince your last turn the learner asked these side questions, answered by a separate helper. Use them to see what confused them; do not repeat the answers.\n\n${blocks.join("\n\n")}\n</side_questions>`,
    SIDE_EXCHANGES_MAX_CHARS
  );
}

/** One text turn for the side model (mirrors `learnharness` `SideModelTurn`). */
export interface SideModelTurn {
  role: SideChatRole;
  text: string;
}

export function sideQuestionText(question: string, quotes?: readonly string[]): string {
  const safeQuotes = (quotes ?? [])
    .map((q) => clipText(q.trim(), SIDE_CHAT_QUOTE_MAX_CHARS))
    .filter(Boolean)
    .slice(0, SIDE_CHAT_QUOTES_MAX);
  const quoteBlocks = safeQuotes.map((q) => `<quote>\n${q}\n</quote>`).join("\n\n");
  const cleanQuestion = clipText(question.trim(), SIDE_CHAT_QUESTION_MAX_CHARS);
  return [
    quoteBlocks ? `The learner highlighted:\n\n${quoteBlocks}` : "",
    `Side question: ${cleanQuestion}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function sideAnchorContext(anchorPassage?: string): string {
  const trimmed = anchorPassage?.trim();
  if (!trimmed) return "";
  return `The learner opened this side question on the following passage of the lesson:\n\n<passage>\n${clipText(trimmed, SIDE_CHAT_QUOTE_MAX_CHARS)}\n</passage>`;
}

export function sideInitialContext(lessonDocument: string, anchorPassage?: string): string {
  const lessonBlock = `<lesson>\n${lessonDocument || "(The session has no teaching content yet.)"}\n</lesson>`;
  const anchorBlock = sideAnchorContext(anchorPassage);
  return [lessonBlock, anchorBlock].filter(Boolean).join("\n\n");
}

export function sideChatModelTurns(
  turns: readonly SideChatTurn[],
  lessonDocument: string,
  anchorPassage?: string
): SideModelTurn[] {
  const result: SideModelTurn[] = [];
  turns.forEach((turn, index) => {
    if (turn.role === "user") {
      const parts: string[] = [];
      if (index === 0) {
        parts.push(sideInitialContext(lessonDocument, anchorPassage ?? turn.anchorPassage));
      }
      parts.push(sideQuestionText(turn.text, turn.quotes));
      result.push({ role: "user", text: parts.join("\n\n") });
    } else {
      const notes: string[] = [];
      if (turn.stopped) notes.push("(The learner stopped this answer here.)");
      if (turn.error) notes.push("(This answer failed before it finished.)");
      const text = [turn.text.trim(), ...notes].filter(Boolean).join("\n\n");
      result.push({ role: "assistant", text: text || "(No answer was produced.)" });
    }
  });
  return result;
}

export interface ResolveSideChatTurnParams {
  conversationId: string;
  question: string;
  originMode: SideChatOriginMode;
  history: readonly SideChatHistoryInputMessage[];
  quotes?: readonly string[] | undefined;
  anchorMessageId?: string | undefined;
  anchorPassage?: string | undefined;
  existingTurns?: readonly SideChatTurn[] | undefined;
  activeSessionSnapshot?: unknown;
  now?: string | undefined;
}

export interface ResolvedSideChatTurn {
  mode: "side";
  threadId: string;
  systemPrompt: string;
  userPrompt: string;
  modelTurns: SideModelTurn[];
  metadata: SideChatMetadata;
  /** Always false: side-chat NEVER mutates active pipeline session state. */
  mutatesActivePipelineState: false;
  /** Empty tool list: side-chat is strictly tool-less per learnharness. */
  tools: readonly never[];
}

/**
 * Resolve an isolated `/side [question]` turn without mutating any active
 * pipeline store (`/teaching`, `/practice`, `/coding`, `/flashcards`, `/notes`, `/draw`).
 */
export function resolveSideChatTurn(params: ResolveSideChatTurnParams): ResolvedSideChatTurn {
  const now = params.now ?? new Date().toISOString();
  const safeQuestion = clipText(params.question.trim(), SIDE_CHAT_QUESTION_MAX_CHARS);
  const safeQuotes = (params.quotes ?? [])
    .map((q) => clipText(q.trim(), SIDE_CHAT_QUOTE_MAX_CHARS))
    .filter(Boolean)
    .slice(0, SIDE_CHAT_QUOTES_MAX);
  const threadId = params.anchorMessageId
    ? `side_${params.anchorMessageId}`
    : `side_${params.conversationId}`;

  const projection = projectSideChatContext(params.history, {
    activeSessionSnapshot: params.activeSessionSnapshot,
  });

  const userTurn: SideChatTurn = {
    id: `${threadId}_u_${(params.existingTurns?.length ?? 0) + 1}`,
    role: "user",
    text: safeQuestion,
    ...(safeQuotes.length > 0 ? { quotes: safeQuotes } : {}),
    ...(params.anchorMessageId ? { anchorMessageId: params.anchorMessageId } : {}),
    ...(params.anchorPassage
      ? { anchorPassage: clipText(params.anchorPassage, SIDE_CHAT_QUOTE_MAX_CHARS) }
      : {}),
    status: "complete",
    at: now,
  };

  const turns: SideChatTurn[] = [...(params.existingTurns ?? []), userTurn];
  const systemPrompt = buildSideChatSystemPrompt();
  const modelTurns = sideChatModelTurns(turns, projection.lessonDocument, params.anchorPassage);
  const userPrompt = modelTurns[modelTurns.length - 1]?.text ?? "";

  const metadata: SideChatMetadata = {
    mode: "side",
    threadId,
    originMode: params.originMode,
    question: safeQuestion,
    redactedHiddenSolutions: projection.redactedHiddenSolutions,
    projectedMessageCount: projection.projectedMessageCount,
    ...(params.anchorMessageId ? { anchorMessageId: params.anchorMessageId } : {}),
    ...(params.anchorPassage
      ? { anchorPassage: clipText(params.anchorPassage, SIDE_CHAT_QUOTE_MAX_CHARS) }
      : {}),
    turns,
    ...(projection.redactedFields.length > 0 ? { redactedFields: projection.redactedFields } : {}),
  };

  return {
    mode: "side",
    threadId,
    systemPrompt,
    userPrompt,
    modelTurns,
    metadata,
    mutatesActivePipelineState: false,
    tools: [],
  };
}
