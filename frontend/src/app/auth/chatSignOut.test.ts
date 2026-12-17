import assert from "node:assert/strict";
import test from "node:test";
import {
  fetchAccountProviders,
  hasKeyForProvider,
} from "../../features/customize/services/keyStore";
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

test("sign-out drops per-account provider state before logout, even when logout fails", async () => {
  const restore = installMemoryWindow();
  const accountFetch = (async () =>
    Response.json({ providers: ["openai"], unavailableProviders: [], baseUrls: {} })) as never;
  try {
    await fetchAccountProviders("user-a", accountFetch);
    assert.equal(hasKeyForProvider("openai", "user-a"), true, "precondition: account cached");
    let connectedDuringLogout: boolean | undefined;
    await endChatSession(async () => {
      connectedDuringLogout = hasKeyForProvider("openai", "user-a");
    });
    assert.equal(connectedDuringLogout, false);

    await fetchAccountProviders("user-a", accountFetch);
    await assert.rejects(
      endChatSession(async () => {
        throw new Error("network down");
      }),
      /network down/
    );
    assert.equal(hasKeyForProvider("openai", "user-a"), false);
  } finally {
    restore();
  }
});
