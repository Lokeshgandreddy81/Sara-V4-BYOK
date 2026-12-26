import assert from "node:assert/strict";
import test from "node:test";
import {
  chatRunStore,
  ChatRunStore,
  hasOnlyWrittenText,
  MAX_CONCURRENT_CLIENT_STREAMS,
  MAX_SETTLED_RUNS,
} from "./chatRunStore";
import type { QueuedChatMessage } from "./chatRunStore";
import {
  assistantMessageIdForRun,
  clearResumableChatRun,
  createQueuedRunRequest,
  markRunStoppedByUser,
  resumeActiveChatRun,
} from "./chatRunExecutor";
import { mapStoredConversationToChatConversation } from "./conversationFork";
import { chatConversationStore } from "./chatConversationStore";
import { chatRunUiStore } from "./chatRunUiStore";
import type { SwarmMode } from "../components/chatTypes";

function start(store: ChatRunStore, runKey: string, ownerUserId: string | null = "user-a") {
  const result = store.startRun({ runKey, ownerUserId });
  if (!result.ok) throw new Error(`Could not start ${runKey}.`);
  return result.run;
}

function queued(id: string, text = id): Omit<QueuedChatMessage, "queuedAt"> {
  return { id, text, model: "gemini-3.5-flash-lite", effort: "Medium", attachments: [] };
}

test("interleaved content and progress remain scoped to each run key", () => {
  const store = new ChatRunStore();
  start(store, "conversation-a");
  start(store, "conversation-b");

  store.appendContent("conversation-a", "A1");
  store.appendContent("conversation-b", "B1");
  store.appendContent("conversation-a", "A2");
  store.updateRun("conversation-b", (run) => ({
    ...run,
    thinkingProgress: { mode: "status", summary: "B thinking" },
  }));

  assert.equal(store.getRun("conversation-a")?.streamingContent, "A1A2");
  assert.equal(store.getRun("conversation-a")?.thinkingProgress, null);
  assert.equal(store.getRun("conversation-b")?.streamingContent, "B1");
  assert.deepEqual(store.getRun("conversation-b")?.thinkingProgress, {
    mode: "status",
    summary: "B thinking",
  });
});

test("stopping one run aborts only its controller and ignores late updates", () => {
  const store = new ChatRunStore();
  const first = start(store, "conversation-a");
  const second = start(store, "conversation-b");

  assert.equal(store.stopRun("conversation-a"), true);
  assert.equal(first.abortController.signal.aborted, true);
  assert.equal(second.abortController.signal.aborted, false);
  assert.equal(store.getRun("conversation-a")?.status, "stopped");
  assert.equal(store.appendContent("conversation-a", "late"), false);
  assert.equal(store.getRun("conversation-b")?.status, "streaming");
});

test("draft promotion atomically preserves content, progress, controller, and start time", () => {
  const store = new ChatRunStore();
  const run = start(store, "draft:abc");
  store.appendContent("draft:abc", "partial");
  store.updateRun("draft:abc", (current) => ({
    ...current,
    thinkingProgress: { mode: "status", summary: "working" },
  }));

  assert.equal(store.promoteDraft("draft:abc", "conversation-real"), true);
  const promoted = store.getRun("conversation-real");
  assert.equal(store.getRun("draft:abc"), promoted);
  assert.equal(promoted?.runKey, "conversation-real");
  assert.equal(promoted?.conversationId, "conversation-real");
  assert.equal(promoted?.streamingContent, "partial");
  assert.equal(promoted?.startedAt, run.startedAt);
  assert.equal(promoted?.abortController, run.abortController);
  assert.deepEqual(promoted?.thinkingProgress, { mode: "status", summary: "working" });
});

test("callbacks holding a promoted draft key resolve to the persisted run entry", () => {
  const store = new ChatRunStore();
  start(store, "draft:late-callback");
  assert.equal(store.promoteDraft("draft:late-callback", "conversation-real"), true);

  assert.equal(store.appendContent("draft:late-callback", "from old callback"), true);
  assert.equal(
    store.updateRun("draft:late-callback", (run) => ({
      ...run,
      thinkingProgress: { mode: "status", summary: "still working" },
    })),
    true
  );
  assert.equal(store.completeRun("draft:late-callback", "conversation-other"), true);
  assert.equal(store.getRun("draft:late-callback")?.runKey, "conversation-real");
  assert.equal(store.getRun("conversation-real")?.streamingContent, "from old callback");
  assert.equal(store.getRun("conversation-real")?.hasUnreadCompletion, true);
  assert.equal(store.clearUnread("draft:late-callback"), true);
  assert.equal(store.getRun("conversation-real")?.hasUnreadCompletion, false);
});

test("background completion marks unread until the run is opened", () => {
  const store = new ChatRunStore();
  start(store, "conversation-a");
  start(store, "conversation-b");

  assert.equal(store.completeRun("conversation-a", "conversation-b"), true);
  assert.equal(store.getRun("conversation-a")?.hasUnreadCompletion, true);
  assert.equal(store.getRun("conversation-a")?.status, "completed");
  assert.equal(store.clearUnread("conversation-a"), true);
  assert.equal(store.getRun("conversation-a")?.hasUnreadCompletion, false);
  assert.equal(store.completeRun("conversation-b", "conversation-b"), true);
  assert.equal(store.getRun("conversation-b")?.hasUnreadCompletion, false);
});

test("client stream cap rejects a fourth run without disturbing the first three", () => {
  const store = new ChatRunStore();
  const runs = Array.from({ length: MAX_CONCURRENT_CLIENT_STREAMS }, (_, index) =>
    start(store, `conversation-${index}`)
  );

  const rejected = store.startRun({ runKey: "conversation-four", ownerUserId: "user-a" });
  assert.deepEqual(rejected, { ok: false, reason: "capacity" });
  assert.equal(store.getSnapshot().length, MAX_CONCURRENT_CLIENT_STREAMS);
  assert.ok(runs.every((run) => !run.abortController.signal.aborted));
});

test("a stopped stream keeps its slot until transport settlement", () => {
  const store = new ChatRunStore();
  const first = start(store, "draft:stop-me");
  start(store, "conversation-b");
  start(store, "conversation-c");

  assert.equal(store.promoteDraft("draft:stop-me", "conversation-a"), true);
  assert.equal(store.stopRun("draft:stop-me"), true);
  assert.equal(first.abortController.signal.aborted, true);
  assert.equal(store.getRun("conversation-a")?.status, "stopped");
  assert.equal(store.getRun("conversation-a")?.streamSettled, false);
  assert.deepEqual(store.startRun({ runKey: "conversation-d", ownerUserId: "user-a" }), {
    ok: false,
    reason: "capacity",
  });

  assert.equal(store.settleRun("draft:stop-me"), true);
  assert.equal(store.getRun("conversation-a")?.streamSettled, true);
  assert.equal(store.startRun({ runKey: "conversation-d", ownerUserId: "user-a" }).ok, true);
});

test("identity changes abort every run, wipe snapshots, and reject stale-account starts", () => {
  const store = new ChatRunStore();
  store.setIdentity("user-a");
  const first = start(store, "conversation-a", "user-a");
  const second = start(store, "conversation-b", "user-a");
  start(store, "draft:old-alias", "user-a");
  assert.equal(store.promoteDraft("draft:old-alias", "conversation-old"), true);

  store.setIdentity("user-b");

  assert.equal(first.abortController.signal.aborted, true);
  assert.equal(second.abortController.signal.aborted, true);
  assert.deepEqual(store.getSnapshot(), []);
  assert.equal(store.getRun("conversation-a"), undefined);
  assert.equal(store.getRun("draft:old-alias"), undefined);
  assert.deepEqual(store.startRun({ runKey: "stale", ownerUserId: "user-a" }), {
    ok: false,
    reason: "identity_mismatch",
  });
  assert.equal(store.startRun({ runKey: "new-user", ownerUserId: "user-b" }).ok, true);
});

test("sign-out aborts every active run, clears aliases and state, and rejects the old identity", () => {
  const store = new ChatRunStore();
  store.setIdentity("user-a");
  const first = start(store, "conversation-a", "user-a");
  const second = start(store, "draft:conversation-b", "user-a");
  assert.equal(store.promoteDraft("draft:conversation-b", "conversation-b"), true);

  store.setIdentity(null);

  assert.equal(first.abortController.signal.aborted, true);
  assert.equal(second.abortController.signal.aborted, true);
  assert.deepEqual(store.getSnapshot(), []);
  assert.equal(store.getRun("draft:conversation-b"), undefined);
  assert.deepEqual(store.startRun({ runKey: "stale-account", ownerUserId: "user-a" }), {
    ok: false,
    reason: "identity_mismatch",
  });
});

test("follow-ups are FIFO, capped at three, and carried through draft promotion and next run", () => {
  const store = new ChatRunStore();
  start(store, "draft:queued");
  assert.equal(store.enqueueMessage("draft:queued", queued("one")), "queued");
  assert.equal(store.enqueueMessage("draft:queued", queued("two")), "queued");
  assert.equal(store.enqueueMessage("draft:queued", queued("three")), "queued");
  assert.equal(store.enqueueMessage("draft:queued", queued("four")), "full");

  assert.equal(store.promoteDraft("draft:queued", "conversation-queued"), true);
  assert.equal(store.completeRun("conversation-queued", "other-chat"), true);
  assert.equal(store.getRun("conversation-queued")?.streamSettled, false);
  assert.equal(store.takeNextCompletedMessage("conversation-queued"), null);
  assert.equal(store.settleRun("conversation-queued"), true);
  assert.equal(store.takeNextCompletedMessage("draft:queued")?.id, "one");

  assert.equal(store.startRun({ runKey: "conversation-queued", ownerUserId: "user-a" }).ok, true);
  assert.deepEqual(
    store.getRun("conversation-queued")?.queuedMessages.map((message) => message.id),
    ["two", "three"]
  );
  store.setIdentity(null);
  assert.deepEqual(store.getSnapshot(), []);
});

test("Send now aborts only its conversation, waits for settlement, and dispatches once", () => {
  const store = new ChatRunStore();
  const first = start(store, "conversation-a");
  const second = start(store, "conversation-b");
  store.enqueueMessage("conversation-a", queued("steer", "steer this chat"));

  const requested = store.requestSendNow("conversation-a", "steer");
  assert.deepEqual(requested, { ok: true, dispatch: null, waitingForSettlement: true });
  assert.equal(first.abortController.signal.aborted, true);
  assert.equal(second.abortController.signal.aborted, false);
  assert.equal(store.getRun("conversation-a")?.status, "stopped");
  assert.equal(store.takePendingDispatch("conversation-a"), null);
  assert.equal(store.settleRun("conversation-a"), true);
  assert.equal(store.takePendingDispatch("conversation-a")?.text, "steer this chat");
  assert.equal(store.takePendingDispatch("conversation-a"), null);
  assert.equal(store.getRun("conversation-b")?.status, "streaming");
});

test("settled errors and stops retain queued items without automatic dispatch", () => {
  const store = new ChatRunStore();
  start(store, "conversation-error");
  store.enqueueMessage("conversation-error", queued("keep-error"));
  assert.equal(store.failRun("conversation-error", "failed"), true);
  assert.equal(store.takeNextCompletedMessage("conversation-error"), null);
  assert.equal(store.getRun("conversation-error")?.streamSettled, false);
  assert.equal(store.settleRun("conversation-error"), true);
  assert.equal(store.takeNextCompletedMessage("conversation-error"), null);
  assert.deepEqual(
    store.getRun("conversation-error")?.queuedMessages.map((message) => message.id),
    ["keep-error"]
  );

  start(store, "conversation-stop");
  store.enqueueMessage("conversation-stop", queued("keep-stop"));
  store.stopRun("conversation-stop");
  store.settleRun("conversation-stop");
  assert.equal(store.takeNextCompletedMessage("conversation-stop"), null);
  assert.equal(store.removeQueuedMessage("conversation-stop", "keep-stop")?.id, "keep-stop");
});

const idsOf = (messages: readonly QueuedChatMessage[] | undefined) =>
  messages?.map((message) => message.id);

test("a message for a running answer waits beside it until Sara has read it", () => {
  const store = new ChatRunStore();
  const active = start(store, "conversation-note");
  store.enqueueMessage("conversation-note", queued("note", "Only  EU\r\nsuppliers"));

  assert.equal(store.passOnMessage("conversation-note", "note")?.id, "note");
  assert.deepEqual(store.getRun("conversation-note")?.queuedMessages, []);
  assert.deepEqual(idsOf(store.getWaitingNotes("conversation-note")), ["note"]);
  assert.equal(active.abortController.signal.aborted, false);

  assert.equal(store.markNoteRead("conversation-note", "Something else"), false);
  assert.equal(store.markNoteRead("conversation-note", "Only EU\nsuppliers"), true);
  store.completeRun("conversation-note", "conversation-note");
  store.settleRun("conversation-note");
  assert.equal(store.takeNextCompletedMessage("conversation-note"), null, "it was read once");
});

test("a message Sara did not get to read goes out first when the run ends", () => {
  const store = new ChatRunStore();
  start(store, "conversation-unread");
  store.enqueueMessage("conversation-unread", queued("later"));
  store.enqueueMessage("conversation-unread", queued("unread"));
  store.passOnMessage("conversation-unread", "unread");

  store.completeRun("conversation-unread", "conversation-unread");
  store.settleRun("conversation-unread");
  assert.deepEqual(store.getWaitingNotes("conversation-unread"), []);
  assert.equal(store.takeNextCompletedMessage("conversation-unread")?.id, "unread");
  assert.equal(store.takeNextCompletedMessage("conversation-unread")?.id, "later");
});

test("a message the run did not take is back in the queue", () => {
  const store = new ChatRunStore();
  start(store, "conversation-refused");
  store.enqueueMessage("conversation-refused", queued("refused"));
  store.enqueueMessage("conversation-refused", queued("other"));
  store.passOnMessage("conversation-refused", "refused");

  assert.equal(store.takeBackMessage("conversation-refused", "refused"), true);
  assert.deepEqual(idsOf(store.getRun("conversation-refused")?.queuedMessages), [
    "refused",
    "other",
  ]);
  assert.equal(store.takeBackMessage("conversation-refused", "refused"), false, "only once");
});

test("only a run that did nothing but write may be started over", () => {
  const store = new ChatRunStore();
  const run = { ...start(store, "conversation-work"), streamingContent: "So far" };
  const withStep = (kind: "thought" | "tool"): typeof run => ({
    ...run,
    thinkingProgress: {
      mode: "status",
      summary: "Working",
      activities: [{ id: "step", kind, summary: "Step" }],
    },
  });
  assert.equal(hasOnlyWrittenText(run), true);
  assert.equal(hasOnlyWrittenText(withStep("thought")), true);
  assert.equal(hasOnlyWrittenText(withStep("tool")), false);
  assert.equal(hasOnlyWrittenText({ ...run, streamingContent: "" }), false, "still thinking");
});

test("enqueueMessage and createQueuedRunRequest preserve swarmMode", () => {
  chatRunStore.setIdentity("user-swarm");
  try {
    const modes: SwarmMode[] = ["swarm", "off", "auto", "plan"];
    const baseContext = {
      activeConversation: null,
      activeConversationId: "conversation-swarm",
      conversations: [],
      docTitle: "Test",
      enabledSkills: [],
      isTemporaryChat: false,
      temporaryMessages: [],
      temporaryRunKey: "temporary:test",
      user: { uid: "user-swarm" },
      chapters: [],
    };

    for (const mode of modes) {
      const startResult = chatRunStore.startRun({
        runKey: "conversation-swarm",
        conversationId: "conversation-swarm",
        ownerUserId: "user-swarm",
      });
      assert.equal(startResult.ok, true);
      assert.equal(
        chatRunStore.enqueueMessage("conversation-swarm", {
          ...queued(`msg-${mode}`, `prompt-${mode}`),
          swarmMode: mode,
        }),
        "queued"
      );
      assert.equal(chatRunStore.completeRun("conversation-swarm", "conversation-swarm"), true);
      assert.equal(chatRunStore.settleRun("conversation-swarm"), true);

      const nextQueued = chatRunStore.takeNextCompletedMessage("conversation-swarm");
      assert.ok(nextQueued);
      assert.equal(nextQueued.swarmMode, mode);
      const nextRequest = createQueuedRunRequest(baseContext, "conversation-swarm", nextQueued);
      assert.ok(nextRequest);
      assert.equal(nextRequest.swarmMode, mode);
    }
  } finally {
    chatRunStore.setIdentity(null);
  }
});

test("chatRunStore preserves active streaming and completion across subscriber unmount/remount", () => {
  chatRunStore.setIdentity("user-route");
  try {
    let snapshotsSeen = 0;
    const unsubscribeOnRouteLeave = chatRunStore.subscribe(() => {
      snapshotsSeen += 1;
    });

    const start = chatRunStore.startRun({
      runKey: "conversation-route",
      conversationId: "conversation-route",
      isTemporaryChat: false,
      ownerUserId: "user-route",
    });
    assert.equal(start.ok, true);
    assert.equal(
      chatRunStore.updateRun("conversation-route", (run) => ({
        ...run,
        streamingContent: "First chunk ",
      })),
      true
    );
    assert.ok(snapshotsSeen >= 2);

    // Simulate ChatWindow unmounting during route navigation while SSE keeps running.
    unsubscribeOnRouteLeave();
    const countAtUnmount = snapshotsSeen;

    assert.equal(
      chatRunStore.updateRun("conversation-route", (run) => ({
        ...run,
        streamingContent: "First chunk + second chunk",
      })),
      true
    );
    assert.equal(chatRunStore.completeRun("conversation-route", "conversation-route"), true);
    assert.equal(chatRunStore.settleRun("conversation-route"), true);
    assert.equal(snapshotsSeen, countAtUnmount);

    // Simulate ChatWindow remounting and re-subscribing to the store.
    const unsubscribeOnReturn = chatRunStore.subscribe(() => {
      snapshotsSeen += 1;
    });
    const restoredRun = chatRunStore.getRun("conversation-route");
    assert.ok(restoredRun);
    assert.equal(restoredRun.status, "completed");
    assert.equal(restoredRun.streamSettled, true);
    assert.equal(restoredRun.streamingContent, "First chunk + second chunk");
    unsubscribeOnReturn();
  } finally {
    chatRunStore.setIdentity(null);
  }
});

test("clearClarificationRequest dismisses panel after stream completion and supports pre-settlement answer queueing", () => {
  const store = new ChatRunStore();
  start(store, "conversation-clarify");
  const request = {
    title: "Teaching depth",
    questions: [
      {
        id: "q1",
        prompt: "Which depth level do you prefer?",
        options: [
          { id: "o1", label: "Visual" },
          { id: "o2", label: "Systems" },
        ],
      },
    ],
  };
  assert.equal(
    store.updateRun("conversation-clarify", (run) => ({
      ...run,
      clarificationRequest: request,
    })),
    true
  );
  assert.equal(store.completeRun("conversation-clarify", "conversation-clarify"), true);
  assert.equal(store.getRun("conversation-clarify")?.status, "completed");

  assert.equal(store.clearClarificationRequest("conversation-clarify"), true);
  assert.equal(store.getRun("conversation-clarify")?.clarificationRequest, null);
  assert.equal(store.clearClarificationRequest("conversation-clarify"), false);

  assert.equal(
    store.enqueueMessage(
      "conversation-clarify",
      queued("clarify-answer", "Here are my answers to your clarifying questions:")
    ),
    "queued"
  );
  assert.equal(store.settleRun("conversation-clarify"), true);
  assert.equal(
    store.takeNextCompletedMessage("conversation-clarify")?.text,
    "Here are my answers to your clarifying questions:"
  );
});

test("resumeActiveChatRun surfaces permission prompts, formats clarifications, and clears timer on early fetch error", async () => {
  const storage = new Map<string, string>();
  const previousWindow = (globalThis as Record<string, unknown>).window;
  const cursors: string[] = [];
  (globalThis as Record<string, unknown>).window = {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
        if (key.startsWith("sara:active-stream:")) {
          cursors.push((JSON.parse(value) as { lastEventId: string }).lastEventId);
        }
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
    },
  };

  const convId = "conv-resume-perm";
  const storageKey = `sara:active-stream:${convId}`;
  chatRunStore.setIdentity(null);
  chatConversationStore.setConversations([
    {
      id: convId,
      title: "Resume Test",
      model: "gemini-3.5-flash-lite",
      messages: [
        { id: "m1", role: "user", content: "Run check", timestamp: "2026-12-08T00:00:00Z" },
      ],
    },
  ]);
  chatConversationStore.setActiveConversationId(convId);

  try {
    // Case 1: Early fetch rejection clears timeout and keeps pointer without throwing.
    storage.set(
      storageKey,
      JSON.stringify({
        runId: "run-perm-1",
        steerToken: "tok-1",
        lastEventId: "0",
        conversationId: convId,
        startedAt: Date.now(),
      })
    );
    const failedOk = await resumeActiveChatRun({
      conversationId: convId,
      user: null,
      model: "gemini-3.5-flash-lite",
      fetcher: async () => {
        throw new Error("Network down");
      },
    });
    assert.equal(failedOk, false);
    assert.equal(chatRunStore.getRun(convId), undefined);

    // Case 2: Resumed stream surfaces permission prompt before text delta and formats clarification cleanly.
    let sawPermissionDuringStream = false;
    const sseBody = [
      'id: 1\nevent: progress\ndata: {"type":"permission","id":"perm-1","title":"Write file","actionKind":"workspace_write","target":"notes.md","summary":"Create notes.md"}\n\n',
      'id: 2\nevent: progress\ndata: {"type":"clarification","title":"Depth preference","questions":[{"id":"q1","prompt":"Which depth?","options":[{"id":"o1","label":"Overview"},{"id":"o2","label":"Deep"}]}]}\n\n',
      'id: 3\nevent: done\ndata: {"content":""}\n\n',
    ].join("");
    const encoder = new TextEncoder();
    const unsubscribe = chatRunStore.subscribe(() => {
      const live = chatRunStore.getRun(convId);
      if (live?.permissionRequest?.id === "perm-1" && live.isResponding) {
        sawPermissionDuringStream = true;
      }
    });
    try {
      const resumedOk = await resumeActiveChatRun({
        conversationId: convId,
        user: null,
        model: "gemini-3.5-flash-lite",
        fetcher: async () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(encoder.encode(sseBody));
                controller.close();
              },
            }),
            { status: 200, headers: { "Content-Type": "text/event-stream" } }
          ),
      });
      assert.equal(resumedOk, true);
      assert.equal(sawPermissionDuringStream, true);
      const settled = chatRunStore.getRun(convId);
      assert.equal(settled?.status, "completed");
      assert.equal(settled?.streamSettled, true);
      assert.equal(settled?.clarificationRequest?.title, "Depth preference");
      const conv = chatConversationStore.getSnapshot().conversations.find((c) => c.id === convId);
      const lastMsg = conv?.messages.at(-1);
      assert.ok(lastMsg?.content.includes("**Depth preference**"));
      assert.ok(lastMsg?.content.includes("Which depth?"));
      assert.equal(storage.has(storageKey), false);
    } finally {
      unsubscribe();
    }
  } finally {
    chatRunStore.setIdentity(null);
    if (previousWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = previousWindow;
    }
  }
});

test("setSaveMessageWarning accepts stopped runs so cancel warnings are preserved", () => {
  const store = new ChatRunStore();
  start(store, "conversation-stop-warn");
  assert.equal(store.stopRun("conversation-stop-warn"), true);
  assert.equal(
    store.setSaveMessageWarning("conversation-stop-warn", "Stop not confirmed by server."),
    true
  );
  assert.equal(
    store.getRun("conversation-stop-warn")?.saveMessageWarning,
    "Stop not confirmed by server."
  );
});

test("resumeActiveChatRun settles as stopped and clears pointer when user stops", async () => {
  const storage = new Map<string, string>();
  const previousWindow = (globalThis as Record<string, unknown>).window;
  const cursors: string[] = [];
  (globalThis as Record<string, unknown>).window = {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
        if (key.startsWith("sara:active-stream:")) {
          cursors.push((JSON.parse(value) as { lastEventId: string }).lastEventId);
        }
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
    },
  };

  const convId = "conv-resume-stop";
  const storageKey = `sara:active-stream:${convId}`;
  chatRunStore.setIdentity(null);
  chatConversationStore.setConversations([
    {
      id: convId,
      title: "Resume Stop Test",
      model: "gemini-3.5-flash-lite",
      messages: [
        { id: "m1", role: "user", content: "Run check", timestamp: "2026-12-08T00:00:00Z" },
      ],
    },
  ]);
  chatConversationStore.setActiveConversationId(convId);

  try {
    storage.set(
      storageKey,
      JSON.stringify({
        runId: "run-stop-1",
        steerToken: "tok-stop-1",
        lastEventId: "0",
        conversationId: convId,
        startedAt: Date.now(),
      })
    );
    const encoder = new TextEncoder();
    const resumedOk = await resumeActiveChatRun({
      conversationId: convId,
      user: null,
      model: "gemini-3.5-flash-lite",
      fetcher: async (_url, init) =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                encoder.encode('id: 1\nevent: token\ndata: {"delta":"Partial"}\n\n')
              );
              init?.signal?.addEventListener(
                "abort",
                () => {
                  controller.error(new DOMException("Aborted", "AbortError"));
                },
                { once: true }
              );
              setTimeout(() => chatRunStore.stopRun(convId), 10);
            },
          }),
          { status: 200, headers: { "Content-Type": "text/event-stream" } }
        ),
    });

    assert.equal(resumedOk, false);
    const run = chatRunStore.getRun(convId);
    assert.equal(run?.status, "stopped");
    assert.equal(run?.streamSettled, true);
    assert.equal(storage.has(storageKey), false);
    const conv = chatConversationStore.getSnapshot().conversations.find((c) => c.id === convId);
    const lastMsg = conv?.messages.at(-1);
    assert.equal(lastMsg?.generationStatus, "stopped");
    assert.equal(lastMsg?.isStreaming, false);
    assert.equal(lastMsg?.content, "Partial");
  } finally {
    chatRunStore.setIdentity(null);
    if (previousWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = previousWindow;
    }
  }
});

test("resumeActiveChatRun rehydrates swarm progress so post-cursor updates render before done", async () => {
  const storage = new Map<string, string>();
  const previousWindow = (globalThis as Record<string, unknown>).window;
  const cursors: string[] = [];
  (globalThis as Record<string, unknown>).window = {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
        if (key.startsWith("sara:active-stream:")) {
          cursors.push((JSON.parse(value) as { lastEventId: string }).lastEventId);
        }
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
    },
  };
  const convId = "conv-resume-swarm";
  const storageKey = `sara:active-stream:${convId}`;
  chatRunStore.setIdentity(null);
  chatConversationStore.setConversations([
    {
      id: convId,
      title: "Swarm resume",
      model: "gemini-3.5-flash-lite",
      messages: [{ id: "u1", role: "user", content: "Audit", timestamp: "2026-12-13T00:00:00Z" }],
    },
  ]);
  chatConversationStore.setActiveConversationId(convId);
  // The tab disconnected right after swarm_started (id 1) and a permission prompt (id 2).
  storage.set(
    storageKey,
    JSON.stringify({
      runId: "run-swarm-1",
      steerToken: "tok-swarm",
      lastEventId: "2",
      conversationId: convId,
      startedAt: Date.now(),
    })
  );

  const frame = (id: number, event: string, data: unknown) =>
    `id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  const agent = {
    id: "auditor",
    name: "Auditor",
    role: "Security",
    objective: "Audit auth",
  };
  const encoder = new TextEncoder();
  let push: (chunk: string) => void = () => undefined;
  let close: () => void = () => undefined;
  let requestHeaders: Headers | undefined;
  let renderedBeforeDone = false;
  let sawPermission = false;
  const unsubscribe = chatRunStore.subscribe(() => {
    const raw = storage.get(storageKey);
    if (raw) cursors.push((JSON.parse(raw) as { lastEventId: string }).lastEventId);
    const live = chatRunStore.getRun(convId);
    if (live?.permissionRequest) sawPermission = true;
    const progress = live?.thinkingProgress;
    if (
      progress?.mode === "swarm" &&
      progress.swarm.agents[0]?.status === "running" &&
      progress.swarm.toolEvents.some((event) => event.id === "tool-1")
    ) {
      renderedBeforeDone = true;
    }
  });

  try {
    const resumed = resumeActiveChatRun({
      conversationId: convId,
      user: null,
      model: "gemini-3.5-flash-lite",
      fetcher: async (_url, init) => {
        requestHeaders = new Headers(init?.headers);
        return new Response(
          new ReadableStream({
            start(controller) {
              push = (chunk) => controller.enqueue(encoder.encode(chunk));
              close = () => controller.close();
              // Rehydrated progress at or before the cursor.
              push(
                frame(1, "progress", {
                  type: "swarm_started",
                  swarmId: "swarm-r",
                  goal: "Audit auth",
                  agents: [{ ...agent, status: "queued" }],
                  toolsAvailable: true,
                })
              );
              push(
                frame(2, "progress", {
                  type: "permission",
                  id: "perm-old",
                  title: "Write file",
                  actionKind: "workspace_write",
                  target: "notes.md",
                  summary: "Create notes.md",
                })
              );
              // Live events after the cursor.
              push(
                frame(3, "progress", {
                  type: "swarm_agent_update",
                  swarmId: "swarm-r",
                  agent: { ...agent, status: "running" },
                })
              );
              push(
                frame(4, "progress", {
                  type: "swarm_tool_update",
                  swarmId: "swarm-r",
                  toolEvent: {
                    id: "tool-1",
                    agentId: "auditor",
                    toolName: "Search",
                    status: "running",
                    summary: "Searching auth guards.",
                  },
                })
              );
            },
          }),
          { status: 200, headers: { "Content-Type": "text/event-stream" } }
        );
      },
    });

    const until = Date.now() + 2_000;
    while (!renderedBeforeDone && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(renderedBeforeDone, true);
    push(frame(5, "done", { content: "Audit complete." }));
    close();
    assert.equal(await resumed, true);

    assert.equal(requestHeaders?.get("X-Rehydrate-Progress"), "1");
    assert.equal(requestHeaders?.get("Last-Event-ID"), "2");
    assert.equal(sawPermission, false);
    assert.ok(cursors.every((cursor) => Number(cursor) >= 2));
    assert.ok(cursors.includes("4"));
  } finally {
    unsubscribe();
    chatRunStore.setIdentity(null);
    if (previousWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = previousWindow;
    }
  }
});

function installSessionStorage() {
  const storage = new Map<string, string>();
  const previousWindow = (globalThis as Record<string, unknown>).window;
  const cursors: string[] = [];
  (globalThis as Record<string, unknown>).window = {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
        if (key.startsWith("sara:active-stream:")) {
          cursors.push((JSON.parse(value) as { lastEventId: string }).lastEventId);
        }
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
    },
  };
  return {
    storage,
    restore: () => {
      if (previousWindow === undefined) delete (globalThis as Record<string, unknown>).window;
      else (globalThis as Record<string, unknown>).window = previousWindow;
    },
  };
}

function sseResponse(frames: string[]) {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const frame of frames) controller.enqueue(encoder.encode(frame));
        controller.close();
      },
    }),
    { status: 200, headers: { "Content-Type": "text/event-stream" } }
  );
}

const resumedSwarmFrames = [
  `id: 1\nevent: progress\ndata: ${JSON.stringify({
    type: "swarm_started",
    swarmId: "swarm-save",
    goal: "Audit",
    agents: [
      { id: "auditor", name: "Auditor", role: "Security", objective: "Audit", status: "running" },
    ],
  })}\n\n`,
  `id: 2\nevent: token\ndata: ${JSON.stringify({ delta: "Partial" })}\n\n`,
  `id: 3\nevent: done\ndata: ${JSON.stringify({
    content: "Final audited answer.",
    sources: [{ title: "Auth guide", url: "https://example.com/auth", snippet: "Guards." }],
  })}\n\n`,
];

test("a resumed reply is saved with sources and swarm state under its run ID before the pointer clears", async () => {
  const { storage, restore } = installSessionStorage();
  const convId = "conv-resume-save";
  const storageKey = `sara:active-stream:${convId}`;
  chatRunStore.setIdentity("user-a");
  chatConversationStore.setConversations([
    {
      id: convId,
      title: "Save",
      model: "gemini-3.5-flash-lite",
      messages: [{ id: "u1", role: "user", content: "Audit", timestamp: "2026-12-13T00:00:00Z" }],
    },
  ]);
  chatConversationStore.setActiveConversationId(convId);
  storage.set(
    storageKey,
    JSON.stringify({
      runId: "run-save-1",
      steerToken: "tok",
      lastEventId: "0",
      conversationId: convId,
      startedAt: Date.now(),
    })
  );
  const saves: Array<Record<string, unknown>> = [];
  let pointerAtSave: string | undefined;
  try {
    const ok = await resumeActiveChatRun({
      conversationId: convId,
      user: { uid: "user-a" },
      model: "gemini-3.5-flash-lite",
      getAccessToken: async () => "tok-a",
      fetcher: async (url, init) => {
        if (String(url).endsWith("/messages")) {
          pointerAtSave = storage.get(storageKey);
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          saves.push(body);
          return new Response(JSON.stringify({ message: { id: body["id"], sequence: 1 } }), {
            status: 201,
          });
        }
        return sseResponse(resumedSwarmFrames);
      },
    });
    assert.equal(ok, true);
    assert.equal(saves.length, 1);
    assert.ok(pointerAtSave, "pointer must survive until the save finishes");
    assert.equal(storage.has(storageKey), false);

    const body = saves[0]!;
    assert.equal(body["id"], assistantMessageIdForRun("run-save-1"));
    assert.equal(body["content"], "Final audited answer.");
    const metadata = body["metadata"] as Record<string, unknown>;
    assert.deepEqual(metadata["sources"], [
      { title: "Auth guide", url: "https://example.com/auth", snippet: "Guards." },
    ]);
    assert.equal((metadata["swarmState"] as { swarmId?: string })?.swarmId, "swarm-save");

    // A second reload loads the stored message; answer, sources and swarm survive.
    const reloaded = mapStoredConversationToChatConversation(
      {
        id: convId,
        title: "Save",
        model: "gemini-3.5-flash-lite",
        messages: [
          {
            id: String(body["id"]),
            role: "assistant",
            content: String(body["content"]),
            metadata,
            createdAt: Date.now(),
            sequence: 1,
          },
        ],
      },
      (model) => model as never
    );
    const message = reloaded.messages[0]!;
    assert.equal(message.content, "Final audited answer.");
    assert.equal(message.sources?.[0]?.title, "Auth guide");
    assert.equal(message.swarmState?.agents[0]?.name, "Auditor");
    const local = chatConversationStore
      .getSnapshot()
      .conversations.find((conv) => conv.id === convId)
      ?.messages.at(-1);
    assert.equal(local?.id, assistantMessageIdForRun("run-save-1"));
    assert.equal(local?.sources?.[0]?.url, "https://example.com/auth");
  } finally {
    chatRunStore.setIdentity(null);
    restore();
  }
});

test("a failed resumed save warns, keeps a pointer before done, and the next reload saves once", async () => {
  const { storage, restore } = installSessionStorage();
  const convId = "conv-resume-save-fail";
  const storageKey = `sara:active-stream:${convId}`;
  const resetConversation = () =>
    chatConversationStore.setConversations([
      {
        id: convId,
        title: "Save",
        model: "gemini-3.5-flash-lite",
        messages: [{ id: "u1", role: "user", content: "Audit", timestamp: "2026-12-13T00:00:00Z" }],
      },
    ]);
  chatRunStore.setIdentity("user-a");
  resetConversation();
  chatConversationStore.setActiveConversationId(convId);
  storage.set(
    storageKey,
    JSON.stringify({
      runId: "run-save-2",
      steerToken: "tok",
      lastEventId: "0",
      conversationId: convId,
      startedAt: Date.now(),
    })
  );
  const saveIds: unknown[] = [];
  const cursorsRequested: Array<string | null> = [];
  let failSave = true;
  const fetcher: typeof fetch = async (url, init) => {
    if (String(url).endsWith("/messages")) {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      saveIds.push(body["id"]);
      if (failSave) return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ message: { id: body["id"], sequence: 1 } }), {
        status: 201,
      });
    }
    const cursor = new Headers(init?.headers).get("Last-Event-ID");
    cursorsRequested.push(cursor);
    return sseResponse(
      resumedSwarmFrames.filter((frame) => Number(/^id: (\d+)/.exec(frame)?.[1]) > Number(cursor))
    );
  };
  try {
    assert.equal(
      await resumeActiveChatRun({
        conversationId: convId,
        user: { uid: "user-a" },
        model: "gemini-3.5-flash-lite",
        getAccessToken: async () => "tok-a",
        fetcher,
      }),
      true
    );
    assert.match(chatRunStore.getRun(convId)?.saveMessageWarning ?? "", /could not be saved/);
    const kept = JSON.parse(storage.get(storageKey) ?? "null") as { lastEventId: string } | null;
    assert.equal(kept?.lastEventId, "2");

    // Reload: history has no reply yet, so the resume replays `done` and retries.
    failSave = false;
    resetConversation();
    assert.equal(
      await resumeActiveChatRun({
        conversationId: convId,
        user: { uid: "user-a" },
        model: "gemini-3.5-flash-lite",
        getAccessToken: async () => "tok-a",
        fetcher,
      }),
      true
    );
    assert.deepEqual(cursorsRequested, ["0", "2"]);
    assert.deepEqual(saveIds, [
      assistantMessageIdForRun("run-save-2"),
      assistantMessageIdForRun("run-save-2"),
    ]);
    assert.equal(storage.has(storageKey), false);
    const local = chatConversationStore
      .getSnapshot()
      .conversations.find((conv) => conv.id === convId)
      ?.messages.at(-1);
    assert.equal(local?.content, "Final audited answer.");
  } finally {
    chatRunStore.setIdentity(null);
    restore();
  }
});

function heldResume(convId: string, runId: string) {
  const encoder = new TextEncoder();
  let push: (frame: string) => void = () => undefined;
  let finish: () => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  let opened: () => void = () => undefined;
  let failed = false;
  const ready = new Promise<void>((resolve) => {
    opened = resolve;
  });
  const fetcher: typeof fetch = async (_url, init) => {
    if (failed) {
      return new Response(null, { status: 503 });
    }
    return new Response(
      new ReadableStream({
        start(controller) {
          push = (frame) => controller.enqueue(encoder.encode(frame));
          finish = () => controller.close();
          fail = (error) => {
            failed = true;
            controller.error(error);
          };
          init?.signal?.addEventListener("abort", () =>
            controller.error(new DOMException("Aborted", "AbortError"))
          );
          opened();
        },
      }),
      { status: 200, headers: { "Content-Type": "text/event-stream" } }
    );
  };
  return {
    fetcher,
    ready,
    push: (frame: string) => push(frame),
    finish: () => finish(),
    fail: (error: Error) => fail(error),
    pointer: JSON.stringify({
      runId,
      steerToken: "tok",
      lastEventId: "0",
      conversationId: convId,
      startedAt: Date.now(),
    }),
  };
}

async function withQueuedResume(
  name: string,
  body: (ctx: {
    convId: string;
    stream: ReturnType<typeof heldResume>;
    resume: (withContext?: boolean) => Promise<boolean>;
    enqueue: (text: string) => string;
    dispatched: string[];
  }) => Promise<void>
) {
  const { storage, restore } = installSessionStorage();
  const convId = `conv-queue-${name}`;
  const stream = heldResume(convId, `run-queue-${name}`);
  storage.set(`sara:active-stream:${convId}`, stream.pointer);
  chatRunStore.setIdentity(null);
  chatConversationStore.setConversations([
    {
      id: convId,
      title: "Queue",
      model: "gemini-3.5-flash-lite",
      messages: [{ id: "u1", role: "user", content: "First", timestamp: "2026-12-13T00:00:00Z" }],
    },
  ]);
  chatConversationStore.setActiveConversationId(convId);
  const dispatched: string[] = [];
  const originalExecute = chatRunStore.executeRun.bind(chatRunStore);
  chatRunStore.executeRun = async (request) => {
    dispatched.push(request.text);
  };
  const context = {
    activeConversation: null,
    activeConversationId: convId,
    conversations: [],
    docTitle: "",
    enabledSkills: [],
    isTemporaryChat: false,
    temporaryMessages: [],
    temporaryRunKey: "temp",
    user: null,
    chapters: [],
    sandboxPolicy: "ask",
  } as unknown as Parameters<typeof createQueuedRunRequest>[0];
  try {
    await body({
      convId,
      stream,
      dispatched,
      resume: (withContext = true) =>
        resumeActiveChatRun({
          conversationId: convId,
          user: null,
          model: "gemini-3.5-flash-lite",
          fetcher: stream.fetcher,
          ...(withContext ? { getExecutionContext: () => context } : {}),
        }),
      enqueue: (text) => {
        const id = `queued-${text}`;
        assert.equal(
          chatRunStore.enqueueMessage(convId, {
            id,
            text,
            model: "gemini-3.5-flash-lite",
            attachments: [],
          }),
          "queued"
        );
        return id;
      },
    });
  } finally {
    chatRunStore.executeRun = originalExecute;
    chatRunStore.setIdentity(null);
    restore();
  }
}

const doneFrame = `id: 9\nevent: done\ndata: ${JSON.stringify({ content: "Done." })}\n\n`;

test("a follow-up queued during a resumed run dispatches exactly once when it completes", async () => {
  await withQueuedResume("ordinary", async ({ stream, resume, enqueue, dispatched, convId }) => {
    const resumed = resume();
    await stream.ready;
    enqueue("Next question");
    stream.push(doneFrame);
    stream.finish();
    assert.equal(await resumed, true);
    assert.deepEqual(dispatched, ["Next question"]);
    assert.deepEqual(chatRunStore.getRun(convId)?.queuedMessages, []);
  });
});

test("Send now during a resumed run stops it and dispatches the message exactly once", async () => {
  await withQueuedResume("send-now", async ({ stream, resume, enqueue, dispatched, convId }) => {
    const resumed = resume();
    await stream.ready;
    const id = enqueue("Urgent change");
    const result = chatRunStore.requestSendNow(convId, id);
    assert.deepEqual(result, { ok: true, dispatch: null, waitingForSettlement: true });
    assert.equal(await resumed, false);
    assert.deepEqual(dispatched, ["Urgent change"]);
    assert.equal(chatRunStore.getRun(convId)?.pendingDispatch, null);
  });
});

test("a failed resume keeps queued follow-ups until the user retries them", async () => {
  await withQueuedResume("retry", async ({ stream, resume, enqueue, dispatched, convId }) => {
    const resumed = resume();
    await stream.ready;
    const id = enqueue("After the error");
    stream.fail(new Error("Network dropped"));
    assert.equal(await resumed, false);
    assert.deepEqual(dispatched, []);
    assert.equal(chatRunStore.getRun(convId)?.queuedMessages[0]?.id, id);
    // Retrying the retained message sends it once.
    const retry = chatRunStore.requestSendNow(convId, id);
    assert.equal(retry.ok && retry.dispatch?.text, "After the error");
    assert.deepEqual(chatRunStore.getRun(convId)?.queuedMessages, []);
  });
});

test("without page context a resumed run restores the queued follow-up as a draft", async () => {
  await withQueuedResume("draft", async ({ stream, resume, enqueue, dispatched }) => {
    const resumed = resume(false);
    await stream.ready;
    enqueue("Keep this draft");
    stream.push(doneFrame);
    stream.finish();
    assert.equal(await resumed, true);
    assert.deepEqual(dispatched, []);
    const action = chatRunUiStore.getSnapshot();
    assert.equal(action?.type, "restore_composer");
    assert.equal(action?.type === "restore_composer" ? action.prompt : null, "Keep this draft");
  });
});

test("ChatRunStore prunes oldest settled runs beyond MAX_SETTLED_RUNS and cleans aliases", () => {
  const store = new ChatRunStore();
  store.setIdentity("user-prune");
  const total = MAX_SETTLED_RUNS + 5;
  for (let i = 0; i < total; i += 1) {
    const draftKey = `draft-${i}`;
    const convId = `conv-${i}`;
    assert.equal(store.startRun({ runKey: draftKey, ownerUserId: "user-prune" }).ok, true);
    assert.equal(store.promoteDraft(draftKey, convId), true);
    assert.equal(store.completeRun(convId, convId), true);
    assert.equal(store.settleRun(convId), true);
  }
  assert.equal(store.getSnapshot().length, MAX_SETTLED_RUNS);
  // Oldest 5 runs and their draft aliases should be evicted
  for (let i = 0; i < 5; i += 1) {
    assert.equal(store.getRun(`conv-${i}`), undefined);
    assert.equal(store.getRun(`draft-${i}`), undefined);
  }
  // Newest MAX_SETTLED_RUNS runs and aliases remain accessible
  assert.ok(store.getRun(`conv-${total - 1}`));
  assert.ok(store.getRun(`draft-${total - 1}`));
});

test("appendContent updates streamingContent without notifying structural subscribers or chatConversationStore", () => {
  const store = new ChatRunStore();
  store.setIdentity("user-stream");
  assert.equal(store.startRun({ runKey: "conv-stream", ownerUserId: "user-stream" }).ok, true);
  const initialSnapshot = store.getSnapshot();
  let structuralUpdates = 0;
  let contentUpdates = 0;
  let conversationUpdates = 0;
  const unsubStructural = store.subscribe(() => {
    structuralUpdates += 1;
  });
  const unsubContent = store.subscribeContent(() => {
    contentUpdates += 1;
  });
  const unsubConversation = chatConversationStore.subscribe(() => {
    conversationUpdates += 1;
  });
  try {
    assert.equal(store.appendContent("conv-stream", "Hello "), true);
    assert.equal(store.appendContent("conv-stream", "world"), true);
    assert.equal(store.getStreamingContent("conv-stream"), "Hello world");
    assert.equal(store.getRun("conv-stream")?.streamingContent, "Hello world");
    assert.equal(store.getSnapshot(), initialSnapshot);
    assert.equal(structuralUpdates, 0);
    assert.equal(contentUpdates, 2);
    assert.equal(conversationUpdates, 0);
  } finally {
    unsubStructural();
    unsubContent();
    unsubConversation();
  }
});

test("resumeActiveChatRun ignores runs explicitly stopped by the user and clears the pointer", async () => {
  const convId = "conv-stop-tombstone";
  const runId = "run-stop-tombstone-1";
  const storageMap = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    sessionStorage: {
      getItem: (key: string) => storageMap.get(key) ?? null,
      setItem: (key: string, value: string) => storageMap.set(key, value),
      removeItem: (key: string) => storageMap.delete(key),
    },
  };
  let fetchCalled = false;
  try {
    storageMap.set(
      `sara:active-stream:${convId}`,
      JSON.stringify({
        runId,
        steerToken: "tok-1",
        lastEventId: "3",
        conversationId: convId,
        startedAt: Date.now(),
      })
    );
    markRunStoppedByUser(runId);
    const resumed = await resumeActiveChatRun({
      conversationId: convId,
      user: { uid: "user-stop" },
      model: "gemini-2.5-flash",
      fetcher: async () => {
        fetchCalled = true;
        return new Response("", { status: 200 });
      },
      getAccessToken: async () => "token",
    });
    assert.equal(resumed, false);
    assert.equal(fetchCalled, false);
    assert.equal(storageMap.has(`sara:active-stream:${convId}`), false);
    clearResumableChatRun(convId);
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test("a growing thought updates the answer without announcing a change to the whole run", () => {
  const store = new ChatRunStore();
  start(store, "conversation-thought");
  const withThought = (text: string, status: "active" | "completed" = "active") => ({
    mode: "status" as const,
    summary: "Preparing your response",
    activities: [{ id: "t", kind: "thought" as const, summary: "Thinking", status, text }],
  });
  let runUpdates = 0;
  let contentUpdates = 0;
  store.subscribe(() => (runUpdates += 1));
  store.subscribeContent(() => (contentUpdates += 1));

  store.updateProgress("conversation-thought", withThought("Compare"));
  assert.deepEqual([runUpdates, contentUpdates], [1, 1]);
  store.updateProgress("conversation-thought", withThought("Compare both."));
  assert.deepEqual([runUpdates, contentUpdates], [1, 2]);
  assert.equal(store.getStreamingActivities("conversation-thought")?.[0]?.text, "Compare both.");
  store.updateProgress("conversation-thought", withThought("Compare both.", "completed"));
  assert.deepEqual([runUpdates, contentUpdates], [2, 3]);
});
