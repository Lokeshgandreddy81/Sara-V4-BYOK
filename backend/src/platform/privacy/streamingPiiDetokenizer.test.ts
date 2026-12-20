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
  assert.ok(tokenized.includes("⟦SARA_PII:PAN_1⟧"));
  assert.ok(tokenized.includes("⟦SARA_PII:AADHAAR_1⟧"));
  assert.equal(vault.size(), 4);

  // Repeated PAN reuses the same placeholder
  const panMatches = tokenized.match(/⟦SARA_PII:PAN_1⟧/g) ?? [];
  assert.equal(panMatches.length, 2);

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

  assert.equal(
    reconstructed,
    "Filing for PAN ABCDE1234F with email ca@firm.in completed."
  );

  vault.clear();
  assert.equal(vault.size(), 0);
});
