import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";
import {
  ImportRoadmapProgressRequestSchema,
  SetRoadmapNodeStatusRequestSchema,
} from "@charan-interiors/contracts";
import {
  handleGetRoadmapProgress,
  handleImportRoadmapProgress,
  handleSetRoadmapNodeStatus,
} from "./chat.controller.js";

function makeReq(overrides: {
  uid?: string;
  body?: unknown;
  params?: Record<string, string>;
}): Request {
  return {
    id: "req-roadmap-1",
    ...(overrides.uid ? { principal: { uid: overrides.uid } } : {}),
    params: overrides.params ?? {},
    query: {},
    body: overrides.body ?? {},
  } as unknown as Request;
}

function makeRes() {
  const result: { statusCode: number; body?: Record<string, unknown> } = { statusCode: 200 };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return res;
    },
    json(body: unknown) {
      result.body = body as Record<string, unknown>;
      return res;
    },
  } as unknown as Response;
  return { res, result };
}

test("roadmap progress: write, read back, owner isolation", async () => {
  const owner = `roadmap-owner-${Date.now()}`;
  const other = `roadmap-other-${Date.now()}`;

  const put = makeRes();
  await handleSetRoadmapNodeStatus(
    makeReq({
      uid: owner,
      params: { roadmapId: "frontend", nodeId: "git" },
      body: { status: "completed" },
    }),
    put.res
  );
  assert.equal(put.result.statusCode, 200);
  assert.equal(put.result.body?.["result"], "applied");

  const read = makeRes();
  await handleGetRoadmapProgress(
    makeReq({ uid: owner, params: { roadmapId: "frontend" } }),
    read.res
  );
  const nodes = read.result.body?.["nodes"] as Array<Record<string, unknown>>;
  assert.deepEqual(
    nodes.map((node) => [node["nodeId"], node["status"]]),
    [["git", "completed"]]
  );

  const otherRead = makeRes();
  await handleGetRoadmapProgress(
    makeReq({ uid: other, params: { roadmapId: "frontend" } }),
    otherRead.res
  );
  assert.deepEqual(otherRead.result.body?.["nodes"], []);
});

test("roadmap progress rejects unknown ids and unauthenticated calls", async () => {
  const uid = `roadmap-ids-${Date.now()}`;

  const unknownNode = makeRes();
  await handleSetRoadmapNodeStatus(
    makeReq({
      uid,
      params: { roadmapId: "frontend", nodeId: "not-a-real-node" },
      body: { status: "completed" },
    }),
    unknownNode.res
  );
  assert.equal(unknownNode.result.statusCode, 404);

  const wrongRoadmap = makeRes();
  await handleSetRoadmapNodeStatus(
    makeReq({
      uid,
      params: { roadmapId: "no-such-roadmap", nodeId: "git" },
      body: { status: "completed" },
    }),
    wrongRoadmap.res
  );
  assert.equal(wrongRoadmap.result.statusCode, 404);

  const unknownRoadmap = makeRes();
  await handleGetRoadmapProgress(
    makeReq({ uid, params: { roadmapId: "no-such-roadmap" } }),
    unknownRoadmap.res
  );
  assert.equal(unknownRoadmap.result.statusCode, 404);

  const anonymous = makeRes();
  await handleGetRoadmapProgress(makeReq({ params: { roadmapId: "frontend" } }), anonymous.res);
  assert.equal(anonymous.result.statusCode, 401);
});

test("the client status endpoint cannot write diagnosis fields", () => {
  const parsed = SetRoadmapNodeStatusRequestSchema.safeParse({
    status: "completed",
    diagnosedAt: 1,
    diagnosisGap: "none",
  });
  assert.equal(parsed.success, false);
  assert.equal(SetRoadmapNodeStatusRequestSchema.safeParse({ status: "done" }).success, false);
});

test("import counts imported, skipped and rejected rows; the server row wins", async () => {
  const uid = `roadmap-import-${Date.now()}`;
  await handleSetRoadmapNodeStatus(
    makeReq({ uid, params: { roadmapId: "frontend", nodeId: "git" }, body: { status: "todo" } }),
    makeRes().res
  );

  const body = ImportRoadmapProgressRequestSchema.parse({
    entries: [
      { roadmapId: "frontend", nodeId: "git", status: "completed" },
      { roadmapId: "frontend", nodeId: "html", status: "completed" },
      { roadmapId: "frontend", nodeId: "not-a-real-node", status: "completed" },
    ],
  });
  const imported = makeRes();
  await handleImportRoadmapProgress(makeReq({ uid, body }), imported.res);
  assert.deepEqual(imported.result.body, { imported: 1, skipped: 1, rejected: 1 });

  const read = makeRes();
  await handleGetRoadmapProgress(makeReq({ uid, params: { roadmapId: "frontend" } }), read.res);
  const statuses = Object.fromEntries(
    (read.result.body?.["nodes"] as Array<Record<string, unknown>>).map((node) => [
      node["nodeId"],
      node["status"],
    ])
  );
  assert.deepEqual(statuses, { git: "todo", html: "completed" });
});
