import { Router } from "express";
import { z } from "zod";
import { getPrivacyLedger } from "./privacyLedgerRepository.js";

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
