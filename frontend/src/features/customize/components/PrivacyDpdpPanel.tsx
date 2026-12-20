import React, { useState } from "react";
import { CheckCircle2, Lock, ShieldCheck, ShieldOff } from "lucide-react";
import {
  DPDP_POLICY_VERSION,
  loadPrivacyPreferences,
  setPiiRedactionEnabled,
  updateDpdpConsent,
  type DpdpConsentPurposes,
  type PrivacyPreferences,
} from "../services/privacyPreferences";

export const PrivacyDpdpPanel: React.FC = () => {
  const [prefs, setPrefs] = useState<PrivacyPreferences>(() =>
    loadPrivacyPreferences()
  );

  const handleToggleRedaction = () => {
    setPrefs((prev) =>
      setPiiRedactionEnabled(prev, !prev.redactPiiBeforeProvider)
    );
  };

  const handleTogglePurpose = (key: keyof DpdpConsentPurposes) => {
    setPrefs((prev) =>
      updateDpdpConsent(prev, {
        granted: prev.dpdpConsentGranted,
        purposes: { [key]: !prev.purposes[key] },
      })
    );
  };

  const handleConsentAction = (granted: boolean) => {
    setPrefs((prev) => updateDpdpConsent(prev, { granted }));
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
              Mask personal identifiers before BYOK prompts leave Sara and manage purpose-specific data consent.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-black/[0.03] px-2.5 py-1 text-[11px] font-medium text-neutral-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-300">
          <Lock className="h-3 w-3" />
          <span>Policy {DPDP_POLICY_VERSION}</span>
        </span>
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
                Deterministically masks Email, Phone (+91 / E.164), Aadhaar, PAN, Luhn-valid payment cards, and SSN before sending chat messages to third-party LLM providers.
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
                Active on outgoing cloud BYOK chat requests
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
                    : "Not yet recorded on this device"}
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
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>BYOK AI Inference Processing</span>
              <input
                type="checkbox"
                checked={prefs.purposes.byokInference}
                onChange={() => handleTogglePurpose("byokInference")}
                className="h-3.5 w-3.5 accent-emerald-600"
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>Workspace Memory &amp; Hybrid RAG Indexing</span>
              <input
                type="checkbox"
                checked={prefs.purposes.memoryStorage}
                onChange={() => handleTogglePurpose("memoryStorage")}
                className="h-3.5 w-3.5 accent-emerald-600"
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>Optional Diagnostics Telemetry</span>
              <input
                type="checkbox"
                checked={prefs.purposes.analyticsTelemetry}
                onChange={() => handleTogglePurpose("analyticsTelemetry")}
                className="h-3.5 w-3.5 accent-emerald-600"
              />
            </label>
          </div>
        </div>
      </div>
    </section>
  );
};
