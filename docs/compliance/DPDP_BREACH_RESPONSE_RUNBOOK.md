# Sara V4 (BYOK) — India DPDP Act 2023 & CERT-In Breach Response Runbook

**Effective Date:** December 2026  
**Governing Regimes:** Digital Personal Data Protection (DPDP) Act 2023 & DPDP Rules 2025 (Phase III enforcement: May 13, 2027); CERT-In Cyber Security Directions (April 28, 2022).

## 1. Statutory Deadlines

| Authority / Recipient                     | Statutory Window                                                  | Trigger                                                                                                           | Required Artifacts                                                                                                                                        |
| ----------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CERT-In**                               | **Within 6 hours** of noticing or being brought to notice         | Any unauthorized access, credential vault compromise, data breach, or critical service intrusion                  | Incident type, affected systems, timestamp (IST), IOCs, containment actions taken                                                                         |
| **Data Protection Board of India (DPBI)** | **Initial intimation without delay; full report within 72 hours** | Any Personal Data Breach (unauthorized processing, disclosure, alteration, loss, or destruction of personal data) | Description, nature, extent, timing, likely impact, risk mitigation measures, remedial actions, DPO/Grievance contact                                     |
| **Affected Data Principals (Users)**      | **Without delay** (parallel with initial DPBI notice)             | Same Personal Data Breach trigger                                                                                 | Plain-language summary (English + user's chosen Eighth Schedule language), consequences, safety steps (e.g., rotate BYOK keys), Grievance Officer contact |

## 2. Immediate Containment Checklist (T+0 to T+60 Minutes)

1. **Freeze Blast Radius:** Rotate `BYOK_ENCRYPTION_KEY` (move compromised key to `BYOK_FALLBACK_ENCRYPTION_KEYS` only if needed for controlled re-encryption, or revoke immediately if KEK was exposed) and rotate `CRON_SECRET` / Supabase service keys.
2. **Preserve Forensic Evidence (1-Year Rule):** Do **not** truncate `public.privacy_audit_logs` or `public.user_consent_records` (DPDP Rules require minimum 1-year retention of audit logs and consent proofs). Export immutable snapshots from Supabase and Vercel log drains.
3. **Kill Active Sessions:** Revoke compromised Supabase refresh tokens and invalidate active MCP OAuth tokens.
4. **Verify PII Exposure Scope:** Confirm whether the affected request path had `X-Sara-Redact-Pii` enabled and whether raw PII entered any persistent store (note: `streamingPiiDetokenizer.ts` keeps raw PII strictly in ephemeral RAM and never persists it to Postgres, OTel, or Sentry).

## 3. 6-Hour CERT-In Notification Checklist (T+1h to T+6h)

Submit via CERT-In incident reporting portal / designated email with:

- Entity name, contact person, phone, and Grievance Officer email.
- Date and time of incident detection (in IST, UTC+05:30).
- Affected infrastructure (Vercel serverless runtime, Supabase Postgres / Storage, third-party BYOK provider).
- Observed indicators of compromise (IPs, request IDs, affected endpoints) — scrub all raw BYOK keys and user PII before transmission.
- Containment and remediation actions completed and in progress.

## 4. 72-Hour DPBI & Data Principal Notification Checklist (T+6h to T+72h)

1. **DPBI Full Report (<= 72h):**
   - Root cause analysis and timeline (detection, containment, eradication).
   - Categories and approximate count of affected Data Principals and records.
   - Confirmation of whether `provider_credentials` ciphertext remained protected by AES-256-GCM AAD (`${userId}:${provider}`).
   - Concrete preventive controls deployed (PR/commit IDs and migration timestamps).
2. **User Notification:**
   - Send concise plain-language email + in-app banner advising users to rotate any potentially affected BYOK provider keys and providing the Grievance Officer's direct email and 90-day resolution SLA.

## 5. Post-Incident Verification

- Record `breach_notice_sent` in `public.privacy_audit_logs`.
- Run `npm run audit:secrets`, verify `BYOK_ENCRYPTION_KEY` rotation via `rotateAllVaultCredentials()`, and complete a blameless postmortem within 5 business days.
