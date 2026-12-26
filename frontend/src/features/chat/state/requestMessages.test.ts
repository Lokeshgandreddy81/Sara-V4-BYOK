import assert from "node:assert/strict";
import test from "node:test";
import {
  ChatMessageSchema,
  ChatRequestSchema,
  MAX_CHAT_MESSAGE_CHARS,
} from "@charan-interiors/contracts";
import { filesForMessage, rememberText } from "../../../app/files/attachedFiles";
import type { ChatMessage } from "../components/chatTypes";
import { buildLocalMessages, buildRequestMessages } from "./requestMessages";

const user = (content: string): ChatMessage => ({ id: content, role: "user", content });
const answerWithNote = (text: string): ChatMessage => ({
  id: "answer",
  role: "assistant",
  content: "Supplier B.",
  activities: [
    { id: "tool", kind: "tool", summary: "Running web_search" },
    { id: "note", kind: "note", summary: "Read your message", text },
  ],
});

test("what the user said during an answer is part of the request in later turns", () => {
  const messages = buildRequestMessages([
    user("Compare suppliers"),
    answerWithNote("Only from the EU"),
    user("Why B?"),
  ]);
  assert.deepEqual(messages, [
    {
      role: "user",
      content: "Compare suppliers\n\n[Sent while you were answering]:\nOnly from the EU",
    },
    { role: "assistant", content: "Supplier B." },
    { role: "user", content: "Why B?" },
  ]);
});

test("a request with notes stays within what the server accepts", () => {
  const [request] = buildRequestMessages([
    user("x".repeat(MAX_CHAT_MESSAGE_CHARS - 10)),
    answerWithNote("Only EU"),
  ]);
  assert.ok(ChatMessageSchema.safeParse(request).success);
});

const chat = (questions: number, answer = "Answer"): ChatMessage[] =>
  Array.from({ length: questions * 2 + 1 }, (_, index) => ({
    id: String(index),
    role: index % 2 ? ("assistant" as const) : ("user" as const),
    content: index % 2 ? answer : `Question ${index / 2 + 1}`,
  }));

test("a chat of any length can go on, with its newest messages", () => {
  for (const messages of [chat(60), chat(5_000), chat(60, "A long report. ".repeat(10_000))]) {
    const sent = buildRequestMessages(messages);
    assert.ok(ChatRequestSchema.safeParse({ messages: sent, model: "any-model" }).success);
    assert.ok(JSON.stringify(sent).length < 3_000_000);
    assert.equal(sent[0]!.role, "user");
    assert.equal(sent.at(-1)!.content, messages.at(-1)!.content);
  }
  assert.equal(buildRequestMessages(chat(60)).length, 121, "nothing is left out needlessly");
});

test("each question names its files, also when the question itself is too old to be sent", () => {
  const pdf = { id: "f1", name: "book.pdf", size: 9, documentHash: "abc" };
  const photo = { id: "f2", name: "board.png", size: 9, type: "image/png", base64Data: "aGk=" };
  const [first, ...rest] = chat(1);
  const [question] = buildRequestMessages([{ ...first!, attachments: [pdf, photo] }, ...rest]);
  const names = [{ documentId: "abc", name: "book.pdf" }, { name: "board.png" }];
  assert.deepEqual(question!.attachments, names);

  const [oldest, ...others] = chat(5_000);
  const sent = buildRequestMessages([{ ...oldest!, attachments: [pdf, photo] }, ...others]);
  assert.notEqual(sent[0]!.content, oldest!.content);
  assert.deepEqual(sent[0]!.attachments, names);
  assert.ok(ChatRequestSchema.safeParse({ messages: sent, model: "any-model" }).success);
});

test("a local model gets the files and quotes of the whole chat next to the newest question", () => {
  const file = (name: string, content: string) => ({
    id: name,
    name,
    size: content.length,
    type: "text/plain",
    uploadedAt: 0,
    content,
  });
  const attached = [
    file("notes.md", "The exam is on 14 May."),
    file("book.txt", "x".repeat(50_000)),
  ];
  rememberText(attached);
  const [first, answer, question] = buildLocalMessages([
    { ...user("When is it?"), attachments: filesForMessage(attached) },
    { id: "answer", role: "assistant", content: "On 14 May." },
    { ...user("Explain this."), quotes: [{ id: "quote", text: "Opportunity cost" }] },
  ]);
  assert.deepEqual(first, { role: "user", content: "When is it?" });
  assert.deepEqual(answer, { role: "assistant", content: "On 14 May." });
  assert.match(
    question!.content,
    /^\[Attached file: notes\.md\]\nThe exam is on 14 May\.\n\n\[Attached file: book\.txt, only the beginning\]\nx+\n\n/
  );
  assert.match(question!.content, /Opportunity cost[\s\S]*Explain this\.$/);
  assert.ok(question!.content.length < 25_000);
});

test("a local model gets a short file whole, with every question", () => {
  const notes = {
    id: "short",
    name: "short.md",
    size: 22,
    type: "text/markdown",
    uploadedAt: 0,
    content: "The exam is on 14 May.",
  };
  rememberText([notes]);
  const messages = buildLocalMessages([
    { ...user("When is it?"), attachments: filesForMessage([notes]) },
    { id: "answer", role: "assistant", content: "On 14 May." },
    user("And where?"),
  ]);
  assert.equal(
    messages.at(-1)!.content,
    "[Attached file: short.md]\nThe exam is on 14 May.\n\nAnd where?"
  );
});
