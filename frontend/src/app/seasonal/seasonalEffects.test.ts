import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_FLAKES,
  createFlake,
  createRng,
  parseSeasonalPreference,
  resolveSeasonalEffectsEnabled,
  seasonalGreetingText,
  isSnowSeason,
  snowFlakeCount,
  stepFlake,
} from "./seasonalEffects";

test("the season runs from Dec 1 through Jan 6 inclusive", () => {
  assert.equal(isSnowSeason(new Date(2026, 10, 30, 23, 59)), false);
  assert.equal(isSnowSeason(new Date(2026, 11, 1, 0, 0)), true);
  assert.equal(isSnowSeason(new Date(2026, 11, 25)), true);
  assert.equal(isSnowSeason(new Date(2027, 0, 6, 23, 59)), true);
  assert.equal(isSnowSeason(new Date(2027, 0, 7, 0, 0)), false);
  assert.equal(isSnowSeason(new Date(2027, 6, 1)), false);
});

test("snow is on in season unless turned off, and off under automation unless forced on", () => {
  const base = { inSeason: true, preference: null, automated: false } as const;
  assert.equal(resolveSeasonalEffectsEnabled(base), true);
  assert.equal(resolveSeasonalEffectsEnabled({ ...base, inSeason: false }), false);
  assert.equal(
    resolveSeasonalEffectsEnabled({ ...base, inSeason: false, preference: "on" }),
    false
  );
  assert.equal(resolveSeasonalEffectsEnabled({ ...base, preference: "off" }), false);
  assert.equal(resolveSeasonalEffectsEnabled({ ...base, automated: true }), false);
  assert.equal(resolveSeasonalEffectsEnabled({ ...base, automated: true, preference: "on" }), true);
});

test("only known preference values are accepted", () => {
  assert.equal(parseSeasonalPreference("on"), "on");
  assert.equal(parseSeasonalPreference("off"), "off");
  assert.equal(parseSeasonalPreference("yes"), null);
  assert.equal(parseSeasonalPreference(null), null);
});

test("the greeting uses the first name and falls back without one", () => {
  assert.equal(seasonalGreetingText("Lokesh Gandreddy"), "Season’s greetings, Lokesh");
  assert.equal(seasonalGreetingText("  Asha "), "Season’s greetings, Asha");
  assert.equal(seasonalGreetingText(""), "Season’s greetings");
  assert.equal(seasonalGreetingText(null), "Season’s greetings");
});

test("flake count scales with area and is capped", () => {
  assert.equal(snowFlakeCount(0, 800), 0);
  assert.equal(snowFlakeCount(800, 600, 0), 0);
  const small = snowFlakeCount(800, 600);
  const halfDensity = snowFlakeCount(800, 600, 0.5);
  assert.ok(small > 0 && halfDensity < small);
  assert.equal(snowFlakeCount(10_000, 10_000), MAX_FLAKES);
});

test("flakes fall, sway around their lane and re-enter at the top", () => {
  const rng = createRng(7);
  const width = 1000;
  const height = 600;
  let flake = createFlake(rng, width, height, true);
  const lane = flake.baseX;
  const startY = flake.y;
  flake = stepFlake(flake, 0.5, 0.5, width, height, rng);
  assert.ok(flake.y > startY);
  assert.ok(Math.abs(flake.x - lane) <= flake.sway + 1e-9);

  const nearBottom = { ...flake, y: height + flake.radius + 1 };
  const respawned = stepFlake(nearBottom, 0.016, 1, width, height, rng);
  assert.ok(respawned.y < 0);
  assert.ok(respawned.x >= 0 && respawned.x <= width);
});

test("the seeded generator is repeatable", () => {
  const a = createRng(42);
  const b = createRng(42);
  for (let i = 0; i < 5; i += 1) assert.equal(a(), b());
});
