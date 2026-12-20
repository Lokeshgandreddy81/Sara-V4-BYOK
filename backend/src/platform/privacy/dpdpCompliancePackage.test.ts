import test from "node:test";
import assert from "node:assert/strict";
import {
  DPDP_SUPPORTED_LANGUAGES,
  DpdpGrievanceTracker,
  DpdpNomineeRegistry,
  evaluatePreErasureWarning,
  getDpdpRule3Notice,
} from "./dpdpCompliancePackage.js";

test("DPDP Rule 3 notice covers English plus all 22 Eighth Schedule languages with RTL metadata", () => {
  const en = getDpdpRule3Notice("en");
  assert.equal(en.eighthScheduleCount, 22);
  assert.equal(en.supportedLanguageCount, 23);
  assert.equal(en.language.dir, "ltr");

  // Verify all 3 RTL Eighth Schedule languages
  for (const rtlCode of ["ur", "sd", "ks"]) {
    const notice = getDpdpRule3Notice(rtlCode);
    assert.equal(notice.language.code, rtlCode);
    assert.equal(notice.language.dir, "rtl");
    assert.equal(notice.language.eighthSchedule, true);
  }

  // Verify regional locale tags (e.g. te-IN, hi_IN) resolve cleanly
  assert.equal(getDpdpRule3Notice("te-IN").language.code, "te");
  assert.equal(getDpdpRule3Notice("hi_IN").language.code, "hi");
  assert.equal(getDpdpRule3Notice("unknown-xx").language.code, "en");

  // Every language entry has non-empty notice copy
  for (const lang of DPDP_SUPPORTED_LANGUAGES) {
    assert.ok(lang.noticeHeadline.length > 5);
    assert.ok(lang.noticeSummary.length > 20);
  }
});

test("DpdpNomineeRegistry stores, updates, and revokes Rule 14 nominees", () => {
  const registry = new DpdpNomineeRegistry();
  assert.equal(registry.getNominee("user_1"), null);

  const saved = registry.setNominee("user_1", {
    nomineeName: "Ananya Rao",
    relationship: "Spouse",
    contactEmail: "ANANYA@EXAMPLE.ORG",
    contactPhone: "+91-9876543210",
  });
  assert.equal(saved.nomineeName, "Ananya Rao");
  assert.equal(saved.contactEmail, "ananya@example.org");
  assert.equal(registry.getNominee("user_1")?.relationship, "Spouse");

  assert.equal(registry.revokeNominee("user_1"), true);
  assert.equal(registry.getNominee("user_1"), null);
});

test("DpdpGrievanceTracker enforces statutory 90-day SLA deadlines", () => {
  const tracker = new DpdpGrievanceTracker();
  const createdAtMs = Date.parse("2026-12-01T00:00:00.000Z");
  const ticket = tracker.createTicket(
    "user_2",
    { category: "erasure", summary: "Confirm deletion of uploaded PDF chunks" },
    createdAtMs
  );

  assert.equal(tracker.listTickets("user_2").length, 1);
  assert.equal(ticket.status, "open");

  const day85 = tracker.evaluateSla(ticket, createdAtMs + 85 * 24 * 60 * 60 * 1_000);
  assert.equal(day85.breached, false);
  assert.equal(day85.approachingDeadline, true);
  assert.equal(day85.daysRemaining, 5);

  const day92 = tracker.evaluateSla(ticket, createdAtMs + 92 * 24 * 60 * 60 * 1_000);
  assert.equal(day92.breached, true);
  assert.equal(day92.daysRemaining, 0);
});

test("evaluatePreErasureWarning triggers mandatory 48-hour warning window before inactivity erasure", () => {
  const lastActiveAtMs = Date.parse("2024-01-01T00:00:00.000Z");
  const retentionDays = 365;
  const erasureAtMs = lastActiveAtMs + retentionDays * 24 * 60 * 60 * 1_000;

  const active = evaluatePreErasureWarning({
    lastActiveAtMs,
    nowMs: erasureAtMs - 72 * 60 * 60 * 1_000,
    retentionDays,
  });
  assert.equal(active.status, "active");
  assert.equal(active.shouldSend48hNotice, false);

  const warn = evaluatePreErasureWarning({
    lastActiveAtMs,
    nowMs: erasureAtMs - 24 * 60 * 60 * 1_000,
    retentionDays,
  });
  assert.equal(warn.status, "warning_window_48h");
  assert.equal(warn.shouldSend48hNotice, true);
  assert.equal(warn.hoursUntilErasure, 24);

  const due = evaluatePreErasureWarning({
    lastActiveAtMs,
    nowMs: erasureAtMs + 60_000,
    retentionDays,
  });
  assert.equal(due.status, "erasure_due");
  assert.equal(due.shouldSend48hNotice, false);
});
