import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import type { ChapterChatRequest } from "@charan-interiors/contracts";
import { DocumentChunkRepository } from "../../../platform/rag/documentChunkRepository.js";
import {
  enrichChapterRequestWithHybridRag,
  enrichMainChatWithHybridRag,
  extractStreamingChapterAnswer,
  resolveChapterCitations,
  resolveChapterConflictFindings,
  resolveChapterAnswerReview,
  resolveChapterKnowledgeMap,
} from "./chapterChat.service.js";

const request = {
  evidence: [{ id: "passage-1", pageNumber: 7, text: "A supporting passage from the PDF." }],
  attachments: [{ name: "reference.txt", content: "A supporting passage from the attachment." }],
  images: [{ name: "diagram.png" }],
  imagePages: [{ pageNumber: 8 }],
} as unknown as ChapterChatRequest;

test("resolves citations to bounded excerpts from supplied text sources only", () => {
  const citations = resolveChapterCitations(request, ["p1", "A1", "I1", "V1", "MISSING"]);

  assert.deepEqual(citations, [
    {
      id: "passage-1",
      pageNumber: 7,
      excerpt: "A supporting passage from the PDF.",
    },
    {
      id: "attachment-1",
      sourceName: "reference.txt",
      excerpt: "A supporting passage from the attachment.",
    },
    { id: "image-1", sourceName: "diagram.png" },
    { id: "image-page-8", pageNumber: 8 },
  ]);
});

test("discards unknown aliases, de-duplicates references, and caps excerpt size and count", () => {
  const boundedRequest = {
    evidence: Array.from({ length: 10 }, (_, index) => ({
      id: `passage-${index + 1}`,
      pageNumber: index + 1,
      text: "x".repeat(2_000),
    })),
  } as unknown as ChapterChatRequest;

  const citations = resolveChapterCitations(boundedRequest, [
    "P1",
    "p1",
    "unknown",
    "P2",
    "P3",
    "P4",
    "P5",
    "P6",
    "P7",
    "P8",
    "P9",
  ]);

  assert.equal(citations.length, 8);
  assert.equal(citations[0]?.excerpt?.length, 1_200);
  assert.equal(
    citations.some((citation) => citation.id === "passage-9"),
    false
  );
});

test("comparison findings require host-resolved cross-source evidence", () => {
  const compareRequest = { ...request, analysisMode: "compare-sources" } as ChapterChatRequest;
  const result = resolveChapterConflictFindings(compareRequest, [
    {
      kind: "disagreement",
      statement: "The chapter gives a different date from the attachment.",
      citationIds: ["P1", "A1"],
    },
    {
      kind: "agreement",
      statement: "This reference is fabricated.",
      citationIds: ["P1", "A999"],
    },
    {
      kind: "disagreement",
      statement: "This only cites the selected chapter.",
      citationIds: ["P1"],
    },
    {
      kind: "open_question",
      statement: "The attachment does not specify the reason.",
      citationIds: ["A1"],
    },
  ]);

  assert.deepEqual(result.findings, [
    {
      kind: "disagreement",
      statement: "The chapter gives a different date from the attachment.",
      sourceIds: ["passage-1", "attachment-1"],
    },
    {
      kind: "open_question",
      statement: "The attachment does not specify the reason.",
      sourceIds: ["attachment-1"],
    },
  ]);
  assert.deepEqual(
    result.citations.map((citation) => citation.id),
    ["passage-1", "attachment-1"]
  );
});

test("comparison findings are unavailable outside explicit comparison mode", () => {
  const result = resolveChapterConflictFindings(request, [
    { kind: "disagreement", statement: "A conflict.", citationIds: ["P1", "A1"] },
  ]);
  assert.deepEqual(result, { findings: [], citations: [] });
});

test("knowledge map relationships resolve only supplied citations", () => {
  const mapRequest = { ...request, analysisMode: "knowledge-map" } as ChapterChatRequest;
  const result = resolveChapterKnowledgeMap(mapRequest, {
    nodes: [
      { id: "idea-a", label: "Shared idea", kind: "idea" },
      { id: "person-b", label: "Researcher", kind: "person" },
      { id: "unused", label: "Unconnected", kind: "event" },
    ],
    edges: [
      { from: "idea-a", to: "person-b", relation: "developed by", citationIds: ["P1", "A1"] },
      { from: "idea-a", to: "person-b", relation: "invented", citationIds: ["P999"] },
      { from: "idea-a", to: "missing", relation: "connects", citationIds: ["P1"] },
    ],
  });

  assert.deepEqual(result.knowledgeMap, {
    nodes: [
      { id: "idea-a", label: "Shared idea", kind: "idea" },
      { id: "person-b", label: "Researcher", kind: "person" },
    ],
    edges: [
      {
        from: "idea-a",
        to: "person-b",
        relation: "developed by",
        sourceIds: ["passage-1", "attachment-1"],
      },
    ],
  });
  assert.deepEqual(
    result.citations.map((citation) => citation.id),
    ["passage-1", "attachment-1"]
  );
});

test("knowledge map bounds nodes and edges and is unavailable outside its explicit mode", () => {
  const mapRequest = { ...request, analysisMode: "knowledge-map" } as ChapterChatRequest;
  const value = {
    nodes: Array.from({ length: 14 }, (_, index) => ({
      id: `n${index}`,
      label: `Node ${index}`,
      kind: "idea",
    })),
    edges: Array.from({ length: 18 }, () => ({
      from: "n0",
      to: "n1",
      relation: "supports",
      citationIds: ["P1"],
    })),
  };
  const result = resolveChapterKnowledgeMap(mapRequest, value);
  assert.equal(result.knowledgeMap?.nodes.length, 2);
  assert.equal(result.knowledgeMap?.edges.length, 16);
  assert.deepEqual(resolveChapterKnowledgeMap(request, value), { citations: [] });
});

test("knowledge map preserves a valid empty result so the UI can report missing connections", () => {
  const mapRequest = { ...request, analysisMode: "knowledge-map" } as ChapterChatRequest;
  assert.deepEqual(resolveChapterKnowledgeMap(mapRequest, { nodes: [], edges: [] }), {
    knowledgeMap: { nodes: [], edges: [] },
    citations: [],
  });
});

test("answer review resolves supported claims to supplied citations and drops unknown aliases", () => {
  const reviewRequest = { ...request, analysisMode: "answer-review" } as ChapterChatRequest;
  const result = resolveChapterAnswerReview(reviewRequest, {
    summary: "The answer covers the supported relationship.",
    supportedPoints: [
      { statement: "The PDF describes the idea.", citationIds: ["P1"] },
      { statement: "Unknown source claim.", citationIds: ["P999"] },
    ],
    missingInformation: ["The sources do not provide a date.", "", 4],
  });

  assert.deepEqual(result.answerReview, {
    summary: "The answer covers the supported relationship.",
    supportedPoints: [{ statement: "The PDF describes the idea.", sourceIds: ["passage-1"] }],
    missingInformation: ["The sources do not provide a date."],
  });
  assert.deepEqual(
    result.citations.map((citation) => citation.id),
    ["passage-1"]
  );
});

test("answer review bounds output and is unavailable outside explicit review mode", () => {
  const reviewRequest = { ...request, analysisMode: "answer-review" } as ChapterChatRequest;
  const result = resolveChapterAnswerReview(reviewRequest, {
    summary: "x".repeat(600),
    supportedPoints: Array.from({ length: 8 }, (_, index) => ({
      statement: `Point ${index}`,
      citationIds: ["P1"],
    })),
    missingInformation: Array.from({ length: 8 }, (_, index) => `Gap ${index}`),
  });
  assert.equal(result.answerReview?.summary.length, 500);
  assert.equal(result.answerReview?.supportedPoints.length, 5);
  assert.equal(result.answerReview?.missingInformation.length, 5);
  assert.deepEqual(resolveChapterAnswerReview(request, {}), { citations: [] });
});

test("enrichChapterRequestWithHybridRag retrieves across chapters, isolates chapter scope, and falls back when unindexed", async () => {
  const sqlite = new Database(":memory:");
  const repo = new DocumentChunkRepository(sqlite, { driver: "sqlite" });
  await repo.upsertDocumentChunks("user-a", {
    documentId: "doc-book-1",
    documentTitle: "Graph Engineering",
    chunks: [
      {
        chunkIndex: 0,
        pageNumber: 2,
        headingPath: "Chapter 2: Foundations",
        content: "Adjacency lists store outgoing edges compactly.",
      },
      {
        chunkIndex: 1,
        pageNumber: 12,
        headingPath: "Chapter 8: Temporal Graphs",
        content: "Temporal graphs extend adjacency lists with decay weights.",
      },
    ],
  });

  const baseReq = {
    chapterId: "ch-8",
    chapterTitle: "Chapter 8: Temporal Graphs",
    documentId: "doc-book-1",
    startPage: 10,
    endPage: 14,
    question: "How do decay weights relate to adjacency lists?",
    model: "gemini-3.5-flash-lite",
    history: [],
    evidence: [{ id: "client-p1", pageNumber: 12, text: "Client fallback snippet." }],
  } as ChapterChatRequest;

  const docScoped = await enrichChapterRequestWithHybridRag(
    "user-a",
    { ...baseReq, searchScope: "document" },
    { repository: repo }
  );
  assert.deepEqual(
    docScoped.evidence.map((e) => e.pageNumber).sort((a, b) => a - b),
    [2, 12]
  );

  const chapterScoped = await enrichChapterRequestWithHybridRag(
    "user-a",
    { ...baseReq, searchScope: "chapter" },
    { repository: repo }
  );
  assert.deepEqual(
    chapterScoped.evidence.map((e) => e.pageNumber),
    [12]
  );

  // Another user or unindexed document falls back cleanly to client evidence.
  const otherUser = await enrichChapterRequestWithHybridRag(
    "user-b",
    { ...baseReq, searchScope: "document" },
    { repository: repo }
  );
  assert.deepEqual(otherUser.evidence, baseReq.evidence);
});

test("extractStreamingChapterAnswer streams plain ANSWER text without leaking envelope labels", () => {
  assert.equal(extractStreamingChapterAnswer(""), "");
  assert.equal(extractStreamingChapterAnswer("ANS"), "");
  assert.equal(extractStreamingChapterAnswer("Unformatted preamble"), "");
  assert.equal(extractStreamingChapterAnswer("ANSWER: Raft elects"), "Raft elects");
  assert.equal(
    extractStreamingChapterAnswer("ANSWER: Line one\n- bullet\nCIT"),
    "Line one\n- bullet"
  );
  assert.equal(
    extractStreamingChapterAnswer("ANSWER: Line one\nCITATIONS: P1\nABSTAINED: false"),
    "Line one"
  );
  assert.equal(
    extractStreamingChapterAnswer("ANSWER: Safe answer.\nABST"),
    "Safe answer."
  );
});

test("enrichMainChatWithHybridRag compresses indexed large PDFs to top-8 page-tagged excerpts and falls back cleanly", async () => {
  const sqlite = new Database(":memory:");
  const repo = new DocumentChunkRepository(sqlite, { driver: "sqlite" });
  await repo.upsertDocumentChunks("user-main", {
    documentId: "doc-prompt-v4",
    documentTitle: "Prompt Engineering Volume 4",
    chunks: [
      {
        chunkIndex: 0,
        pageNumber: 3,
        headingPath: "Chapter 1: Modality",
        content: "Native-language reasoning preserves register distinctions across cultures.",
      },
      {
        chunkIndex: 1,
        pageNumber: 14,
        headingPath: "Chapter 3: Governance",
        content: "Evaluation harnesses prevent silent regressions in swarm architectures.",
      },
    ],
  });

  const hugePdfText = `--- Page 1 ---\n${"Intro filler ".repeat(600)}`;
  const payload = {
    model: "gemini-2.5-flash-lite",
    messages: [
      { role: "user" as const, content: "How do evaluation harnesses prevent regressions?" },
    ],
    context: {
      docTitle: "Prompt Engineering Volume 4",
      documentId: "doc-prompt-v4",
      projectFiles: [{ name: "Prompt_Engineering_V4.pdf", content: hugePdfText }],
    },
  };

  const enriched = await enrichMainChatWithHybridRag("user-main", payload, { repository: repo });
  const enrichedFile = enriched.context?.projectFiles?.[0];
  assert.ok(enrichedFile && typeof enrichedFile !== "string");
  assert.ok(enrichedFile.content.length < 1_000, "Expected massive token reduction vs raw PDF");
  assert.match(enrichedFile.content, /\[Page 14\]/);
  assert.match(enrichedFile.content, /Evaluation harnesses prevent silent regressions/);

  const untouched = await enrichMainChatWithHybridRag("user-other", payload, { repository: repo });
  assert.equal(untouched, payload);
});
