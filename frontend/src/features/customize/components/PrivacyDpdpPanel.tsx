import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CloudCheck,
  Download,
  Globe,
  Lock,
  ShieldCheck,
  ShieldOff,
  Trash2,
} from "lucide-react";
import { authenticatedChatFetch } from "../../../app/api/chatApi";
import {
  DPDP_POLICY_VERSION,
  loadPrivacyPreferences,
  PII_REDACTION_PURPOSE,
  setPiiRedactionEnabled,
  updateDpdpConsent,
  type DpdpConsentPurposes,
  type PrivacyPreferences,
} from "../services/privacyPreferences";
import { saveAccountPiiRedaction } from "../services/privacyAccountSync";

export interface PrivacyDpdpPanelProps {
  userId?: string | null;
}

const PURPOSE_KEYS: Array<{
  key: keyof DpdpConsentPurposes;
  serverPurpose: string;
  label: string;
}> = [
  {
    key: "byokInference",
    serverPurpose: "byok_inference",
    label: "BYOK AI Inference Processing",
  },
  {
    key: "memoryStorage",
    serverPurpose: "memory_storage",
    label: "Workspace Memory & Hybrid RAG Indexing",
  },
  {
    key: "analyticsTelemetry",
    serverPurpose: "analytics_telemetry",
    label: "Optional Diagnostics Telemetry",
  },
];

const RULE3_NOTICES: Record<"en" | "hi", { title: string; body: string; rights: string }> = {
  en: {
    title: "DPDP Act 2023 (Rule 3) — Standalone Privacy Notice",
    body: "Sara V4 processes only the account identifiers, encrypted BYOK credentials (AES-256-GCM), workspace documents, and chat turns you explicitly submit for your selected purposes. When Pre-BYOK PII Redaction is enabled, Aadhaar, PAN, phone, email, and payment cards are masked before third-party model egress.",
    rights:
      "You may withdraw consent, export your data in JSON, or request erasure at any time below. Statutory consent & audit proofs are retained for 1 year per DPDP Rules 2025. Sara V4 is strictly for users aged 18+ (Section 9).",
  },
  hi: {
    title: "डीपीडीपी अधिनियम 2023 (नियम 3) — स्वतंत्र गोपनीयता सूचना",
    body: "Sara V4 केवल उन्हीं खाता विवरणों, एन्क्रिप्टेड BYOK कुंजियों (AES-256-GCM), दस्तावेज़ों और चैट संदेशों को संसाधित करता है जिन्हें आप अपने चुने हुए उद्देश्यों के लिए साझा करते हैं। Pre-BYOK PII Redaction चालू होने पर आधार, पैन, फ़ोन, ईमेल और कार्ड नंबर तृतीय-पक्ष AI मॉडल पर जाने से पहले मास्क कर दिए जाते हैं।",
    rights:
      "आप नीचे किसी भी समय सहमति वापस ले सकते हैं, अपना डेटा JSON में डाउनलोड कर सकते हैं या डेटा मिटाने का अनुरोध कर सकते हैं। नियम 2025 के अनुसार वैधानिक ऑडिट लॉग 1 वर्ष तक सुरक्षित रहते हैं। Sara V4 केवल 18+ आयु के उपयोगकर्ताओं के लिए है (धारा 9)।",
  },
};

export const PrivacyDpdpPanel: React.FC<PrivacyDpdpPanelProps> = ({ userId = null }) => {
  const [prefs, setPrefs] = useState<PrivacyPreferences>(() =>
    loadPrivacyPreferences()
  );
  const [syncState, setSyncState] = useState<"local" | "syncing" | "synced">("local");
  const [noticeLang, setNoticeLang] = useState<"en" | "hi">("en");
  const [ageStatus, setAgeStatus] = useState<"unknown" | "verified" | "blocked">("unknown");
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [erasureConfirmOpen, setErasureConfirmOpen] = useState(false);

  useEffect(() => {
    if (!userId) {
      setSyncState("local");
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await authenticatedChatFetch("/api/privacy/consent", {}, userId);
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          consents?: Array<{
            purpose: string;
            status: "granted" | "withdrawn";
            grantedAt: number;
          }>;
        };
        if (cancelled || !Array.isArray(data.consents)) return;
        const redaction = data.consents.find((item) => item.purpose === PII_REDACTION_PURPOSE);
        if (redaction) {
          setPrefs((prev) => setPiiRedactionEnabled(prev, redaction.status === "granted"));
        }
        // The redaction setting is stored in the same ledger but is not a DPDP processing consent.
        const consents = data.consents.filter((item) => item.purpose !== PII_REDACTION_PURPOSE);
        if (consents.length > 0) {
          const byPurpose = new Map(consents.map((item) => [item.purpose, item]));
          if (byPurpose.get("age_18_plus_attestation")?.status === "granted") {
            setAgeStatus("verified");
          }
          const latestTs = Math.max(...consents.map((item) => item.grantedAt || 0));
          const anyGranted = consents.some((item) => item.status === "granted");
          setPrefs((prev) =>
            updateDpdpConsent(prev, {
              granted: anyGranted,
              nowMs: latestTs || Date.now(),
              purposes: {
                byokInference:
                  byPurpose.get("byok_inference")?.status === "granted"
                    ? true
                    : byPurpose.has("byok_inference")
                      ? false
                      : prev.purposes.byokInference,
                memoryStorage:
                  byPurpose.get("memory_storage")?.status === "granted"
                    ? true
                    : byPurpose.has("memory_storage")
                      ? false
                      : prev.purposes.memoryStorage,
                analyticsTelemetry:
                  byPurpose.get("analytics_telemetry")?.status === "granted"
                    ? true
                    : byPurpose.has("analytics_telemetry")
                      ? false
                      : prev.purposes.analyticsTelemetry,
              },
            })
          );
          setSyncState("synced");
        }
      } catch {
        // Keep localStorage preferences if backend is unreachable.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const syncConsentToServer = async (next: PrivacyPreferences) => {
    if (!userId) return;
    setSyncState("syncing");
    try {
      await Promise.all(
        PURPOSE_KEYS.map(({ key, serverPurpose }) =>
          authenticatedChatFetch(
            "/api/privacy/consent",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                purpose: serverPurpose,
                policyVersion: DPDP_POLICY_VERSION,
                status: next.dpdpConsentGranted && next.purposes[key] ? "granted" : "withdrawn",
                metadata: { redactPiiBeforeProvider: next.redactPiiBeforeProvider },
              }),
            },
            userId
          )
        )
      );
      setSyncState("synced");
    } catch {
      setSyncState("local");
    }
  };

  const handleToggleRedaction = () => {
    const enabled = !prefs.redactPiiBeforeProvider;
    setPrefs((prev) => setPiiRedactionEnabled(prev, enabled));
    if (!userId) return;
    void saveAccountPiiRedaction(userId, enabled).then((saved) => {
      setActionMessage(
        saved
          ? null
          : "Couldn't save this to your account, so it applies on this device only. Try again."
      );
    });
  };

  const handleTogglePurpose = (key: keyof DpdpConsentPurposes) => {
    setPrefs((prev) => {
      const next = updateDpdpConsent(prev, {
        granted: prev.dpdpConsentGranted,
        purposes: { [key]: !prev.purposes[key] },
      });
      void syncConsentToServer(next);
      return next;
    });
  };

  const handleConsentAction = (granted: boolean) => {
    setPrefs((prev) => {
      const next = updateDpdpConsent(prev, { granted });
      void syncConsentToServer(next);
      return next;
    });
  };

  const handleAgeAttestation = async (isAdult: boolean) => {
    setActionMessage(null);
    if (!userId) {
      setAgeStatus(isAdult ? "verified" : "blocked");
      return;
    }
    try {
      const res = await authenticatedChatFetch(
        "/api/privacy/age-attestation",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isAdult, policyVersion: DPDP_POLICY_VERSION }),
        },
        userId
      );
      if (res.ok) {
        setAgeStatus("verified");
        setActionMessage("18+ age attestation recorded in your DPDP consent ledger.");
      } else {
        setAgeStatus("blocked");
        setActionMessage("Under-18 processing is blocked under DPDP Act 2023 Section 9.");
      }
    } catch {
      setActionMessage("Could not reach the privacy ledger right now.");
    }
  };

  const handleExportData = async () => {
    if (!userId) {
      setActionMessage("Sign in to export your server-side DPDP ledger.");
      return;
    }
    setActionMessage(null);
    try {
      const res = await authenticatedChatFetch("/api/privacy/export", {}, userId);
      if (!res.ok) {
        setActionMessage("Data export failed. Please try again.");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "sara-dpdp-export.json";
      a.click();
      URL.revokeObjectURL(url);
      setActionMessage("DPDP JSON export downloaded.");
    } catch {
      setActionMessage("Could not complete data export.");
    }
  };

  const handleErasure = async () => {
    if (!userId) {
      setActionMessage("Sign in to request server-side data erasure.");
      return;
    }
    setActionMessage(null);
    try {
      const res = await authenticatedChatFetch(
        "/api/privacy/erasure",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirm: "DELETE_MY_DATA" }),
        },
        userId
      );
      if (res.ok) {
        setErasureConfirmOpen(false);
        setActionMessage(
          "Workspace records erased. Statutory 1-year consent/audit log preserved per DPDP Rules 2025."
        );
      } else {
        setActionMessage("Erasure request failed. Please try again.");
      }
    } catch {
      setActionMessage("Could not reach erasure endpoint.");
    }
  };

  const formattedUpdatedAt = prefs.dpdpConsentUpdatedAt
    ? new Date(prefs.dpdpConsentUpdatedAt).toLocaleString()
    : null;
  const notice = RULE3_NOTICES[noticeLang];

  return (
    <section
      aria-label="Privacy and DPDP Act 2023 controls"
      className="mx-auto mb-6 w-full max-w-7xl rounded-2xl border border-[var(--border-weak)] bg-[var(--surface-raised)] p-5 shadow-sm backdrop-blur-sm"
      data-testid="privacy-dpdp-panel"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-weak)] pb-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-700">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-strong)]">
              Privacy &amp; India DPDP Act 2023 Controls
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-weak)]">
              Mask personal identifiers before BYOK prompts and attached files leave Sara, and manage Rule 3 consent, 18+ attestation, export, and erasure.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {syncState === "synced" && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700">
              <CloudCheck className="h-3 w-3" />
              <span>Ledger Synced</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-weak)] bg-[var(--surface-inset)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-weak)]">
            <Lock className="h-3 w-3" />
            <span>Policy {DPDP_POLICY_VERSION}</span>
          </span>
        </div>
      </div>

      {/* Standalone Rule 3 Notice (English / Hindi) */}
      <div className="mt-4 rounded-xl border border-[var(--border-weak)] bg-[var(--surface-base)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-strong)]">
            <Globe className="h-3.5 w-3.5 text-emerald-700" />
            <span>{notice.title}</span>
          </div>
          <div className="inline-flex rounded-lg border border-[var(--border-weak)] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setNoticeLang("en")}
              className={`rounded-md px-2 py-0.5 font-medium cursor-pointer ${
                noticeLang === "en"
                  ? "bg-[var(--text-strong)] text-[var(--surface-base)]"
                  : "text-[var(--text-weak)] hover:text-[var(--text-strong)]"
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setNoticeLang("hi")}
              className={`rounded-md px-2 py-0.5 font-medium cursor-pointer ${
                noticeLang === "hi"
                  ? "bg-[var(--text-strong)] text-[var(--surface-base)]"
                  : "text-[var(--text-weak)] hover:text-[var(--text-strong)]"
              }`}
            >
              हिन्दी
            </button>
          </div>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[var(--text-weak)]">
          {notice.body}
        </p>
        <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
          {notice.rights}
        </p>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {/* Pre-BYOK PII Redaction Card */}
        <div className="rounded-xl border border-[var(--border-weak)] bg-[var(--surface-base)] p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-[var(--text-strong)]">
                Pre-BYOK PII Redaction
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-weak)]">
                Masks email addresses, Indian phone numbers, Aadhaar, PAN, and valid payment card numbers in everything Sara sends to your model provider (messages, files, saved memories, and documents), then restores them in replies.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.redactPiiBeforeProvider}
              onClick={handleToggleRedaction}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                prefs.redactPiiBeforeProvider
                  ? "bg-emerald-600"
                  : "bg-[var(--border-weak)]"
              }`}
              data-testid="pii-redaction-toggle"
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                  prefs.redactPiiBeforeProvider ? "translate-x-4.5" : "translate-x-1"
                }`}
              />
            </button>
          </div>
          <div className="mt-3 flex items-center gap-1.5 text-[11px]">
            {prefs.redactPiiBeforeProvider ? (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                On for everything sent to your provider. Images can&apos;t be redacted, so Sara asks before sending them.
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                <ShieldOff className="h-3.5 w-3.5" />
                Off — prompts are sent as typed to your selected provider
              </span>
            )}
          </div>
        </div>

        {/* DPDP Purpose-Specific Consent Card */}
        <div className="rounded-xl border border-[var(--border-weak)] bg-[var(--surface-base)] p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-[var(--text-strong)]">
                Purpose-Specific Consent Ledger
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                {prefs.dpdpConsentGranted
                  ? `Consent recorded${formattedUpdatedAt ? ` · ${formattedUpdatedAt}` : ""}`
                  : formattedUpdatedAt
                    ? `Consent withdrawn · ${formattedUpdatedAt}`
                    : "Not yet recorded"}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {prefs.dpdpConsentGranted ? (
                <button
                  type="button"
                  onClick={() => handleConsentAction(false)}
                  className="rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-500/15 cursor-pointer"
                >
                  Withdraw
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleConsentAction(true)}
                  className="rounded-lg border border-emerald-500/40 bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-700 cursor-pointer"
                >
                  Grant Consent
                </button>
              )}
            </div>
          </div>

          <div className="mt-3 space-y-1.5 text-xs text-[var(--text-weak)]">
            {PURPOSE_KEYS.map(({ key, label }) => (
              <label
                key={key}
                className="flex items-center justify-between gap-2 cursor-pointer"
              >
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={prefs.purposes[key]}
                  onChange={() => handleTogglePurpose(key)}
                  className="h-3.5 w-3.5 accent-emerald-600"
                />
              </label>
            ))}
          </div>
        </div>
      </div>

      {/* Section 9 18+ Age Gate + Data Portability Export & Erasure */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-weak)] bg-[var(--surface-base)] p-3.5">
        <div className="flex items-center gap-2 text-xs">
          {ageStatus === "verified" ? (
            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              18+ Attestation Verified (DPDP Sec. 9)
            </span>
          ) : ageStatus === "blocked" ? (
            <span className="inline-flex items-center gap-1 font-medium text-red-700">
              <AlertTriangle className="h-3.5 w-3.5" />
              Under-18 Cloud Processing Blocked (DPDP Sec. 9)
            </span>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-[var(--text-weak)]">
                DPDP Sec. 9 Age Gate:
              </span>
              <button
                type="button"
                onClick={() => void handleAgeAttestation(true)}
                className="rounded-lg border border-emerald-500/40 bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-700 cursor-pointer"
              >
                Confirm 18+
              </button>
              <button
                type="button"
                onClick={() => void handleAgeAttestation(false)}
                className="rounded-lg border border-[var(--border-weak)] bg-transparent px-2.5 py-1 text-[11px] font-medium text-[var(--text-strong)] hover:bg-[var(--surface-inset)] cursor-pointer"
              >
                Under 18
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExportData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-weak)] bg-[var(--surface-raised)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-strong)] hover:bg-[var(--surface-inset)] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export JSON</span>
          </button>

          {erasureConfirmOpen ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleErasure()}
                className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-red-700 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Confirm Erasure</span>
              </button>
              <button
                type="button"
                onClick={() => setErasureConfirmOpen(false)}
                className="rounded-lg border border-[var(--border-weak)] bg-transparent px-2 py-1 text-[11px] text-[var(--text-weak)] hover:text-[var(--text-strong)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setErasureConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-500/15 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Erase My Data</span>
            </button>
          )}
        </div>
      </div>

      {actionMessage && (
        <p className="mt-2.5 text-[11px] font-medium text-[var(--text-strong)]">
          {actionMessage}
        </p>
      )}
    </section>
  );
};
