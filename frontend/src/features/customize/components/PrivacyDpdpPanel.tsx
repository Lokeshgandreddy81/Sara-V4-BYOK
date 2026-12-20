import React, { useEffect, useState } from "react";
import { CheckCircle2, CloudCheck, Lock, ShieldCheck, ShieldOff } from "lucide-react";
import { authenticatedChatFetch } from "../../../app/api/chatApi";
import {
  DPDP_POLICY_VERSION,
  loadPrivacyPreferences,
  setPiiRedactionEnabled,
  updateDpdpConsent,
  type DpdpConsentPurposes,
  type PrivacyPreferences,
} from "../services/privacyPreferences";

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

export const PrivacyDpdpPanel: React.FC<PrivacyDpdpPanelProps> = ({ userId = null }) => {
  const [prefs, setPrefs] = useState<PrivacyPreferences>(() =>
    loadPrivacyPreferences()
  );
  const [syncState, setSyncState] = useState<"local" | "syncing" | "synced">("local");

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
        if (data.consents.length > 0) {
          const byPurpose = new Map(data.consents.map((item) => [item.purpose, item]));
          const latestTs = Math.max(...data.consents.map((item) => item.grantedAt || 0));
          const anyGranted = data.consents.some((item) => item.status === "granted");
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
    setPrefs((prev) =>
      setPiiRedactionEnabled(prev, !prev.redactPiiBeforeProvider)
    );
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

  const formattedUpdatedAt = prefs.dpdpConsentUpdatedAt
    ? new Date(prefs.dpdpConsentUpdatedAt).toLocaleString()
    : null;

  return (
    <section
      aria-label="Privacy and DPDP Act 2023 controls"
      className="mx-auto mb-6 w-full max-w-7xl rounded-2xl border border-black/10 bg-white/80 p-5 shadow-sm backdrop-blur-sm dark:border-white/10 dark:bg-neutral-900/70"
      data-testid="privacy-dpdp-panel"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-black/10 pb-4 dark:border-white/10">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              Privacy &amp; India DPDP Act 2023 Controls
            </h2>
            <p className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400">
              Mask personal identifiers before BYOK prompts and attached files leave Sara, and record purpose-specific consent in the server ledger.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {syncState === "synced" && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              <CloudCheck className="h-3 w-3" />
              <span>Ledger Synced</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-black/[0.03] px-2.5 py-1 text-[11px] font-medium text-neutral-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-300">
            <Lock className="h-3 w-3" />
            <span>Policy {DPDP_POLICY_VERSION}</span>
          </span>
        </div>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {/* Pre-BYOK PII Redaction Card */}
        <div className="rounded-xl border border-black/10 bg-black/[0.02] p-4 dark:border-white/10 dark:bg-white/[0.02]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                Pre-BYOK PII Redaction
              </div>
              <p className="mt-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                Deterministically masks Email, Phone (+91 / E.164), Aadhaar, PAN, Luhn-valid payment cards, and SSN across chat messages and attached text files before sending to third-party LLM providers.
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
                  : "bg-neutral-300 dark:bg-neutral-700"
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
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Active on outgoing cloud BYOK messages &amp; attachments
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-neutral-500 dark:text-neutral-400">
                <ShieldOff className="h-3.5 w-3.5" />
                Off — prompts are sent as typed to your selected provider
              </span>
            )}
          </div>
        </div>

        {/* DPDP Purpose-Specific Consent Card */}
        <div className="rounded-xl border border-black/10 bg-black/[0.02] p-4 dark:border-white/10 dark:bg-white/[0.02]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                Purpose-Specific Consent Ledger
              </div>
              <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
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
                  className="rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-500/15 dark:text-red-300 cursor-pointer"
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

          <div className="mt-3 space-y-1.5 text-xs text-neutral-700 dark:text-neutral-300">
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
    </section>
  );
};
