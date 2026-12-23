import test from "node:test";
import assert from "node:assert/strict";
import { createEphemeralPiiVault } from "./streamingPiiDetokenizer.js";

test("EphemeralPiiVault deterministically tokenizes PAN, Aadhaar, email, and phone and restores them", () => {
  const vault = createEphemeralPiiVault();
  const raw =
    "Client Priya (priya@example.in, +91 98765 43210) submitted PAN ABCDE1234F and Aadhaar 2345 6789 0123. Repeat PAN ABCDE1234F.";

  const tokenized = vault.tokenize(raw);
  assert.ok(!tokenized.includes("priya@example.in"));
  assert.ok(!tokenized.includes("ABCDE1234F"));
  assert.ok(!tokenized.includes("2345 6789 0123"));
  assert.ok(!tokenized.includes("98765 43210"));
  assert.match(tokenized, /⟦SARA_PII:PAN_[a-p]{12}⟧/);
  assert.match(tokenized, /⟦SARA_PII:AADHAAR_[a-p]{12}⟧/);
  assert.equal(vault.size(), 4);

  // Repeated PAN reuses the same placeholder
  const panMatches = tokenized.match(/⟦SARA_PII:PAN_[a-p]+⟧/g) ?? [];
  assert.equal(panMatches.length, 2);
  assert.equal(panMatches[0], panMatches[1]);

  assert.equal(vault.detokenizeComplete(tokenized), raw);
});

test("StreamingPiiDetokenizer restores placeholders split across arbitrary SSE chunk boundaries", () => {
  const vault = createEphemeralPiiVault();
  const tokenized = vault.tokenize("Filing for PAN ABCDE1234F with email ca@firm.in completed.");
  const detokenizer = vault.createStreamingDetokenizer();

  // Feed 3 characters at a time to force token splits across chunks
  let reconstructed = "";
  for (let i = 0; i < tokenized.length; i += 3) {
    reconstructed += detokenizer.push(tokenized.slice(i, i + 3));
  }
  reconstructed += detokenizer.flush();

  assert.equal(reconstructed, "Filing for PAN ABCDE1234F with email ca@firm.in completed.");

  vault.clear();
  assert.equal(vault.size(), 0);
});

test("detokenizeDeep restores nested tool inputs and SSE payloads without touching non-plain objects", () => {
  const vault = createEphemeralPiiVault();
  const email = vault.tokenize("ca@firm.in");
  const when = new Date(0);
  const restored = vault.detokenizeDeep({
    to: email,
    cc: [email, 42, null],
    nested: { note: `Mail ${email} today`, when },
  });

  assert.deepEqual(restored, {
    to: "ca@firm.in",
    cc: ["ca@firm.in", 42, null],
    nested: { note: "Mail ca@firm.in today", when },
  });
  assert.equal(restored.nested.when, when);
});

test("tokenize is idempotent, so text that already holds placeholders passes egress unchanged", () => {
  const vault = createEphemeralPiiVault();
  const once = vault.tokenize("Reach me at ca@firm.in or 98765 43210.");
  assert.equal(vault.tokenize(once), once);
  assert.equal(vault.tokenize(`${once} Also PAN ABCDE1234F.`).startsWith(once), true);
  assert.equal(vault.size(), 3);
});

test("a shared placeholder key gives the same placeholder on every request; other keys differ", () => {
  const userKey = Buffer.alloc(32, 7);
  const text = "Mentor: mentor@college.in, phone 9876543210.";
  const first = createEphemeralPiiVault({ placeholderKey: userKey }).tokenize(text);
  const second = createEphemeralPiiVault({ placeholderKey: userKey }).tokenize(text);
  const otherUser = createEphemeralPiiVault({ placeholderKey: Buffer.alloc(32, 8) }).tokenize(text);

  assert.equal(first, second, "stable placeholders keep provider prompt prefixes cacheable");
  assert.notEqual(first, otherUser);
  assert.ok(!first.includes("mentor@college.in") && !first.includes("9876543210"));
});

test("placeholders hold no digits, so tokenizing again can never rewrite one", () => {
  const vault = createEphemeralPiiVault({ placeholderKey: Buffer.alloc(32, 1) });
  const values = Array.from({ length: 200 }, (_, i) => `98${String(10_000_000 + i)}`);
  const once = vault.tokenize(values.join(" "));
  assert.doesNotMatch(once, /⟦SARA_PII:[A-Z]+_[^⟧]*\d/);
  assert.equal(vault.tokenize(once), once);
  assert.equal(vault.detokenizeComplete(once), values.join(" "));
});
