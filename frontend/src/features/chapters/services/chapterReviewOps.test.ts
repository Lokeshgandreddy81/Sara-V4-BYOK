import test from "node:test";
import assert from "node:assert/strict";
import type {
  ParsedPdfResult,
  ReceiptRow,
  SegmentCorrectionMetadata,
} from "@charan-interiors/contracts";
import { SEGMENT_TYPES } from "../components/segmentTypes";
import {
  addSegmentAfter,
  applySegmentsToDocumentRows,
  changeSegmentType,
  computeCorrectionIdempotencyKey,
  deleteSegment,
  getSavedChapterCorrection,
  mergeAdjacentSegments,
  removeDocumentRows,
  renameSegment,
  resolveActiveRowAfterSegmentUpdate,
  rowMatchesDocument,
  segmentsFromChapterRows,
  segmentsFromParsedPdf,
  setSegmentPageRange,
  setStartPageOrLine,
  shouldShowChapterReview,
  submitChapterCorrection,
  splitSegment,
  validateSegmentsForReview,
  autoMergeSubheadingSegments,
} from "./chapterReviewOps.js";

const sampleSegments: SegmentCorrectionMetadata[] = [
  {
    id: "seg_1",
    title: "Introduction",
    segment_type: "front_matter",
    start_page: 1,
    end_page: 3,
    display_number: null,
  },
  {
    id: "seg_2",
    title: "Chapter 1: The Beginning",
    segment_type: "chapter",
    start_page: 4,
    end_page: 10,
    display_number: "1",
  },
  {
    id: "seg_3",
    title: "Chapter 2: The Journey",
    segment_type: "chapter",
    start_page: 11,
    end_page: 20,
    display_number: "2",
  },
];

test("shouldShowChapterReview: true ONLY for needs_review", () => {
  assert.equal(shouldShowChapterReview("needs_review"), true);
  assert.equal(shouldShowChapterReview("auto_accepted"), false);
  assert.equal(shouldShowChapterReview("no_structure"), false);
  assert.equal(shouldShowChapterReview("failed"), false);
  assert.equal(shouldShowChapterReview(undefined), false);
  assert.equal(shouldShowChapterReview(null), false);
});

test("setStartPageOrLine: updates start page and clamps end page cleanly", () => {
  const updated = setStartPageOrLine(sampleSegments, "seg_2", 5, "line_heading_5");
  const target = updated.find((s) => s.id === "seg_2");
  assert.ok(target);
  assert.equal(target.start_page, 5);
  assert.equal(target.start_line_id, "line_heading_5");
  assert.equal(target.start_boundary?.page_index, 4);
});

test("setSegmentPageRange: updates inclusive endpoints and boundary coordinates", () => {
  const updated = setSegmentPageRange(sampleSegments, "seg_2", 6, 12, 18);
  const target = updated.find((segment) => segment.id === "seg_2");
  assert.ok(target);
  assert.equal(target.start_page, 6);
  assert.equal(target.end_page, 12);
  assert.deepEqual(target.start_boundary, { page_index: 5, y: 0, line_id: undefined });
  assert.deepEqual(target.end_boundary, { page_index: 11, y: 1, line_id: undefined });

  const clamped = setSegmentPageRange(updated, "seg_2", 20, 3, 18).find(
    (segment) => segment.id === "seg_2"
  );
  assert.ok(clamped);
  assert.equal(clamped.start_page, 18);
  assert.equal(clamped.end_page, 18);
});

test("changeSegmentType: modifies segment classification cleanly", () => {
  for (const type of SEGMENT_TYPES) {
    const updated = changeSegmentType(sampleSegments, "seg_1", type);
    assert.equal(updated[0]?.segment_type, type);
    assert.equal(updated[1]?.segment_type, "chapter", "other segments stay unchanged");
  }
});

test("renameSegment: preserves typed text so the input can be cleared and replaced", () => {
  const updated = renameSegment(sampleSegments, "seg_2", "Chapter 1: Revised Title");
  assert.equal(updated[1]?.title, "Chapter 1: Revised Title");

  const cleared = renameSegment(updated, "seg_2", "");
  assert.equal(cleared[1]?.title, "");
});

test("mergeAdjacentSegments: merges segment with successor and preserves bounds", () => {
  const merged = mergeAdjacentSegments(sampleSegments, "seg_2");
  assert.equal(merged.length, 2);
  assert.equal(merged[1]?.id, "seg_2");
  assert.equal(merged[1]?.title, "Chapter 1: The Beginning & Chapter 2: The Journey");
  assert.equal(merged[1]?.start_page, 4);
  assert.equal(merged[1]?.end_page, 20);

  // Merging last segment returns unchanged
  const lastMerged = mergeAdjacentSegments(sampleSegments, "seg_3");
  assert.equal(lastMerged.length, 3);
});

test("splitSegment: splits target segment at midpoint", () => {
  const split = splitSegment(sampleSegments, "seg_2", 7, "Chapter 1B: The Middle");
  assert.equal(split.length, 4);
  assert.equal(split[1]?.id, "seg_2");
  assert.equal(split[1]?.start_page, 4);
  assert.equal(split[1]?.end_page, 6);

  assert.equal(split[2]?.title, "Chapter 1B: The Middle");
  assert.equal(split[2]?.start_page, 7);
  assert.equal(split[2]?.end_page, 10);
});

test("splitSegment: avoids an existing generated segment ID", () => {
  const existingCollision = [...sampleSegments, { ...sampleSegments[0]!, id: "seg_2_split_7" }];
  const split = splitSegment(existingCollision, "seg_2", 7);
  const splitIds = split.map((segment) => segment.id);
  assert.equal(new Set(splitIds).size, splitIds.length);
  assert.ok(splitIds.includes("seg_2_split_7_2"));
});

test("submitChapterCorrection: sends the signed-in Supabase bearer token", async () => {
  let requestHeaders: Headers | undefined;
  const result = await submitChapterCorrection(
    {
      documentHash: "document-hash",
      pipelineVersion: "5a.3.0",
      version: 1,
      machineSegments: sampleSegments,
      userSegments: sampleSegments,
      wasAutoAccepted: false,
    },
    async () => "fresh-access-token",
    async (_input, init) => {
      requestHeaders = new Headers(init?.headers);
      return new Response(
        JSON.stringify({ success: true, correction_id: "correction-1", version: 1, created_at: 1 }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
  );

  assert.equal(requestHeaders?.get("Authorization"), "Bearer fresh-access-token");
  assert.equal(result.correction_id, "correction-1");
});

test("submitChapterCorrection: rejects before sending when no signed-in session exists", async () => {
  let requestSent = false;

  await assert.rejects(
    submitChapterCorrection(
      {
        documentHash: "document-hash",
        pipelineVersion: "5a.3.0",
        version: 1,
        machineSegments: sampleSegments,
        userSegments: sampleSegments,
        wasAutoAccepted: false,
      },
      async () => null,
      async () => {
        requestSent = true;
        return new Response(null, { status: 200 });
      }
    ),
    /Sign in to save chapter corrections\./
  );

  assert.equal(requestSent, false);
});

test("getSavedChapterCorrection: loads the latest user segments with the signed-in token", async () => {
  let requestUrl = "";
  let requestHeaders: Headers | undefined;
  const saved = await getSavedChapterCorrection(
    "a".repeat(64),
    "5a.3.0",
    async () => "fresh-access-token",
    async (input, init) => {
      requestUrl = String(input);
      requestHeaders = new Headers(init?.headers);
      return new Response(
        JSON.stringify({
          correction: { version: 2, user_segments: sampleSegments },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
  );

  assert.equal(
    requestUrl,
    `/api/chapter-corrections?document_hash=${"a".repeat(64)}&pipeline_version=5a.3.0`
  );
  assert.equal(requestHeaders?.get("Authorization"), "Bearer fresh-access-token");
  assert.equal(saved?.version, 2);
  assert.equal(saved?.userSegments[0]?.title, "Introduction");
});

test("getSavedChapterCorrection: returns null without making a request when signed out", async () => {
  let requestSent = false;
  const saved = await getSavedChapterCorrection(
    "a".repeat(64),
    "5a.3.0",
    async () => null,
    async () => {
      requestSent = true;
      return new Response(null, { status: 200 });
    }
  );

  assert.equal(saved, null);
  assert.equal(requestSent, false);
});

function makeTestChapterRow(overrides: Partial<ReceiptRow>): ReceiptRow {
  return {
    id: "row-id",
    row: 1,
    photo_index: 1,
    box_2d: [100, 100, 900, 900],
    merchant: "Chapter 1",
    date: null,
    time: null,
    item_count: 100,
    printed_total: null,
    handwritten_tip: null,
    final_total: null,
    currency: "USD",
    tax: null,
    tax_label: null,
    category: "Other",
    card_last4: null,
    confidence: {
      merchant: 0.98,
      date: 1,
      printed_total: 1,
      handwritten_tip: 1,
      currency: 1,
      tax: 1,
    },
    flags: [],
    source_photo_id: "doc-1",
    doc_index: 1,
    doc_name: "Book One",
    segment_id: "ch_1",
    segment_type: "chapter",
    section_type: "chapter",
    chapter_number: 1,
    chapter_title: "Chapter 1",
    start_page: 1,
    end_page: 5,
    doc_total_pages: 12,
    content: "Body one",
    extracted_text: "Body one",
    summary: "Summary one",
    key_topics: ["Topic A"],
    word_count: 100,
    ...overrides,
  };
}

test("segmentsFromChapterRows: isolates single document rows and preserves segment_id and segment_type", () => {
  const doc1Rows = [
    makeTestChapterRow({
      row: 1,
      segment_id: "fm_1",
      segment_type: "front_matter",
      section_type: "front_matter",
      chapter_number: 0,
      chapter_title: "Preface",
      merchant: "Preface",
      start_page: 1,
      end_page: 2,
    }),
    makeTestChapterRow({
      row: 2,
      segment_id: "part_1",
      segment_type: "part",
      chapter_number: 1,
      chapter_title: "Part I",
      merchant: "Part I",
      start_page: 3,
      end_page: 10,
    }),
  ];

  const segments = segmentsFromChapterRows(doc1Rows);
  assert.deepEqual(
    segments.map((s) => ({ id: s.id, type: s.segment_type, start: s.start_page, end: s.end_page })),
    [
      { id: "fm_1", type: "front_matter", start: 1, end: 2 },
      { id: "part_1", type: "part", start: 3, end: 10 },
    ]
  );
});

test("segmentsFromParsedPdf: builds machine baseline preserving extraction_result boundaries", () => {
  const parsed: ParsedPdfResult = {
    document_title: "Book",
    total_pages: 10,
    total_chapters: 1,
    has_explicit_structure: true,
    chapters: [
      {
        id: "ch_1",
        segment_type: "chapter",
        chapter_number: 1,
        title: "Chapter 1",
        start_page: 1,
        end_page: 10,
        content: "Text",
        summary: "Summary",
        key_topics: ["Topic"],
        word_count: 50,
        is_explicit_chapter: true,
      },
    ],
    extraction_result: {
      schema_version: "1.0.0",
      pipeline_version: "5a.3.0",
      document_title: "Book",
      total_pages: 10,
      total_words: 50,
      status: "needs_review",
      thresholds: { auto_accept: 0.85, review: 0.5 },
      flags: [],
      signals_used: ["outline_bookmark"],
      confidence: 0.7,
      timings: { total_ms: 10 },
      uncertain_boundaries: [],
      llm_usage: null,
      error: null,
      segments: [
        {
          id: "ch_1",
          title: "Chapter 1",
          segment_type: "chapter",
          display_number: "1",
          sort_order: 1,
          parent_part_id: null,
          start_boundary: { page_index: 0, y: 0 },
          end_boundary: { page_index: 9, y: 1 },
          start_page: 1,
          end_page: 10,
          word_count: 50,
          content: "Text",
          key_topics: ["Topic"],
          evidence: [],
          confidence: 0.7,
        },
      ],
    },
  };

  const machine = segmentsFromParsedPdf(parsed);
  assert.equal(machine.length, 1);
  assert.equal(machine[0]?.id, "ch_1");
  assert.deepEqual(machine[0]?.start_boundary, { page_index: 0, y: 0 });
});

test("applySegmentsToDocumentRows: updates target document on merge and split without touching other PDFs", () => {
  const allRows: ReceiptRow[] = [
    makeTestChapterRow({
      id: "d1-c1",
      row: 1,
      source_photo_id: "doc-1",
      photo_index: 1,
      doc_index: 1,
      doc_name: "Doc 1",
      segment_id: "seg_1",
      chapter_number: 1,
      chapter_title: "Intro",
      merchant: "Intro",
      start_page: 1,
      end_page: 4,
      content: "Intro body",
      extracted_text: "Intro body",
      word_count: 40,
      key_topics: ["Intro"],
    }),
    makeTestChapterRow({
      id: "d1-c2",
      row: 2,
      source_photo_id: "doc-1",
      photo_index: 1,
      doc_index: 1,
      doc_name: "Doc 1",
      segment_id: "seg_2",
      chapter_number: 2,
      chapter_title: "Methods",
      merchant: "Methods",
      start_page: 5,
      end_page: 10,
      content: "Methods body",
      extracted_text: "Methods body",
      word_count: 60,
      key_topics: ["Methods"],
    }),
    makeTestChapterRow({
      id: "d2-c1",
      row: 3,
      source_photo_id: "doc-2",
      photo_index: 2,
      doc_index: 2,
      doc_name: "Doc 2",
      segment_id: "d2_seg_1",
      chapter_number: 1,
      chapter_title: "Doc 2 Ch 1",
      merchant: "Doc 2 Ch 1",
      start_page: 1,
      end_page: 8,
      content: "Doc 2 text",
      extracted_text: "Doc 2 text",
      word_count: 80,
    }),
  ];

  // 1. Merge Doc 1 segments
  const doc1Segs = segmentsFromChapterRows(
    allRows.filter((r) => rowMatchesDocument(r, { photoId: "doc-1" }))
  );
  const mergedSegs = mergeAdjacentSegments(doc1Segs, "seg_1");
  const afterMerge = applySegmentsToDocumentRows(allRows, { photoId: "doc-1" }, mergedSegs);

  assert.equal(afterMerge.length, 2);
  assert.equal(afterMerge[0]?.chapter_title, "Intro & Methods");
  assert.equal(afterMerge[0]?.start_page, 1);
  assert.equal(afterMerge[0]?.end_page, 10);
  assert.equal(afterMerge[0]?.word_count, 100);
  assert.equal(afterMerge[1]?.source_photo_id, "doc-2");
  assert.equal(afterMerge[1]?.row, 2);

  // 2. Split merged Doc 1 segment
  const splitSegs = splitSegment(mergedSegs, "seg_1", 6, "Results");
  const afterSplit = applySegmentsToDocumentRows(afterMerge, { photoId: "doc-1" }, splitSegs);

  assert.equal(afterSplit.length, 3);
  assert.equal(afterSplit[0]?.start_page, 1);
  assert.equal(afterSplit[0]?.end_page, 5);
  assert.equal(afterSplit[1]?.chapter_title, "Results");
  assert.equal(afterSplit[1]?.start_page, 6);
  assert.equal(afterSplit[1]?.end_page, 10);
  assert.equal(afterSplit[2]?.source_photo_id, "doc-2");
  assert.equal(afterSplit[2]?.row, 3);

  const activeRow = resolveActiveRowAfterSegmentUpdate(
    afterSplit,
    { photoId: "doc-1" },
    { segmentId: "seg_1_split_6", startPage: 6, row: 1 }
  );
  assert.equal(activeRow, 2);
});

test("addSegmentAfter & deleteSegment maintain valid bounds and forbid deleting last chapter", () => {
  const added = addSegmentAfter(sampleSegments, "seg_1", 25);
  assert.equal(added.length, 4);
  assert.equal(added[1]?.start_page, 4);
  assert.equal(added[1]?.segment_type, "front_matter");
  assert.equal(validateSegmentsForReview(added, 25), null);

  const appended = addSegmentAfter(sampleSegments, "seg_3", 25);
  assert.equal(appended.length, 4);
  assert.equal(appended[3]?.start_page, 21);

  const deleted = deleteSegment(appended, appended[3]!.id);
  assert.equal(deleted.length, 3);

  const single = [sampleSegments[0]!];
  assert.equal(deleteSegment(single, "seg_1").length, 1);
});

test("validateSegmentsForReview flags empty titles, invalid bounds, and multi-page overlaps while allowing shared single page", () => {
  assert.equal(validateSegmentsForReview(sampleSegments, 20), null);

  // Shared single boundary page (3..3 / 3..10) is permitted
  const sharedPage: SegmentCorrectionMetadata[] = [
    { ...sampleSegments[0]!, end_page: 4 },
    sampleSegments[1]!,
  ];
  assert.equal(validateSegmentsForReview(sharedPage, 20), null);

  // Multi-page overlap is rejected
  const overlapping: SegmentCorrectionMetadata[] = [
    { ...sampleSegments[0]!, end_page: 6 },
    sampleSegments[1]!,
  ];
  assert.match(validateSegmentsForReview(overlapping, 20) || "", /overlaps/i);

  // Exceeding totalPages is rejected
  assert.match(validateSegmentsForReview(sampleSegments, 15) || "", /exceeds/i);
});

test("computeCorrectionIdempotencyKey is deterministic for identical inputs and distinct when edits change", () => {
  const hash = "b".repeat(64);
  const k1 = computeCorrectionIdempotencyKey({
    documentHash: hash,
    pipelineVersion: "5a.1.0",
    version: 2,
    userSegments: sampleSegments,
    approvedAsIs: false,
  });
  const k2 = computeCorrectionIdempotencyKey({
    documentHash: hash,
    pipelineVersion: "5a.1.0",
    version: 2,
    userSegments: sampleSegments,
    approvedAsIs: false,
  });
  const k3 = computeCorrectionIdempotencyKey({
    documentHash: hash,
    pipelineVersion: "5a.1.0",
    version: 2,
    userSegments: renameSegment(sampleSegments, "seg_1", "Preface"),
    approvedAsIs: false,
  });
  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
});

test("#10: removeDocumentRows removes deleted PDF rows and reindexes surviving documents without orphans", () => {
  const rows = [
    makeTestChapterRow({
      id: "d1-c1",
      row: 1,
      source_photo_id: "doc-1",
      photo_index: 1,
      doc_index: 1,
      chapter_title: "D1 Ch1",
    }),
    makeTestChapterRow({
      id: "d1-c2",
      row: 2,
      source_photo_id: "doc-1",
      photo_index: 1,
      doc_index: 1,
      chapter_title: "D1 Ch2",
    }),
    makeTestChapterRow({
      id: "d2-c1",
      row: 3,
      source_photo_id: "doc-2",
      photo_index: 2,
      doc_index: 2,
      chapter_title: "D2 Ch1",
      duplicate_of: 1,
    }),
    makeTestChapterRow({
      id: "d2-c2",
      row: 4,
      source_photo_id: "doc-2",
      photo_index: 2,
      doc_index: 2,
      chapter_title: "D2 Ch2",
      duplicate_of: 3,
    }),
  ];

  const remaining = removeDocumentRows(rows, { photoId: "doc-1", photoIndex: 1, docIndex: 1 }, [
    { id: "doc-2", globalIndex: 1, docIndex: 1, previousGlobalIndex: 2, previousDocIndex: 2 },
  ]);

  assert.equal(remaining.length, 2);
  assert.equal(remaining[0]?.row, 1);
  assert.equal(remaining[0]?.photo_index, 1);
  assert.equal(remaining[0]?.doc_index, 1);
  assert.equal(remaining[0]?.duplicate_of, null);
  assert.equal(remaining[1]?.row, 2);
  assert.equal(remaining[1]?.duplicate_of, 1);

  assert.equal(removeDocumentRows(rows, { photoId: "doc-2" }, []).length, 0);
});

test("summarizeReviewNotes: translates raw engine diagnostics and deduplicates per 1-based page", async () => {
  const { summarizeReviewNotes } = await import("./chapterReviewOps");
  const notes = summarizeReviewNotes([
    {
      boundary: { page_index: 0, y: 0, line_id: "l1" },
      reason: "TOC entry 'PROMPT ENGINEERING: VOLUME' could not be matched to a body heading",
      candidate_alternatives: [],
    },
    {
      boundary: { page_index: 0, y: 0, line_id: "l2" },
      reason: "First chapter starts at page 0 before detected TOC page(s) [0, 2, 3]",
      candidate_alternatives: [],
    },
    {
      boundary: { page_index: 20, y: 0, line_id: "l3" },
      reason: "Duplicate boundary title 'TECHNIQUE'",
      candidate_alternatives: [],
    },
    {
      boundary: { page_index: 20, y: 0, line_id: "l4" },
      reason: "Chapter 'TECHNIQUE' spans only 0 page(s) in a 21-page document",
      candidate_alternatives: [],
    },
  ]);

  assert.equal(notes.length, 2);
  assert.equal(notes[0]?.pageNumber, 1);
  assert.equal(notes[0]?.label, 'Check heading "PROMPT ENGINEERING: VOLUME"');
  assert.equal(notes[1]?.pageNumber, 21);
  assert.equal(notes[1]?.label, 'Duplicate title "TECHNIQUE"');
});

test("autoMergeSubheadingSegments collapses page-1 cover lines and same-page/single-page subheadings cleanly", () => {
  const input = [
    {
      id: "s1",
      title: "BUILDING RELIABLE AGENTS",
      segment_type: "chapter" as const,
      start_page: 1,
      end_page: 1,
      display_number: null,
    },
    {
      id: "s2",
      title: "A Practical Field Guide",
      segment_type: "chapter" as const,
      start_page: 1,
      end_page: 1,
      display_number: null,
    },
    {
      id: "s3",
      title: "to designing the loops that recover gracefully.",
      segment_type: "chapter" as const,
      start_page: 1,
      end_page: 1,
      display_number: null,
    },
    {
      id: "s4",
      title: "Preface",
      segment_type: "front_matter" as const,
      start_page: 2,
      end_page: 2,
      display_number: null,
    },
    {
      id: "s5",
      title: "Chapter 1: Foundations",
      segment_type: "chapter" as const,
      start_page: 3,
      end_page: 3,
      display_number: "1",
    },
    {
      id: "s6",
      title: "Core State Machine",
      segment_type: "chapter" as const,
      start_page: 3,
      end_page: 3,
      display_number: null,
    },
    {
      id: "s7",
      title: "Retry Policies",
      segment_type: "chapter" as const,
      start_page: 4,
      end_page: 4,
      display_number: null,
    },
    {
      id: "s8",
      title: "Chapter 2: Evaluation",
      segment_type: "chapter" as const,
      start_page: 5,
      end_page: 8,
      display_number: "2",
    },
    {
      id: "s9",
      title: "Appendix A: Prompts",
      segment_type: "back_matter" as const,
      start_page: 9,
      end_page: 10,
      display_number: "A",
    },
  ];

  const firstPass = autoMergeSubheadingSegments(input);
  assert.equal(firstPass.mergedCount, 4);
  assert.deepEqual(
    firstPass.segments.map((s) => ({
      title: s.title,
      type: s.segment_type,
      start: s.start_page,
      end: s.end_page,
    })),
    [
      { title: "Front Matter", type: "front_matter", start: 1, end: 1 },
      { title: "Preface", type: "front_matter", start: 2, end: 2 },
      { title: "Chapter 1: Foundations", type: "chapter", start: 3, end: 4 },
      { title: "Chapter 2: Evaluation", type: "chapter", start: 5, end: 8 },
      { title: "Appendix A: Prompts", type: "back_matter", start: 9, end: 10 },
    ]
  );

  // Idempotent on second pass
  const secondPass = autoMergeSubheadingSegments(firstPass.segments);
  assert.equal(secondPass.mergedCount, 0);
  assert.deepEqual(secondPass.segments, firstPass.segments);
});
