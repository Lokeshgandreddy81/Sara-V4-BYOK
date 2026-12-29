import { Router } from "express";
import { z } from "zod";
import { getPrivacyLedger } from "./privacyLedgerRepository.js";
import { deleteAllUserFiles } from "../storage/supabaseStorage.js";
import { eraseUserData, readUserData } from "./userData.js";
import {
  DPDP_SUPPORTED_LANGUAGES,
  defaultGrievanceTracker,
  getDpdpRule3Notice,
  persistentGrievanceStore,
  persistentNomineeStore,
} from "./dpdpCompliancePackage.js";

const RecordConsentBodySchema = z.object({
  purpose: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9_.-]+$/i, "Purpose must be alphanumeric with _ . or -"),
  policyVersion: z.string().trim().min(1).max(64),
  status: z.enum(["granted", "withdrawn"]),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const AgeAttestationBodySchema = z.object({
  isAdult: z.boolean(),
  policyVersion: z.string().trim().min(1).max(64).default("dpdp-2026-12"),
});

const ErasureBodySchema = z.object({
  confirm: z.literal("DELETE_MY_DATA"),
  reason: z.string().trim().max(240).optional(),
});

const NomineeBodySchema = z.object({
  nomineeName: z.string().trim().min(2).max(120),
  relationship: z.string().trim().min(2).max(60),
  contactEmail: z.string().trim().email().max(160),
  contactPhone: z.string().trim().min(7).max(24).optional(),
});

const GrievanceBodySchema = z.object({
  category: z.enum(["consent", "erasure", "access", "breach", "nominee", "other"]),
  summary: z.string().trim().min(8).max(1000),
});

export const privacyRouter = Router();

privacyRouter.get("/consent", async (req, res, next) => {
  try {
    const userId = req.principal?.uid;
    if (!userId) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const consents = await getPrivacyLedger().listConsents(userId);
    res.json({ consents });
  } catch (error) {
    next(error);
  }
});

privacyRouter.post("/consent", async (req, res, next) => {
  try {
    const userId = req.principal?.uid;
    if (!userId) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const parsed = RecordConsentBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid DPDP consent payload.",
        details: parsed.error.flatten(),
      });
      return;
    }
    const record = await getPrivacyLedger().recordConsent({
      userId,
      purpose: parsed.data.purpose,
      policyVersion: parsed.data.policyVersion,
      status: parsed.data.status,
      ...(parsed.data.metadata ? { metadata: parsed.data.metadata } : {}),
      requestId: req.id ?? null,
    });
    res.status(201).json({ consent: record });
  } catch (error) {
    next(error);
  }
});

/**
 * DPDP Act 2023 Section 9 hard 18+ age gate attestation.
 * Blocks under-18 accounts from cloud processing without verifiable parental consent.
 */
privacyRouter.post("/age-attestation", async (req, res, next) => {
  try {
    const userId = req.principal?.uid;
    if (!userId) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const parsed = AgeAttestationBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid age attestation payload.",
        details: parsed.error.flatten(),
      });
      return;
    }

    const ledger = getPrivacyLedger();
    if (await ledger.latestConsentStatus(userId, "age_18_plus_attestation") === "withdrawn") {
      res.status(403).json({
        code: "DPDP_UNDER_18_BLOCKED",
        error:
          "This account is marked under 18 under India DPDP Act 2023 Section 9. Email privacy@tosara.in if this was recorded by mistake.",
      });
      return;
    }
    if (!parsed.data.isAdult) {
      await ledger.recordConsent({
        userId,
        purpose: "age_18_plus_attestation",
        policyVersion: parsed.data.policyVersion,
        status: "withdrawn",
        metadata: { attestedAdult: false },
        requestId: req.id ?? null,
      });
      await ledger.appendAuditLog({
        userId,
        action: "dpdp_under_18_blocked",
        resourceType: "age_attestation",
        requestId: req.id ?? null,
        metadata: { policyVersion: parsed.data.policyVersion },
      });
      res.status(403).json({
        code: "DPDP_UNDER_18_BLOCKED",
        error:
          "Under India DPDP Act 2023 Section 9, Sara V4 currently requires users to be 18 years or older.",
      });
      return;
    }

    const consent = await ledger.recordConsent({
      userId,
      purpose: "age_18_plus_attestation",
      policyVersion: parsed.data.policyVersion,
      status: "granted",
      metadata: { attestedAdult: true },
      requestId: req.id ?? null,
    });
    res.status(201).json({ verifiedAdult: true, consent });
  } catch (error) {
    next(error);
  }
});

privacyRouter.get("/audit", async (req, res, next) => {
  try {
    const userId = req.principal?.uid;
    if (!userId) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const rawLimit = typeof req.query["limit"] === "string" ? Number(req.query["limit"]) : 50;
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.trunc(rawLimit), 200)) : 50;
    const entries = await getPrivacyLedger().listAuditLogs(userId, limit);
    res.json({ entries });
  } catch (error) {
    next(error);
  }
});

/**
 * DPDP Act 2023 data portability: everything that Sara holds about the person, as one JSON file.
 * It is sent table by table, because years of chats don't have to fit in memory at once.
 */
privacyRouter.get("/export", async (req, res, next) => {
  try {
    const userId = req.principal?.uid;
    if (!userId) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const ledger = getPrivacyLedger();
    const [consents, auditLogs, grievances] = await Promise.all([
      ledger.listConsents(userId),
      ledger.listAuditLogs(userId, 200),
      persistentGrievanceStore.listTickets(userId),
    ]);
    await ledger.appendAuditLog({
      userId,
      action: "dpdp_data_export",
      resourceType: "user_data_bundle",
      requestId: req.id ?? null,
      metadata: { consentCount: consents.length, auditCount: auditLogs.length },
    });

    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="sara-my-data.json"');
    const about = {
      exportedAt: new Date().toISOString(),
      schema: "sara.dpdp.export.v2",
      userId,
      email: req.principal?.email ?? null,
      consents,
      auditLogs,
      grievances,
    };
    res.write(`${JSON.stringify(about).slice(0, -1)},"data":{`);
    let separator = "";
    for await (const { name, rows } of readUserData({ userId, email: req.principal?.email })) {
      res.write(`${separator}${JSON.stringify(name)}:${JSON.stringify(rows)}`);
      separator = ",";
    }
    res.end("}}");
  } catch (error) {
    // Half a file must not look like a complete one.
    if (res.headersSent) res.destroy();
    else next(error);
  }
});

/**
 * DPDP Act 2023 right to erasure: the person's rows in every table, and their files. Only the
 * proof of consents, requests and complaints stays, for the year that DPDP Rules 2025 ask for.
 */
privacyRouter.post("/erasure", async (req, res, next) => {
  try {
    const userId = req.principal?.uid;
    if (!userId) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const parsed = ErasureBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Erasure requires { "confirm": "DELETE_MY_DATA" }.',
        details: parsed.error.flatten(),
      });
      return;
    }

    const deletedCounts = await eraseUserData({ userId, email: req.principal?.email });
    const deletedFiles = await deleteAllUserFiles(userId);
    const auditEntry = await getPrivacyLedger().appendAuditLog({
      userId,
      action: "dpdp_erasure_completed",
      resourceType: "user_account_data",
      requestId: req.id ?? null,
      metadata: {
        deletedCounts,
        deletedFiles,
        ...(parsed.data.reason ? { reason: parsed.data.reason } : {}),
        statutoryAuditRetainedUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
      },
    });

    res.status(200).json({
      erased: true,
      deletedCounts,
      deletedFiles,
      auditEntryId: auditEntry.id,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * DPDP Rules 2025 Rule 3 Notice across English + all 22 Eighth Schedule languages.
 */
privacyRouter.get("/notice", (req, res) => {
  const lang = typeof req.query["lang"] === "string" ? req.query["lang"] : "en";
  const notice = getDpdpRule3Notice(lang);
  res.json({
    ...notice,
    languages: DPDP_SUPPORTED_LANGUAGES.map((l) => ({
      code: l.code,
      englishName: l.englishName,
      nativeName: l.nativeName,
      dir: l.dir,
      eighthSchedule: l.eighthSchedule,
    })),
  });
});

/**
 * DPDP Rules 2025 Rule 14 Nominee Designation (GET / PUT).
 */
privacyRouter.get("/nominee", async (req, res, next) => {
  try {
    const userId = req.principal?.uid;
    if (!userId) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const nominee = await persistentNomineeStore.getNominee(userId);
    res.json({ nominee });
  } catch (error) {
    next(error);
  }
});

privacyRouter.put("/nominee", async (req, res, next) => {
  try {
    const userId = req.principal?.uid;
    if (!userId) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const parsed = NomineeBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid DPDP Rule 14 nominee payload.",
        details: parsed.error.flatten(),
      });
      return;
    }
    const nominee = await persistentNomineeStore.setNominee(userId, {
      nomineeName: parsed.data.nomineeName,
      relationship: parsed.data.relationship,
      contactEmail: parsed.data.contactEmail,
      ...(parsed.data.contactPhone ? { contactPhone: parsed.data.contactPhone } : {}),
    });
    await getPrivacyLedger().appendAuditLog({
      userId,
      action: "dpdp_nominee_updated",
      resourceType: "nominee",
      requestId: req.id ?? null,
      metadata: { relationship: nominee.relationship },
    });
    res.status(200).json({ nominee });
  } catch (error) {
    next(error);
  }
});

/**
 * DPDP Statutory 90-Day Grievance Redressal Tracker.
 */
privacyRouter.get("/grievances", async (req, res, next) => {
  try {
    const userId = req.principal?.uid;
    if (!userId) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const rows = await persistentGrievanceStore.listTickets(userId);
    const tickets = rows.map((ticket) => ({
      ...ticket,
      sla: defaultGrievanceTracker.evaluateSla(ticket),
    }));
    res.json({ tickets });
  } catch (error) {
    next(error);
  }
});

privacyRouter.post("/grievances", async (req, res, next) => {
  try {
    const userId = req.principal?.uid;
    if (!userId) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const parsed = GrievanceBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid DPDP grievance payload.",
        details: parsed.error.flatten(),
      });
      return;
    }
    const ticket = await persistentGrievanceStore.createTicket(userId, parsed.data);
    await getPrivacyLedger().appendAuditLog({
      userId,
      action: "dpdp_grievance_filed",
      resourceType: "grievance",
      requestId: req.id ?? null,
      metadata: { ticketId: ticket.id, category: ticket.category, slaDueAt: ticket.slaDueAt },
    });
    res.status(201).json({
      ticket,
      sla: defaultGrievanceTracker.evaluateSla(ticket),
    });
  } catch (error) {
    next(error);
  }
});
