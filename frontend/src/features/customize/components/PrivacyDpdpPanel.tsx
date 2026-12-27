import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, CloudCheck, Download, Lock, Trash2 } from "lucide-react";
import { authenticatedChatFetch } from "../../../app/api/chatApi";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { clearBrowserData } from "../services/browserData";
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

const CARD =
  "divide-y divide-[var(--border-weak)] overflow-hidden rounded-2xl border border-[var(--border-weak)] bg-[var(--surface-base)]";
const CARD_ROW = "flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-3.5";
const SECTION_TITLE = "m-0 text-[13.5px] font-medium text-[var(--text-strong)]";
const ROW_TITLE = "text-[13.5px] text-[var(--text-strong)]";
const ROW_NOTE = "m-0 mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-muted)]";
const PILL_BADGE =
  "inline-flex items-center gap-1 rounded-full bg-[var(--surface-inset)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-weak)]";
const PILL =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border-0 px-3.5 text-[12px] font-medium cursor-pointer disabled:cursor-wait disabled:opacity-60";
const PILL_INK = `${PILL} bg-[var(--text-strong)] text-[var(--surface-base)] transition-opacity hover:opacity-90`;
const PILL_SOFT = `${PILL} bg-[var(--surface-inset)] text-[var(--text-strong)] transition-colors hover:bg-[var(--border-weak)]`;
const DANGER_TEXT = "text-rose-600 [[data-color-scheme='dark']_&]:text-rose-400";
const PILL_SOFT_DANGER = `${PILL} bg-[var(--surface-inset)] ${DANGER_TEXT} transition-colors hover:bg-rose-500/10`;
const PILL_DANGER = `${PILL} bg-rose-600 text-white transition-opacity hover:opacity-90`;

function InkSwitch({
  checked,
  onToggle,
  label,
  testId,
}: {
  checked: boolean;
  onToggle: () => void;
  label: string;
  testId?: string;
}) {
  // Buttons grow to 46px on phones (index.css), so the track is a span inside the touch target.
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      data-testid={testId}
      className="inline-flex shrink-0 items-center rounded-full border-0 bg-transparent p-0 cursor-pointer"
    >
      <span
        aria-hidden="true"
        className={`inline-flex h-[22px] w-[40px] items-center rounded-full transition-colors ${
          checked ? "bg-[var(--text-strong)]" : "bg-[var(--border-weak)]"
        }`}
      >
        <span
          className={`inline-block h-[18px] w-[18px] rounded-full bg-[var(--surface-base)] shadow-xs transition-transform ${
            checked ? "translate-x-[20px]" : "translate-x-[2px]"
          }`}
        />
      </span>
    </button>
  );
}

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
    label: "Workspace Memory & File Search",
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
  const [prefs, setPrefs] = useState<PrivacyPreferences>(() => loadPrivacyPreferences());
  const [syncState, setSyncState] = useState<"local" | "syncing" | "synced">("local");
  const [noticeLang, setNoticeLang] = useState<"en" | "hi">("en");
  const [ageStatus, setAgeStatus] = useState<"unknown" | "verified" | "blocked">("unknown");
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [erasureConfirmOpen, setErasureConfirmOpen] = useState(false);
  const [dataAction, setDataAction] = useState<"downloading" | "erasing" | null>(null);
  const { signOut } = useChatAuth();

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
      setActionMessage("Sign in to download your data.");
      return;
    }
    setDataAction("downloading");
    setActionMessage(null);
    try {
      const res = await authenticatedChatFetch("/api/privacy/export", {}, userId);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "sara-my-data.json";
      a.click();
      URL.revokeObjectURL(url);
      setActionMessage("Your data is downloaded.");
    } catch {
      setActionMessage("The download didn't work. Please try again.");
    } finally {
      setDataAction(null);
    }
  };

  const handleErasure = async () => {
    if (!userId) {
      setActionMessage("Sign in to erase your data.");
      return;
    }
    setDataAction("erasing");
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
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch {
      setDataAction(null);
      setActionMessage("Sara couldn't erase everything. Please try again.");
      return;
    }
    // Signed out and on a fresh page, nothing that is still open here can be saved again.
    await clearBrowserData();
    await signOut();
    // Signing out makes the router go to /sign-in by itself; let it, then load that page afresh.
    // The address is set before the load because Safari cancels the sign-in screen's own download
    // when a load starts, and lazyWithRetry then reloads whatever address is current.
    for (let tries = 0; tries < 50 && window.location.pathname !== "/sign-in"; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    window.history.replaceState(null, "", "/sign-in?erased=1");
    window.location.reload();
  };

  const formattedUpdatedAt = prefs.dpdpConsentUpdatedAt
    ? new Date(prefs.dpdpConsentUpdatedAt).toLocaleString()
    : null;
  const notice = RULE3_NOTICES[noticeLang];

  return (
    <section
      aria-label="Privacy and DPDP Act 2023 controls"
      className="mt-6 flex w-full max-w-2xl flex-col gap-6"
      data-testid="privacy-dpdp-panel"
    >
      {/* Pre-BYOK PII redaction */}
      <div className="flex items-center justify-between gap-6 border-b border-[var(--border-weak)] pb-5">
        <div className="min-w-0">
          <div className="text-[14px] font-medium text-[var(--text-strong)]">
            Pre-BYOK PII redaction
          </div>
          <p className="m-0 mt-0.5 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
            Masks email addresses, Indian phone numbers, Aadhaar, PAN, and valid payment card
            numbers in everything Sara sends to your model provider (messages, files, saved
            memories, and documents), then restores them in replies.
          </p>
          <p className="m-0 mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-weak)]">
            {prefs.redactPiiBeforeProvider
              ? "On for everything sent to your provider. Images can't be redacted, so Sara asks before sending them."
              : "Off — prompts are sent as typed to your selected provider."}
          </p>
        </div>
        <InkSwitch
          checked={prefs.redactPiiBeforeProvider}
          onToggle={handleToggleRedaction}
          label="Pre-BYOK PII redaction"
          testId="pii-redaction-toggle"
        />
      </div>

      {/* Standalone Rule 3 notice (English / Hindi) */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className={`${SECTION_TITLE} min-w-0 flex-1 basis-60`}>{notice.title}</h2>
          <div
            role="group"
            aria-label="Notice language"
            className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--surface-inset)] p-0.5"
          >
            {(
              [
                ["en", "English"],
                ["hi", "हिन्दी"],
              ] as const
            ).map(([lang, label]) => (
              <button
                key={lang}
                type="button"
                aria-pressed={noticeLang === lang}
                onClick={() => setNoticeLang(lang)}
                className={`rounded-full border-0 px-3 py-1 text-[11.5px] font-medium transition-colors cursor-pointer ${
                  noticeLang === lang
                    ? "bg-[var(--surface-base)] text-[var(--text-strong)] shadow-xs"
                    : "bg-transparent text-[var(--text-weak)] hover:text-[var(--text-strong)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div lang={noticeLang} className="flex flex-col gap-1.5">
          <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-weak)]">{notice.body}</p>
          <p className="m-0 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
            {notice.rights}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {syncState === "synced" && (
            <span className={PILL_BADGE}>
              <CloudCheck className="h-3 w-3" />
              <span>Ledger Synced</span>
            </span>
          )}
          <span className={PILL_BADGE}>
            <Lock className="h-3 w-3" />
            <span className="tabular-nums">Policy {DPDP_POLICY_VERSION}</span>
          </span>
        </div>
      </div>

      {/* DPDP purpose-specific consent */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className={SECTION_TITLE}>Purpose-specific consent</h2>
            <p className={`${ROW_NOTE} tabular-nums`}>
              {prefs.dpdpConsentGranted
                ? `Consent recorded${formattedUpdatedAt ? ` · ${formattedUpdatedAt}` : ""}`
                : formattedUpdatedAt
                  ? `Consent withdrawn · ${formattedUpdatedAt}`
                  : "Not yet recorded"}
            </p>
          </div>
          {prefs.dpdpConsentGranted ? (
            <button
              type="button"
              onClick={() => handleConsentAction(false)}
              className={PILL_SOFT_DANGER}
            >
              Withdraw
            </button>
          ) : (
            <button type="button" onClick={() => handleConsentAction(true)} className={PILL_INK}>
              Grant Consent
            </button>
          )}
        </div>
        <div className={CARD}>
          {PURPOSE_KEYS.map(({ key, label }) => (
            <div key={key} className={CARD_ROW}>
              <span className={`${ROW_TITLE} min-w-0 flex-1`}>{label}</span>
              <InkSwitch
                checked={prefs.purposes[key]}
                onToggle={() => handleTogglePurpose(key)}
                label={label}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Section 9 age gate, data portability and erasure */}
      <div className="flex flex-col gap-2.5">
        <h2 className={SECTION_TITLE}>You and your data</h2>
        <div className={CARD}>
          <div className={CARD_ROW}>
            <div className="min-w-0 flex-1 basis-60">
              <div className={ROW_TITLE}>Age (DPDP Sec. 9)</div>
              <p className={ROW_NOTE}>
                {ageStatus === "verified" ? (
                  <span className="inline-flex items-center gap-1 text-[var(--text-strong)]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    18+ Attestation Verified (DPDP Sec. 9)
                  </span>
                ) : ageStatus === "blocked" ? (
                  <span className={`inline-flex items-center gap-1 ${DANGER_TEXT}`}>
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    Under-18 Cloud Processing Blocked (DPDP Sec. 9)
                  </span>
                ) : (
                  "Sara is for adults. Confirm your age before using cloud models."
                )}
              </p>
            </div>
            {ageStatus === "unknown" && (
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleAgeAttestation(false)}
                  className={PILL_SOFT}
                >
                  Under 18
                </button>
                <button
                  type="button"
                  onClick={() => void handleAgeAttestation(true)}
                  className={PILL_INK}
                >
                  Confirm 18+
                </button>
              </div>
            )}
          </div>

          <div className={CARD_ROW}>
            <div className="min-w-0 flex-1 basis-60">
              <div className={ROW_TITLE}>Download my data</div>
              <p className={ROW_NOTE}>Everything Sara holds about you, as one JSON file.</p>
            </div>
            <button
              type="button"
              onClick={() => void handleExportData()}
              disabled={dataAction !== null}
              className={PILL_SOFT}
            >
              <Download className="h-3.5 w-3.5" />
              <span>{dataAction === "downloading" ? "Downloading…" : "Download"}</span>
            </button>
          </div>

          <div className={CARD_ROW}>
            <div className="min-w-0 flex-1 basis-60">
              <div className={ROW_TITLE}>Erase my data</div>
              {erasureConfirmOpen ? (
                <p
                  id="erasure-warning"
                  className="m-0 mt-0.5 text-[12.5px] leading-relaxed text-[var(--text-strong)]"
                >
                  This erases your chats, files, notes, flashcards, memories, API keys and settings,
                  on Sara&apos;s server and in this browser, and signs you out. You can&apos;t undo
                  it. Sara keeps only the record of your consents and requests for a year, because
                  the law asks for it.
                </p>
              ) : (
                <p className={ROW_NOTE}>
                  Deletes everything on Sara&apos;s server and in this browser.
                </p>
              )}
            </div>
            {erasureConfirmOpen ? (
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setErasureConfirmOpen(false)}
                  disabled={dataAction !== null}
                  className={PILL_SOFT}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleErasure()}
                  disabled={dataAction !== null}
                  aria-describedby="erasure-warning"
                  className={PILL_DANGER}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{dataAction === "erasing" ? "Erasing…" : "Erase everything"}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setErasureConfirmOpen(true)}
                className={PILL_SOFT_DANGER}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Erase my data</span>
              </button>
            )}
          </div>
        </div>
        {actionMessage && (
          <p role="status" className="m-0 text-[12px] text-[var(--text-strong)]">
            {actionMessage}
          </p>
        )}
      </div>
    </section>
  );
};
