import assert from "node:assert/strict";
import test from "node:test";
import {
  ProviderCircuitBreaker,
  resolveCrossProviderFallbackTarget,
} from "./providerCircuitBreaker.js";

const NOW = 1_000_000;

function newBreaker() {
  return new ProviderCircuitBreaker({ failureThreshold: 2, windowMs: 60_000, cooldownMs: 45_000 });
}

test("User A's sustained 429s do not open User B's breaker on the same provider", () => {
  const breaker = newBreaker();
  breaker.recordFailure("anthropic", { userId: "user-a", category: "rate_limit", now: NOW });
  const status = breaker.recordFailure("anthropic", {
    userId: "user-a",
    category: "rate_limit",
    now: NOW + 1,
  });

  assert.equal(status.opened, true);
  assert.equal(breaker.isOpen("anthropic", { userId: "user-a", now: NOW + 2 }), true);
  assert.equal(breaker.isOpen("anthropic", { userId: "user-b", now: NOW + 2 }), false);
  assert.equal(breaker.getState("anthropic", { userId: "user-b", now: NOW + 2 }).failureCount, 0);
});

test("authentication failures never open the breaker", () => {
  const breaker = newBreaker();
  for (let i = 0; i < 5; i += 1) {
    const status = breaker.recordFailure("openai", {
      userId: "user-a",
      category: "authentication",
      now: NOW + i,
    });
    assert.equal(status.opened, false);
  }
  assert.equal(breaker.isOpen("openai", { userId: "user-a", now: NOW + 10 }), false);
  assert.equal(breaker.getState("openai", { userId: "user-a", now: NOW + 10 }).failureCount, 0);
});

test("5xx failures still open the breaker per (userId, providerId) and recover after cooldown", () => {
  const breaker = newBreaker();
  breaker.recordFailure("google", { userId: "user-a", category: "provider_unavailable", now: NOW });
  breaker.recordFailure("google", { userId: "user-a", category: "provider_unavailable", now: NOW });

  assert.equal(breaker.isOpen("google", { userId: "user-a", now: NOW + 1 }), true);
  assert.equal(breaker.isOpen("openai", { userId: "user-a", now: NOW + 1 }), false);
  assert.equal(breaker.isOpen("google", { userId: "user-a", now: NOW + 45_001 }), false);
});

test("recordSuccess only resets the calling tenant's slice", () => {
  const breaker = newBreaker();
  for (const userId of ["user-a", "user-b"]) {
    breaker.recordFailure("xai", { userId, category: "rate_limit", now: NOW });
    breaker.recordFailure("xai", { userId, category: "rate_limit", now: NOW });
  }
  breaker.recordSuccess("xai", { userId: "user-a" });

  assert.equal(breaker.isOpen("xai", { userId: "user-a", now: NOW + 1 }), false);
  assert.equal(breaker.isOpen("xai", { userId: "user-b", now: NOW + 1 }), true);
});

test("cross-provider fallback only skips providers whose breaker is open for that user", () => {
  const breaker = newBreaker();
  breaker.recordFailure("openai", { userId: "user-a", category: "rate_limit", now: NOW });
  breaker.recordFailure("openai", { userId: "user-a", category: "rate_limit", now: NOW });
  const candidates = [{ provider: "openai" as const, apiKey: "sk-openai-secondary" }];

  const forUserA = resolveCrossProviderFallbackTarget({
    primaryProvider: "anthropic",
    candidates,
    circuitBreaker: breaker,
    userId: "user-a",
    now: NOW + 1,
  });
  const forUserB = resolveCrossProviderFallbackTarget({
    primaryProvider: "anthropic",
    candidates,
    circuitBreaker: breaker,
    userId: "user-b",
    now: NOW + 1,
  });

  assert.equal(forUserA, null);
  assert.equal(forUserB?.provider, "openai");
});
