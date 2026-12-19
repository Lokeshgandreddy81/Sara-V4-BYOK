import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { callbackError, safeInternalPath } from "./authCallback.ts";

describe("authCallback deterministic OAuth fixture checks", () => {
  describe("safeInternalPath", () => {
    it("defaults to /chat when next is missing or empty", () => {
      assert.equal(safeInternalPath(null), "/chat");
      assert.equal(safeInternalPath(""), "/chat");
    });

    it("allows valid internal app paths", () => {
      assert.equal(safeInternalPath("/projects"), "/projects");
      assert.equal(safeInternalPath("/chat?view=scheduled"), "/chat?view=scheduled");
    });

    it("blocks open-redirect attempts", () => {
      assert.equal(safeInternalPath("https://evil.example/phish"), "/chat");
      assert.equal(safeInternalPath("//evil.example/phish"), "/chat");
      assert.equal(safeInternalPath("/\\evil.example"), "/chat");
    });
  });

  describe("callbackError", () => {
    it("returns null on clean OAuth callback", () => {
      assert.equal(callbackError("?code=abc123&next=/projects", ""), null);
      assert.equal(callbackError("", "#access_token=tok&token_type=bearer"), null);
    });

    it("handles access_denied and otp_expired in search or hash", () => {
      assert.match(callbackError("?error=access_denied", "") ?? "", /canceled or expired/i);
      assert.match(callbackError("", "#error_code=otp_expired") ?? "", /canceled or expired/i);
    });

    it("handles flow_state_expired and flow_state_not_found", () => {
      assert.match(
        callbackError("?error_code=flow_state_expired", "") ?? "",
        /could not be completed in this browser/i
      );
      assert.match(
        callbackError("", "#error=flow_state_not_found") ?? "",
        /could not be completed in this browser/i
      );
    });

    it("handles generic provider error_description without leaking raw error details", () => {
      assert.equal(
        callbackError("?error_description=Server+error", ""),
        "We couldn’t complete Google sign-in. Please try again."
      );
    });
  });
});
