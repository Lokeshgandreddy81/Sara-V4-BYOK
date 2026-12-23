/**
 * Seasonal snow on the empty chat home: when it is on, what the greeting says,
 * and the flake physics. Pure so it can be tested without a DOM.
 */

export type SeasonalPreference = "on" | "off" | null;

export const SEASONAL_PREFERENCE_KEY = "sara_seasonal_effects_v1";
export const SEASONAL_GREETING_SESSION_KEY = "sara_seasonal_greeting_shown_v1";
export const SEASONAL_GREETING_MS = 5000;

/** Dec 1 through Jan 6 inclusive, in the user's local time. */
export function isSnowSeason(now: Date = new Date()): boolean {
  const month = now.getMonth();
  const day = now.getDate();
  return month === 11 || (month === 0 && day <= 6);
}

/**
 * Off outside the season and when the user turned it off. Under browser
 * automation it stays off unless explicitly turned on, so unrelated e2e specs
 * see the standard home.
 */
export function resolveSeasonalEffectsEnabled(input: {
  inSeason: boolean;
  preference: SeasonalPreference;
  automated: boolean;
}): boolean {
  if (!input.inSeason || input.preference === "off") return false;
  if (input.preference === "on") return true;
  return !input.automated;
}

export function parseSeasonalPreference(raw: string | null): SeasonalPreference {
  return raw === "on" || raw === "off" ? raw : null;
}

/** "Season’s greetings, Asha" using the first word of the display name. */
export function seasonalGreetingText(displayName: string | null | undefined): string {
  const firstName = (displayName ?? "").trim().split(/\s+/)[0] ?? "";
  return firstName ? `Season’s greetings, ${firstName}` : "Season’s greetings";
}

export interface Flake {
  x: number;
  y: number;
  radius: number;
  /** Fall speed, px/s. */
  speed: number;
  /** Horizontal sway amplitude, px. */
  sway: number;
  /** Sway angular frequency, rad/s. */
  swayFreq: number;
  phase: number;
  alpha: number;
  /** x without sway; sway is added on top so flakes do not drift away. */
  baseX: number;
}

export const FLAKE_AREA_PX = 14_000;
export const MAX_FLAKES = 220;

export function snowFlakeCount(width: number, height: number, density = 1): number {
  if (width <= 0 || height <= 0 || density <= 0) return 0;
  return Math.min(MAX_FLAKES, Math.round(((width * height) / FLAKE_AREA_PX) * density));
}

/** Small seeded PRNG (mulberry32) so tests and screenshots are repeatable. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A new flake; `anywhere` scatters it over the pane, otherwise it enters at the top. */
export function createFlake(
  rng: () => number,
  width: number,
  height: number,
  anywhere: boolean
): Flake {
  // Depth: near flakes are larger, faster and more opaque.
  const depth = rng();
  const radius = 0.55 + depth * 1.15;
  const x = rng() * width;
  return {
    x,
    baseX: x,
    y: anywhere ? rng() * height : -radius * 2 - rng() * 24,
    radius,
    speed: 9 + depth * 22 + rng() * 6,
    sway: 4 + rng() * 14,
    swayFreq: 0.25 + rng() * 0.5,
    phase: rng() * Math.PI * 2,
    alpha: 0.35 + depth * 0.65,
  };
}

/**
 * Advances a flake by `dtSeconds` in place (the render loop runs every frame,
 * so it avoids allocating). Flakes leaving the bottom re-enter at the top as a
 * new flake.
 */
export function stepFlake(
  flake: Flake,
  dtSeconds: number,
  elapsedSeconds: number,
  width: number,
  height: number,
  rng: () => number
): Flake {
  const y = flake.y + flake.speed * dtSeconds;
  if (y - flake.radius > height) {
    return createFlake(rng, width, height, false);
  }
  flake.y = y;
  flake.x = flake.baseX + Math.sin(elapsedSeconds * flake.swayFreq + flake.phase) * flake.sway;
  return flake;
}
