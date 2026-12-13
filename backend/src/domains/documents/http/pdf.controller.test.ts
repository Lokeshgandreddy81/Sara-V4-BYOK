import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";
import { PDFDocument } from "pdf-lib";
import { handleParsePdfChapters } from "./pdf.controller.js";

const RED_PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==",
  "base64"
);

async function makeSearchablePdf(): Promise<string> {
  const document = await PDFDocument.create();
  document.addPage([612, 792]).drawText("A short searchable note for local extraction", {
    x: 50,
    y: 700,
  });
  return Buffer.from(await document.save()).toString("base64");
}

async function makeScannedPdf(): Promise<string> {
  const document = await PDFDocument.create();
  const image = await document.embedPng(RED_PIXEL_PNG);
  document.addPage([612, 792]).drawImage(image, { x: 0, y: 0, width: 612, height: 792 });
  return Buffer.from(await document.save()).toString("base64");
}

function mockResponse() {
  const state = { statusCode: 200, body: undefined as unknown };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      state.body = payload;
      return res;
    },
    once() {
      return res;
    },
  } as unknown as Response;
  return { res, state };
}

async function parse(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  const { res, state } = mockResponse();
  await handleParsePdfChapters({ id: "req-pdf", headers, body } as unknown as Request, res);
  return state;
}

test("custom-model with a configured customProvider is accepted for PDF parsing", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("searchable PDFs must not call the provider");
  });
  const state = await parse({
    mimeType: "application/pdf",
    base64Data: await makeSearchablePdf(),
    model: "custom-model",
    customModel: "anthropic/claude-sonnet-5.5",
    customProvider: "custom",
  });
  assert.equal(state.statusCode, 200);
  assert.ok((state.body as { chapters: unknown[] }).chapters.length > 0);
});

test("custom-model without a model id or provider is rejected", async () => {
  for (const extra of [{ customProvider: "openai" }, { customModel: "gpt-6.2-astra" }]) {
    const state = await parse({
      mimeType: "application/pdf",
      base64Data: await makeSearchablePdf(),
      model: "custom-model",
      ...extra,
    });
    assert.equal(state.statusCode, 400);
  }
});

test("scanned PDFs without a key fail with MISSING_API_KEY on legacy and Engine V2 paths", async (t) => {
  let providerCalls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    providerCalls += 1;
    throw new Error("provider must not be called without a key");
  });
  const originalV2 = process.env["CHAPTER_ENGINE_V2_ENABLED"];
  try {
    for (const v2Enabled of [false, true]) {
      if (v2Enabled) process.env["CHAPTER_ENGINE_V2_ENABLED"] = "true";
      else delete process.env["CHAPTER_ENGINE_V2_ENABLED"];
      const state = await parse({
        mimeType: "application/pdf",
        base64Data: await makeScannedPdf(),
        model: "gemini-3.8-flash",
      });
      assert.equal(state.statusCode, 401, `v2Enabled=${v2Enabled}`);
      assert.match((state.body as { error: string }).error, /^MISSING_API_KEY:/);
    }
  } finally {
    if (originalV2 === undefined) delete process.env["CHAPTER_ENGINE_V2_ENABLED"];
    else process.env["CHAPTER_ENGINE_V2_ENABLED"] = originalV2;
  }
  assert.equal(providerCalls, 0);
});
