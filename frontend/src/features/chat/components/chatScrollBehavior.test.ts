import assert from "node:assert/strict";
import test from "node:test";
import {
  applyManualScrollFollow,
  isNearLatest,
  nextFollowScrollTop,
  preserveScrollAnchor,
  rearmFollowForNewUserTurn,
} from "./chatScrollBehavior.js";

test("chat follows the latest content only within its existing near-bottom threshold", () => {
  assert.equal(isNearLatest({ scrollHeight: 1000, scrollTop: 800, clientHeight: 200 }), true);
  assert.equal(isNearLatest({ scrollHeight: 1000, scrollTop: 689, clientHeight: 200 }), true);
  assert.equal(isNearLatest({ scrollHeight: 1000, scrollTop: 688, clientHeight: 200 }), false);
});

test("a new user turn re-arms follow after the learner scrolled up", () => {
  const optedOut = { shouldFollow: false, observedUserMessageId: "user-1" };
  const rearmed = rearmFollowForNewUserTurn(optedOut, "user-2");

  assert.deepEqual(rearmed, { shouldFollow: true, observedUserMessageId: "user-2" });
});

test("assistant streaming and content resize keep the learner's follow choice", () => {
  const optedOut = { shouldFollow: false, observedUserMessageId: "user-1" };

  assert.equal(rearmFollowForNewUserTurn(optedOut, "user-1"), optedOut);
});

test("manual scrolling opts out on the way up and re-arms at the bottom", () => {
  const following = { shouldFollow: true, observedUserMessageId: "user-1" };
  const atBottom = { scrollHeight: 1000, scrollTop: 800, clientHeight: 200 };
  const above = { ...atBottom, scrollTop: 200 };

  const scrolledUp = applyManualScrollFollow(following, atBottom, above);
  assert.deepEqual(scrolledUp, { shouldFollow: false, observedUserMessageId: "user-1" });
  const returnedToBottom = applyManualScrollFollow(scrolledUp, above, atBottom);
  assert.deepEqual(returnedToBottom, { shouldFollow: true, observedUserMessageId: "user-1" });
});

test("only the reader moving up stops follow, however short the distance", () => {
  const following = { shouldFollow: true };
  const atBottom = { scrollHeight: 1000, scrollTop: 800, clientHeight: 200 };
  const followsAfter = (change: Partial<typeof atBottom>) =>
    applyManualScrollFollow(following, atBottom, { ...atBottom, ...change }).shouldFollow;

  assert.equal(followsAfter({ scrollTop: 790 }), false);
  assert.equal(followsAfter({ scrollTop: 790, scrollHeight: 1050 }), false);
  assert.equal(followsAfter({ scrollHeight: 1500 }), true, "the answer grew");
  assert.equal(followsAfter({ scrollTop: 700, scrollHeight: 900 }), true, "a panel closed");
  assert.equal(followsAfter({ scrollTop: 740, clientHeight: 260 }), true, "the composer shrank");
});

test("a jump away from the bottom is not undone by its first small movement", () => {
  const stopped = { shouldFollow: false };
  const start = { scrollHeight: 1000, scrollTop: 760, clientHeight: 200 };
  const barelyMoved = { ...start, scrollTop: 759.4 };
  assert.equal(applyManualScrollFollow(stopped, start, barelyMoved).shouldFollow, false);
});

test("manual scrolling compensates when content growth moves the visible anchor", () => {
  const scrollContainer = {
    scrollTop: 500,
    getBoundingClientRect: () => ({ top: 100 }),
  };
  const anchor = {
    element: {
      isConnected: true,
      getBoundingClientRect: () => ({ top: 240 }),
    },
    viewportOffset: 100,
  };

  assert.equal(preserveScrollAnchor(scrollContainer, anchor, 1), 40);
  assert.equal(scrollContainer.scrollTop, 540);
});

test("the line being read returns to its place when the page is zoomed", () => {
  const zoom = 0.85;
  const scrollContainer = { scrollTop: 500, getBoundingClientRect: () => ({ top: 0 }) };
  let contentAbove = 700;
  const top = () => (contentAbove - scrollContainer.scrollTop) * zoom;
  const element = { isConnected: true, getBoundingClientRect: () => ({ top: top() }) };
  const anchor = { element, viewportOffset: top() };

  contentAbove += 300;
  preserveScrollAnchor(scrollContainer, anchor, zoom);
  assert.ok(Math.abs(top() - anchor.viewportOffset) < 0.01, `moved to ${top()}`);
});

test("manual scrolling does not compensate after its visible anchor unmounts", () => {
  const scrollContainer = {
    scrollTop: 500,
    getBoundingClientRect: () => ({ top: 100 }),
  };
  const anchor = {
    element: {
      isConnected: false,
      getBoundingClientRect: () => ({ top: 240 }),
    },
    viewportOffset: 100,
  };

  assert.equal(preserveScrollAnchor(scrollContainer, anchor, 1), 0);
  assert.equal(scrollContainer.scrollTop, 500);
});

test("manual scrolling resolves a replacement anchor after the response rerenders", () => {
  const scrollContainer = {
    scrollTop: 500,
    getBoundingClientRect: () => ({ top: 100 }),
  };
  const replacement = {
    isConnected: true,
    getBoundingClientRect: () => ({ top: 500 }),
  };
  const anchor = {
    element: {
      isConnected: false,
      getBoundingClientRect: () => ({ top: 240 }),
    },
    viewportOffset: 100,
    resolveElement: () => replacement,
  };

  assert.equal(preserveScrollAnchor(scrollContainer, anchor, 1), 300);
  assert.equal(scrollContainer.scrollTop, 800);
});

test("following an answer glides to the bottom and arrives there", () => {
  const metrics = { scrollHeight: 1200, scrollTop: 800, clientHeight: 300 };
  const first = nextFollowScrollTop(metrics, 16);
  assert.ok(first > 800 && first < 840, `jumped from 800 to ${first}`);

  let scrollTop = metrics.scrollTop;
  for (let frame = 0; frame < 60; frame += 1) {
    const next = nextFollowScrollTop({ ...metrics, scrollTop }, 16);
    assert.ok(next >= scrollTop, "following must never scroll back up");
    scrollTop = next;
  }
  assert.equal(scrollTop, 900);
});

test("following closes a gap of more than one screen at once", () => {
  const metrics = { scrollHeight: 5000, scrollTop: 0, clientHeight: 300 };
  assert.equal(nextFollowScrollTop(metrics, 16), 4700);
});
