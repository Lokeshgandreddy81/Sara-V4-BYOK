import assert from "node:assert/strict";
import test from "node:test";
import { BOOT_SCREEN_REVEAL_DELAY_MS, bootScreenRevealDelay } from "./BootScreen";
import { storageHasAuthSession } from "../integrations/supabaseAuth";

test("a boot screen on its own waits the full delay before showing anything", () => {
  assert.equal(bootScreenRevealDelay(120, Number.NEGATIVE_INFINITY), BOOT_SCREEN_REVEAL_DELAY_MS);
  // A visible boot screen that left long ago does not count as a handoff.
  assert.equal(bootScreenRevealDelay(5_000, 1_000), BOOT_SCREEN_REVEAL_DELAY_MS);
});

test("a boot screen taking over from a visible one shows at once, so the logo never blinks", () => {
  assert.equal(bootScreenRevealDelay(1_000, 1_000), 0);
  assert.equal(bootScreenRevealDelay(1_100, 1_000), 0);
});

function memoryStorage(keys: string[]): Pick<Storage, "length" | "key"> {
  return { length: keys.length, key: (index: number) => keys[index] ?? null };
}

test("a saved Supabase sign-in marks a returning user; other keys do not", () => {
  assert.equal(
    storageHasAuthSession(memoryStorage(["sara_color_theme_v1", "sb-abcd1234-auth-token"])),
    true
  );
  assert.equal(storageHasAuthSession(memoryStorage([])), false);
  assert.equal(
    storageHasAuthSession(
      memoryStorage(["sara_color_theme_v1", "sb-abcd1234-auth-token-code-verifier"])
    ),
    false
  );
});
