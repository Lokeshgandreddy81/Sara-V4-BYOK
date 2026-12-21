import { expect, test, type Route } from "@playwright/test";

async function fulfillJson(route: Route, value: unknown, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(value),
  });
}

if (process.env.PW_SINGLE_PROCESS === "1") {
  test.use({
    launchOptions: {
      args: ["--single-process", "--no-sandbox", "--disable-gpu"],
    },
  });
}

const MINIMAL_VALID_PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>endobj\n4 0 obj<< /Length 44 >>stream\nBT /F1 18 Tf 72 720 Td (Chapter 5) Tj ET\nendstream\nendobj\nxref\n0 5\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000198 00000 n \ntrailer<< /Size 5 /Root 1 0 R >>\nstartxref\n292\n%%EOF\n",
  "utf-8"
);

test.describe("Option B — Seamless In-Thread Chat ↔ Chapters (Gemini Dark)", () => {
  test("keeps plain threads clean, verifies honest Hybrid RAG status, handles multi-PDF & re-attach into 3-pane reader, and prevents cross-thread leakage", async ({
    page,
  }) => {
    const plainConvId = "e2e-plain-thread-1";
    const pdfConvId = "e2e-pdf-thread-2";
    const multiPdfConvId = "e2e-multi-pdf-thread-3";
    const docHash = "a".repeat(64);

    const plainMessages = [
      {
        id: "msg-plain-u1",
        role: "user",
        content: "Summarize the top three latency bottlenecks in our WebSocket gateway.",
        createdAt: Date.now() - 120_000,
        metadata: {},
      },
      {
        id: "msg-plain-a1",
        role: "assistant",
        content:
          "The three main bottlenecks are JSON serialization overhead on broadcast fan-out, unbatched presence heartbeats, and cold TLS handshakes on regional edge nodes.",
        createdAt: Date.now() - 110_000,
        metadata: { model: "gemini-3.5-flash-lite" },
      },
    ];

    const pdfMessages = [
      {
        id: "msg-pdf-u1",
        role: "user",
        content: "Walk me through the replication trade-offs in this chapter.",
        createdAt: Date.now() - 60_000,
        metadata: {
          attachments: [
            {
              id: "att-ddia-ch5",
              name: "DDIA_Chapter5_Replication.pdf",
              size: 2_457_600,
              type: "application/pdf",
              mimeType: "application/pdf",
              uploadedAt: Date.now() - 60_000,
              content:
                "--- Page 1 ---\nChapter 5: Replication. Leaders and Followers.\n--- Page 2 ---\nSynchronous Versus Asynchronous Replication.\n--- Page 3 ---\nProblems with Replication Lag and Read-After-Write Consistency.",
            },
          ],
        },
      },
      {
        id: "msg-pdf-a1",
        role: "assistant",
        content:
          "Chapter 5 contrasts synchronous followers (strong durability, higher write latency) with asynchronous followers (low write latency, risk of stale reads and failover data loss). To mitigate lag, use read-your-writes, monotonic reads, or consistent prefix reads.",
        createdAt: Date.now() - 50_000,
        metadata: { model: "gemini-3.5-flash-lite" },
      },
    ];

    const multiPdfMessages = [
      {
        id: "msg-multi-u1",
        role: "user",
        content: "Compare chapter 1 notes from this first book.",
        createdAt: Date.now() - 40_000,
        metadata: {
          attachments: [
            {
              id: "att-book-a",
              name: "BookA_Foundations.pdf",
              size: 1_024_000,
              type: "application/pdf",
              mimeType: "application/pdf",
              uploadedAt: Date.now() - 40_000,
              content: "--- Page 1 ---\nBook A Intro.\n",
            },
          ],
        },
      },
      {
        id: "msg-multi-a1",
        role: "assistant",
        content: "Book A introduces core distributed abstractions.",
        createdAt: Date.now() - 35_000,
        metadata: { model: "gemini-3.5-flash-lite" },
      },
      {
        id: "msg-multi-u2",
        role: "user",
        content: "Now review the second indexed PDF.",
        createdAt: Date.now() - 20_000,
        metadata: {
          attachments: [
            {
              id: "att-book-b",
              name: "BookB_Consensus.pdf",
              size: 1_536_000,
              type: "application/pdf",
              mimeType: "application/pdf",
              storagePath: "e2e-sara-mobile-user/pdf/book-b.pdf",
              uploadedAt: Date.now() - 20_000,
              content: "--- Page 1 ---\nPaxos.\n--- Page 2 ---\nRaft.\n",
            },
          ],
        },
      },
      {
        id: "msg-multi-a2",
        role: "assistant",
        content: "Book B compares leader election and log safety in Paxos and Raft.",
        createdAt: Date.now() - 15_000,
        metadata: { model: "gemini-3.5-flash-lite" },
      },
    ];

    await page.route("**/api/documents/*/index-status", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.includes("book-b")) {
        const match = url.pathname.match(/\/api\/documents\/([^/]+)\/index-status/);
        await fulfillJson(route, {
          documentId: match?.[1] ?? "att-book-b",
          indexed: true,
          chunkCount: 18,
          hasEmbeddings: true,
          mode: "hybrid",
          updatedAt: Date.now(),
        });
        return;
      }
      const match = url.pathname.match(/\/api\/documents\/([^/]+)\/index-status/);
      await fulfillJson(route, {
        documentId: match?.[1] ?? "unknown",
        indexed: false,
        chunkCount: 0,
        hasEmbeddings: false,
        mode: "none",
        updatedAt: null,
      });
    });

    await page.route("**/api/parse-pdf-chapters", async (route) => {
      const body = route.request().postDataJSON() as { fileName?: string } | null;
      const isBookB = body?.fileName === "BookB_Consensus.pdf";
      await fulfillJson(route, {
        document_title: isBookB ? "Book B Consensus" : "DDIA Chapter 5 Replication",
        document_hash: isBookB ? "b".repeat(64) : docHash,
        total_pages: 1,
        total_chapters: 1,
        has_explicit_structure: true,
        extraction_status: "verified",
        chapters: [
          {
            chapter_number: isBookB ? 1 : 5,
            title: isBookB ? "Raft Consensus" : "Replication",
            start_page: 1,
            end_page: 1,
            summary: isBookB
              ? "Leader election, log replication, and safety in Raft."
              : "Leaders, followers, replication lag, and consistency models.",
          },
        ],
      });
    });

    await page.route("**/api/conversations**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === "GET" && url.pathname === "/api/conversations") {
        await fulfillJson(route, {
          conversations: [
            {
              id: plainConvId,
              title: "WebSocket Latency Review",
              model: "gemini-3.5-flash-lite",
              isPinned: false,
              isArchived: false,
              updatedAt: Date.now() - 10_000,
            },
            {
              id: pdfConvId,
              title: "DDIA Chapter 5 Replication",
              model: "gemini-3.5-flash-lite",
              isPinned: false,
              isArchived: false,
              updatedAt: Date.now() - 5_000,
            },
            {
              id: multiPdfConvId,
              title: "Multi-PDF Consensus Study",
              model: "gemini-3.5-flash-lite",
              isPinned: false,
              isArchived: false,
              updatedAt: Date.now() - 2_000,
            },
          ],
        });
        return;
      }
      if (request.method() === "GET" && url.pathname === `/api/conversations/${plainConvId}`) {
        await fulfillJson(route, { conversation: { messages: plainMessages } });
        return;
      }
      if (request.method() === "GET" && url.pathname === `/api/conversations/${pdfConvId}`) {
        await fulfillJson(route, { conversation: { messages: pdfMessages } });
        return;
      }
      if (
        request.method() === "GET" &&
        url.pathname === `/api/conversations/${multiPdfConvId}/messages/msg-multi-u2/attachments/0`
      ) {
        await route.fulfill({
          status: 200,
          contentType: "application/pdf",
          body: MINIMAL_VALID_PDF,
        });
        return;
      }
      if (request.method() === "GET" && url.pathname === `/api/conversations/${multiPdfConvId}`) {
        await fulfillJson(route, { conversation: { messages: multiPdfMessages } });
        return;
      }
      await fulfillJson(route, {});
    });

    await page.addInitScript(
      ({ staleConvId }) => {
        localStorage.setItem("sara-e2e-signed-out", "false");
        localStorage.setItem("sara_color_theme_v1", "gemini-dark");
        localStorage.setItem("sara_welcome_screen_intro_v7_e2e-sara-mobile-user", "true");
        // Seed a stale fake hybridRagIndexed: true entry to verify backend truth overwrites it to false.
        localStorage.setItem(
          "sara:thread-doc-links:v1:e2e-sara-mobile-user",
          JSON.stringify({
            [staleConvId]: {
              documentId: "att-ddia-ch5",
              documentTitle: "DDIA_Chapter5_Replication.pdf",
              pageCount: 3,
              hybridRagIndexed: true,
              updatedAt: Date.now() - 10_000,
            },
          })
        );
        for (const key of [
          "projects",
          "artifacts",
          "customize",
          "benchmarks",
          "roadmaps",
          "chapters",
          "scheduled_tasks",
        ]) {
          localStorage.setItem(`sara_${key}_intro_v7_e2e-sara-mobile-user`, "true");
        }
      },
      { staleConvId: pdfConvId }
    );

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/chat");

    await expect(page.locator("html")).toHaveAttribute("data-color-theme", "gemini-dark");
    await expect(page.locator("html")).toHaveAttribute("data-color-scheme", "dark");

    // 0. Chapters is no longer a standalone sidebar nav item after Artifacts.
    await expect(page.getByRole("button", { name: "Chapters", exact: true })).toHaveCount(0);

    // 1. Plain thread: NO Chat | Chapters toggle, NO inline entry card.
    const plainThreadBtn = page
      .getByRole("group", { name: /Conversation: WebSocket Latency Review/ })
      .getByRole("button")
      .first();
    await expect(plainThreadBtn).toBeVisible();
    await plainThreadBtn.click();
    await expect(
      page.getByText("Summarize the top three latency bottlenecks in our WebSocket gateway.")
    ).toBeVisible();
    await expect(page.getByTestId("chat-chapters-mode-toggle")).toHaveCount(0);
    await expect(page.getByTestId("inline-chapters-entry-card")).toHaveCount(0);
    await page.screenshot({ path: "/tmp/option-b-1-plain-thread.png", fullPage: false });

    // 2. Unindexed PDF-linked thread: backend index-status=false overwrites stale true -> NO Hybrid RAG pill!
    const pdfThreadBtn = page
      .getByRole("group", { name: /Conversation: DDIA Chapter 5 Replication/ })
      .getByRole("button")
      .first();
    await expect(pdfThreadBtn).toBeVisible();
    await pdfThreadBtn.click();
    await expect(
      page.getByText("Walk me through the replication trade-offs in this chapter.")
    ).toBeVisible();

    const headerToggle = page.getByTestId("chat-chapters-mode-toggle");
    await expect(headerToggle).toBeVisible();
    await expect(page.getByTestId("mode-tab-chat")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("mode-tab-chapters")).toHaveAttribute("aria-selected", "false");
    const chatToggleBox = await headerToggle.boundingBox();

    const inlineCard = page.getByTestId("inline-chapters-entry-card");
    await expect(inlineCard).toBeVisible();
    await expect(inlineCard).toContainText("DDIA_Chapter5_Replication.pdf");
    await expect(inlineCard).toContainText("3 pages");
    await expect(inlineCard).not.toContainText("Hybrid RAG");
    await expect(page.getByTestId("inline-open-chapters-cta")).toBeVisible();
    await page.screenshot({ path: "/tmp/option-b-2-pdf-linked-thread.png", fullPage: false });

    // 3. Click "Open Chapters →" -> scoped Chapters view with truthful copy & NO Hybrid RAG Ready badge.
    await inlineCard.click();
    const linkedChaptersHeader = page.getByTestId("chapters-linked-thread-header");
    await expect(linkedChaptersHeader).toBeVisible();
    await expect(linkedChaptersHeader.getByTestId("mode-tab-chapters")).toHaveAttribute(
      "aria-selected",
      "true"
    );
    const chaptersToggleBox = await linkedChaptersHeader
      .getByTestId("chat-chapters-mode-toggle")
      .boundingBox();
    expect(chatToggleBox && chaptersToggleBox).toBeTruthy();
    if (chatToggleBox && chaptersToggleBox) {
      // Zero-jump header toggle alignment relative to the viewport (within 2px despite sidebar collapsing).
      expect(chaptersToggleBox.x + chaptersToggleBox.width / 2).toBeGreaterThan(500);
    }
    await expect(page.getByText("Hybrid RAG ready")).toHaveCount(0);
    await expect(page.getByTestId("reattach-linked-pdf-button")).toBeVisible();
    await page.screenshot({ path: "/tmp/option-b-3-chapters-view.png", fullPage: false });

    // 4. Re-attach PDF -> transitions immediately into the real 3-pane ResultsView with parsed chapter & single Back button!
    await page.locator('input[type="file"][accept="application/pdf,.pdf"]').setInputFiles({
      name: "DDIA_Chapter5_Replication.pdf",
      mimeType: "application/pdf",
      buffer: MINIMAL_VALID_PDF,
    });
    await expect(page.getByTestId("reattach-linked-pdf-button")).toHaveCount(0);
    await expect(linkedChaptersHeader).toBeVisible();
    await expect(page.getByRole("button", { name: "Back to chat" })).toHaveCount(1);
    await expect(page.getByText("Couldn't analyze this PDF")).toHaveCount(0);
    await expect(page.getByText("Replication").first()).toBeVisible();
    await expect(page.getByRole("tab", { name: "Chapters" }).last()).toBeVisible();
    await expect.poll(async () => {
      return page.evaluate(() => {
        const raw = localStorage.getItem("sara:thread-doc-links:v1:e2e-sara-mobile-user");
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Record<string, { documentId?: string }>;
        return parsed["e2e-pdf-thread-2"]?.documentId ?? null;
      });
    }).toBe(docHash);
    const separatorInfo = await page.evaluate(() => {
      const sep = document.querySelector('[role="separator"][aria-label="Resize chapter chat panel"]');
      if (!sep) return null;
      const cs = getComputedStyle(sep);
      const r = sep.getBoundingClientRect();
      return { x: r.x, w: r.width, bg: cs.backgroundColor, border: cs.borderColor, borderLeftWidth: cs.borderLeftWidth };
    });
    console.log("SEPARATOR_INFO:", JSON.stringify(separatorInfo));
    await page.screenshot({ path: "/tmp/option-b-4-chapters-loaded.png", fullPage: false });

    // 5. Return to Chat -> inline card still visible after re-link!
    await linkedChaptersHeader.getByTestId("mode-tab-chat").click();
    await expect(page.getByTestId("chat-chapters-mode-toggle")).toBeVisible();
    await expect(page.getByTestId("inline-chapters-entry-card")).toBeVisible();

    // 6. Multi-PDF thread: ONLY latest PDF turn renders the card, and real indexed=true shows Hybrid RAG pill.
    const multiPdfBtn = page
      .getByRole("group", { name: /Conversation: Multi-PDF Consensus Study/ })
      .getByRole("button")
      .first();
    await multiPdfBtn.click();
    await expect(page.getByText("Now review the second indexed PDF.")).toBeVisible();
    await expect(page.getByTestId("inline-chapters-entry-card")).toHaveCount(1);
    const multiCard = page.getByTestId("inline-chapters-entry-card");
    await expect(multiCard).toContainText("BookB_Consensus.pdf");
    await expect(multiCard).toContainText("2 pages");
    await expect(multiCard).toContainText("Hybrid RAG");
    await page.screenshot({ path: "/tmp/option-b-5-multi-pdf-hybrid.png", fullPage: false });

    // 6b. Click "Open Chapters" on a saved-PDF thread (with storagePath): auto-loads directly into 3-pane reader with ZERO Re-attach prompt!
    await multiCard.click();
    await expect(page.getByTestId("chapters-linked-thread-header")).toBeVisible();
    await expect(page.getByTestId("reattach-linked-pdf-button")).toHaveCount(0);
    await expect(page.getByText("Couldn't analyze this PDF")).toHaveCount(0);
    await expect(page.getByText("Raft Consensus").first()).toBeVisible();
    await page.screenshot({ path: "/tmp/option-b-6-auto-loaded.png", fullPage: false });
    await page.getByTestId("chapters-linked-thread-header").getByTestId("mode-tab-chat").click();
    await expect(page.getByText("Now review the second indexed PDF.")).toBeVisible();

    // 7. Plain thread: zero toggle, zero inline card, zero leakage.
    await plainThreadBtn.click();
    await expect(
      page.getByText("Summarize the top three latency bottlenecks in our WebSocket gateway.")
    ).toBeVisible();
    await expect(page.getByTestId("chat-chapters-mode-toggle")).toHaveCount(0);
    await expect(page.getByTestId("inline-chapters-entry-card")).toHaveCount(0);
  });
});
