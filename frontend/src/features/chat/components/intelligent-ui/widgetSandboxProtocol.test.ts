import test from "node:test";
import assert from "node:assert/strict";
import {
  buildWidgetSandboxSrcDoc,
  instrumentWidgetJsLoopGuard,
  isSafeHttpsUrl,
  postProcessWidgetHtml,
  WIDGET_HEIGHT_MAX,
  WIDGET_HEIGHT_MIN,
  WIDGET_SANDBOX_ATTRS,
} from "./widgetSandboxProtocol";

test("never includes allow-same-origin in iframe sandbox attributes", () => {
  assert.ok(WIDGET_SANDBOX_ATTRS.includes("allow-scripts"));
  assert.ok(!WIDGET_SANDBOX_ATTRS.includes("allow-same-origin"));
  assert.ok(!WIDGET_SANDBOX_ATTRS.includes("allow-top-navigation"));
});

test("enforces strict CSP and deletes WebRTC / WebSocket / Beacon exfiltration APIs before guest JS", () => {
  const doc = buildWidgetSandboxSrcDoc({
    nonce: "test-nonce-123",
    scheme: "dark",
    tokens: {
      "--surface-base": "#141414",
      "--text-strong": "#f4f4f5",
    },
    html: '<div id="box">Hello</div>',
    css: "#box { color: var(--text-strong); }",
    js: 'document.getElementById("box").textContent = "Ready";',
  });

  assert.ok(doc.includes("default-src 'none'"));
  assert.ok(doc.includes("connect-src 'none'"));
  assert.ok(doc.includes('"RTCPeerConnection"'));
  assert.ok(doc.includes('"webkitRTCPeerConnection"'));
  assert.ok(doc.includes('"WebSocket"'));
  assert.ok(doc.includes("sendBeacon"));
  assert.ok(doc.includes('<meta name="color-scheme" content="dark">'));
  assert.ok(doc.includes("test-nonce-123"));
  assert.ok(!doc.includes("new Function("), "must not require unsafe-eval via new Function");
  assert.ok(!doc.includes("script-src 'unsafe-eval'"), "must not weaken CSP with unsafe-eval");
  assert.ok(doc.includes('document.getElementById("box").textContent = "Ready";'));
});

test("strips scripts, inline event handlers, and external src attributes from widget HTML", () => {
  const raw =
    '<div onclick="alert(1)">Safe</div><script>alert(2)</script><img src="https://example.com/pixel.png" onerror="alert(3)" /><svg><rect width="10" height="10" /></svg>';
  const cleaned = postProcessWidgetHtml(raw);
  assert.ok(!cleaned.includes("<script"));
  assert.ok(!cleaned.includes("onclick="));
  assert.ok(!cleaned.includes("onerror="));
  assert.ok(!cleaned.includes("https://example.com"));
  assert.ok(cleaned.includes("<svg"));
});

test("instruments loops with a finite iteration guard to prevent main-thread freezes", () => {
  const code = "while (true) { x++; }";
  const guarded = instrumentWidgetJsLoopGuard(code);
  assert.ok(guarded.includes("__saraLoopGuard"));
  assert.ok(guarded.includes("iteration budget"));
});

test("allows only https:// URLs in ui/openLink and rejects javascript:, data:, and http:", () => {
  assert.equal(isSafeHttpsUrl("https://example.com/docs"), true);
  assert.equal(isSafeHttpsUrl("http://example.com/docs"), false);
  assert.equal(isSafeHttpsUrl("javascript:void(0)"), false);
  assert.equal(isSafeHttpsUrl("data:text/html,hello"), false);
  assert.equal(isSafeHttpsUrl("about:blank"), false);
});

test("exports sensible inline height clamp bounds", () => {
  assert.equal(WIDGET_HEIGHT_MIN, 120);
  assert.equal(WIDGET_HEIGHT_MAX, 1600);
});
