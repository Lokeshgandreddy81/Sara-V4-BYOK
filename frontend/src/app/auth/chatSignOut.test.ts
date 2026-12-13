import assert from "node:assert/strict";
import test from "node:test";
import { getStoredKeys, saveStoredKey } from "../../features/customize/services/keyStore";
import { endChatSession } from "./chatSignOut";

function installMemoryWindow() {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
      dispatchEvent: () => true,
    },
  });
  return () => {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  };
}

test("sign-out drops in-memory provider keys before logout, even when logout fails", async () => {
  const restore = installMemoryWindow();
  try {
    saveStoredKey("openai", "sk-session-key", undefined, null);
    assert.equal(getStoredKeys().openai, "sk-session-key", "precondition: key held in memory");
    let keysSeenByLogout: Record<string, string> | undefined;
    await endChatSession(async () => {
      keysSeenByLogout = { ...getStoredKeys() };
    });
    assert.deepEqual(keysSeenByLogout, {});

    saveStoredKey("anthropic", "sk-ant-session-key", undefined, null);
    assert.equal(getStoredKeys().anthropic, "sk-ant-session-key");
    await assert.rejects(
      endChatSession(async () => {
        throw new Error("network down");
      }),
      /network down/
    );
    assert.deepEqual(getStoredKeys(), {});
  } finally {
    restore();
  }
});
