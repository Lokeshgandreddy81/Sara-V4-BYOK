import assert from "node:assert/strict";
import test from "node:test";
import { fetchUserProfile, saveUserProfile } from "./profileApi";

const profile = {
  displayName: "Asha",
  profession: "Developer",
  answers: { goals: ["Write code"] },
  onboardingCompletedAt: null,
  onboardingSkipped: false,
  needsOnboarding: true,
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("fetchUserProfile returns the validated profile", async () => {
  const result = await fetchUserProfile("u1", async () => jsonResponse(profile));
  assert.equal(result?.needsOnboarding, true);
  assert.equal(result?.displayName, "Asha");
});

test("fetchUserProfile bounds the request with a timeout signal", async () => {
  let signal: AbortSignal | null | undefined;
  await fetchUserProfile("u1", async (_url, init) => {
    signal = init?.signal;
    return jsonResponse(profile);
  });
  assert.ok(signal instanceof AbortSignal);
});

test("fetchUserProfile fails open (null) on errors and malformed payloads", async () => {
  assert.equal(await fetchUserProfile("u1", async () => jsonResponse({}, 500)), null);
  assert.equal(await fetchUserProfile("u1", async () => jsonResponse({ nope: true })), null);
  assert.equal(
    await fetchUserProfile("u1", async () => {
      throw new Error("offline");
    }),
    null
  );
});

test("saveUserProfile sends a PUT with the patch and throws on failure", async () => {
  let seen: { url: string; method?: string; body?: string } | undefined;
  const saved = await saveUserProfile(
    { displayName: "Asha", complete: true },
    "u1",
    async (url, init) => {
      seen = { url: String(url), method: init?.method, body: String(init?.body) };
      return jsonResponse({ ...profile, needsOnboarding: false, onboardingCompletedAt: 1 });
    }
  );
  assert.equal(seen?.url, "/api/profile");
  assert.equal(seen?.method, "PUT");
  assert.deepEqual(JSON.parse(seen?.body ?? "{}"), { displayName: "Asha", complete: true });
  assert.equal(saved.needsOnboarding, false);

  await assert.rejects(
    saveUserProfile({ complete: true }, "u1", async () => jsonResponse({}, 400))
  );
});
