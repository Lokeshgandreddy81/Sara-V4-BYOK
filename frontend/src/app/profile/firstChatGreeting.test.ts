import assert from "node:assert/strict";
import test from "node:test";
import { greetingText } from "./firstChatGreeting";

test("greeting follows the time of day and includes the name when given", () => {
  assert.equal(greetingText("Asha", new Date(2026, 0, 1, 9)), "Good morning, Asha");
  assert.equal(greetingText("Asha", new Date(2026, 0, 1, 14)), "Good afternoon, Asha");
  assert.equal(greetingText(" ", new Date(2026, 0, 1, 21)), "Good evening");
  assert.equal(greetingText("Asha", new Date(2026, 0, 1, 2)), "Good evening, Asha");
});
