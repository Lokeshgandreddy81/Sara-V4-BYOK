import test from "node:test";
import assert from "node:assert/strict";
import {
  buildChapterContextualPrefix,
  buildChunkCitation,
  contextualizeDocumentChunks,
  formatRagContextWithCitations,
  rerankHybridHits,
} from "./hybridReranker.js";
import type { DocumentChunkHit } from "./documentChunkRepository.js";

function makeHit(
  overrides: Partial<DocumentChunkHit> & { id: string; content: string }
): DocumentChunkHit {
  return {
    documentId: "doc_1",
    documentTitle: "DPDP_Compliance_Guide.pdf",
    chunkIndex: 0,
    snippet: overrides.content.slice(0, 120),
    score: 0.015,
    lexicalScore: 1.2,
    semanticScore: 0.65,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

test("rerankHybridHits uses lexical-fallback cleanly and boosts exact phrase & heading matches", async () => {
  const hits: DocumentChunkHit[] = [
    makeHit({
      id: "chk_generic",
      chunkIndex: 0,
      pageNumber: 2,
      headingPath: "Overview",
      content: "General introduction to data governance and privacy principles.",
      score: 0.03,
    }),
    makeHit({
      id: "chk_exact",
      chunkIndex: 4,
      pageNumber: 14,
      headingPath: "Section 9 > Verifiable Parental Consent",
      content:
        "Under Section 9 of the DPDP Act, verifiable parental consent is mandatory for users under 18.",
      score: 0.02,
    }),
  ];

  const ranked = await rerankHybridHits("verifiable parental consent under 18", hits, { topN: 2 });
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0]?.id, "chk_exact");
  assert.equal(ranked[0]?.rerankProvider, "lexical-fallback");
  assert.equal(ranked[0]?.citation.index, 1);
  assert.equal(ranked[0]?.citation.citationLabel, "[DPDP_Compliance_Guide.pdf · p.14]");
});

test("rerankHybridHits invokes BYOK reranker when configured and falls back on upstream failure", async () => {
  const hits: DocumentChunkHit[] = [
    makeHit({ id: "chk_a", chunkIndex: 0, pageNumber: 1, content: "Alpha chunk about caching." }),
    makeHit({
      id: "chk_b",
      chunkIndex: 1,
      pageNumber: 7,
      content: "Beta chunk about Anthropic prompt caching breakpoints.",
    }),
  ];

  let calledEndpoint = "";
  const mockFetch = (async (input: string | URL | Request) => {
    calledEndpoint = String(input);
    return new Response(
      JSON.stringify({
        results: [
          { index: 1, relevance_score: 0.9642 },
          { index: 0, relevance_score: 0.1205 },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as unknown as typeof fetch;

  const ranked = await rerankHybridHits("Anthropic prompt caching", hits, {
    topN: 2,
    reranker: {
      provider: "cohere",
      apiKey: "test-cohere-key",
      endpointUrl: "/mock/v2/rerank",
      fetchImpl: mockFetch,
    },
  });

  assert.equal(calledEndpoint, "/mock/v2/rerank");
  assert.equal(ranked[0]?.id, "chk_b");
  assert.equal(ranked[0]?.rerankProvider, "cohere");
  assert.equal(ranked[0]?.rerankScore, 0.9642);

  // Automatic fallback when upstream returns 503
  const failingFetch = (async () =>
    new Response("unavailable", { status: 503 })) as unknown as typeof fetch;
  const fallback = await rerankHybridHits("Anthropic prompt caching", hits, {
    topN: 2,
    reranker: {
      provider: "cohere",
      apiKey: "test-cohere-key",
      endpointUrl: "/mock/v2/rerank",
      fetchImpl: failingFetch,
    },
  });
  assert.equal(fallback[0]?.id, "chk_b");
  assert.equal(fallback[0]?.rerankProvider, "lexical-fallback");
});

test("contextualizeDocumentChunks prepends compact <50-token chapter context idempotently", () => {
  const prefix = buildChapterContextualPrefix({
    documentTitle: "Distributed Systems Handbook.pdf",
    chapterTitle: "Chapter 4: Consensus",
    headingPath: "Raft > Leader Election",
    pageNumber: 88,
  });
  assert.ok(prefix.startsWith("[Context: Document: Distributed Systems Handbook.pdf"));
  assert.ok(prefix.includes("Page 88"));
  assert.ok(prefix.length <= 220);

  const chunks = contextualizeDocumentChunks(
    "Distributed Systems Handbook.pdf",
    [
      {
        chunkIndex: 0,
        content: "Election timeouts are randomized between 150ms and 300ms.",
        pageNumber: 88,
      },
    ],
    { chapterTitle: "Chapter 4: Consensus" }
  );

  assert.ok(chunks[0]?.content.startsWith("[Context:"));
  const secondPass = contextualizeDocumentChunks("Distributed Systems Handbook.pdf", chunks, {
    chapterTitle: "Chapter 4: Consensus",
  });
  assert.equal(secondPass[0]?.content, chunks[0]?.content);
});

test("formatRagContextWithCitations produces numbered context blocks and structured citations", async () => {
  const hit = makeHit({
    id: "chk_cite",
    chunkIndex: 2,
    headingPath: "Architecture > Pooling",
    content: "Supavisor transaction pooling requires prepare: false.",
  });
  const citation = buildChunkCitation(hit, 1);
  assert.equal(citation.citationLabel, "[DPDP_Compliance_Guide.pdf · §Pooling]");
  assert.equal(citation.charStart, 2000);
  assert.equal(citation.charEnd, 2000 + hit.content.length);

  const ranked = await rerankHybridHits("Supavisor transaction pooling", [hit], { topN: 1 });
  const formatted = formatRagContextWithCitations(ranked);
  assert.equal(formatted.citations.length, 1);
  assert.ok(formatted.contextBlock.includes("[1] [DPDP_Compliance_Guide.pdf · §Pooling]"));
  assert.ok(
    formatted.contextBlock.includes("Supavisor transaction pooling requires prepare: false.")
  );
});
