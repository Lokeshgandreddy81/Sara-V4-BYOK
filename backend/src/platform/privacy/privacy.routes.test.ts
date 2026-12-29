import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import test, { after, before } from "node:test";
import express from "express";
import type { Server } from "node:http";
import { errorHandler } from "../http/middleware/errorHandler.js";
import { closeChatDatabase, getChatDatabase } from "../database/chatDatabase.js";
import { privacyRouter } from "./privacy.routes.js";

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "privacy-routes-"));
process.env["CHAT_DB_PATH"] = path.join(folder, "chat.sqlite");
delete process.env["DATABASE_URL"];
delete process.env["SUPABASE_URL"];

let server: Server;
let url: string;

before(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    req.principal = { uid: "me", email: "me@example.test" };
    next();
  });
  app.use(privacyRouter, errorHandler);
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const user of ["me", "someone-else"]) {
    getChatDatabase()
      .prepare(
        "INSERT INTO conversations(id, user_id, title, model, created_at, updated_at) VALUES (?, ?, ?, 'm', 1, 1)"
      )
      .run(`chat-of-${user}`, user, `Tides, asked by ${user}`);
  }
});

after(() => {
  server.close();
  closeChatDatabase();
  fs.rmSync(folder, { recursive: true });
});

const erase = () =>
  fetch(`${url}/erasure`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ confirm: "DELETE_MY_DATA" }),
  });

test("the download is one JSON file with the person's chats", async () => {
  const response = await fetch(`${url}/export`);
  assert.match(response.headers.get("content-disposition") ?? "", /sara-my-data\.json/);
  const file = (await response.json()) as { data: Record<string, { title?: string }[]> };
  assert.deepEqual(
    file.data["conversations"]?.map(({ title }) => title),
    ["Tides, asked by me"]
  );
});

test("an erasure that can't be finished isn't reported as done, and the next one is", async () => {
  const database = getChatDatabase();
  database.exec(
    "CREATE TRIGGER broken BEFORE DELETE ON conversations BEGIN SELECT RAISE(ABORT, 'locked'); END"
  );
  const failed = await erase();
  assert.equal(failed.status, 500);

  database.exec("DROP TRIGGER broken");
  const done = (await (await erase()).json()) as { erased: boolean };
  assert.equal(done.erased, true);
  assert.deepEqual(database.prepare("SELECT id FROM conversations").all(), [
    { id: "chat-of-someone-else" },
  ]);
});

test("under-18 attestation persists a withdrawn consent row so reloads stay blocked", async () => {
  const blocked = await fetch(`${url}/age-attestation`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ isAdult: false, policyVersion: "dpdp-2026-12" }),
  });
  assert.equal(blocked.status, 403);
  const body = (await blocked.json()) as { code: string };
  assert.equal(body.code, "DPDP_UNDER_18_BLOCKED");

  const consentRes = await fetch(`${url}/consent`);
  assert.equal(consentRes.status, 200);
  const consents = (
    (await consentRes.json()) as { consents: Array<{ purpose: string; status: string }> }
  ).consents;
  assert.equal(
    consents.find((c) => c.purpose === "age_18_plus_attestation")?.status,
    "withdrawn"
  );

  // An account marked under 18 cannot self-override back to adult via the same endpoint.
  const retry = await fetch(`${url}/age-attestation`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ isAdult: true, policyVersion: "dpdp-2026-12" }),
  });
  assert.equal(retry.status, 403);
  assert.equal(((await retry.json()) as { code: string }).code, "DPDP_UNDER_18_BLOCKED");
});
