import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Database,
  Download,
  MessageSquareWarning,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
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
  "divide-y divide-[color-mix(in_srgb,var(--border-weak)_45%,transparent)] overflow-hidden rounded-2xl border-0 bg-[var(--surface-raised)]";
const CARD_ROW = "flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 px-4 py-3";
const SECTION_TITLE = "m-0 px-1 text-[11.5px] font-medium tracking-wide text-[var(--text-muted)]";
const ROW_MAIN = "flex min-w-0 flex-1 items-start gap-3";
const ROW_ICON = "mt-[3px] h-[15px] w-[15px] shrink-0 text-[var(--text-muted)]";
const ROW_TITLE = "text-[13.5px] font-medium leading-snug text-[var(--text-strong)]";
const ROW_NOTE = "m-0 mt-0.5 text-[12px] leading-snug text-[var(--text-muted)]";
const PILL =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border-0 px-3.5 text-[12px] font-medium cursor-pointer disabled:cursor-wait disabled:opacity-60";
const PILL_INK = `${PILL} bg-[var(--text-strong)] text-[var(--surface-base)] transition-opacity hover:opacity-90`;
const PILL_SOFT = `${PILL} bg-[var(--surface-inset)] text-[var(--text-strong)] transition-colors hover:bg-[var(--border-weak)]`;
const DANGER_TEXT = "text-rose-600 [[data-color-scheme='dark']_&]:text-rose-400";
const PILL_SOFT_DANGER = `${PILL} bg-[var(--surface-inset)] ${DANGER_TEXT} transition-colors hover:bg-rose-500/10`;
const PILL_DANGER = `${PILL} bg-rose-600 text-white transition-opacity hover:opacity-90`;
const FIELD =
  "h-9 w-full rounded-xl border-0 bg-[var(--surface-inset)] px-3 text-[12.5px] text-[var(--text-strong)] outline-none placeholder:text-[var(--text-muted)] focus-visible:ring-1 focus-visible:ring-[var(--border-weak)]";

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

const ENFORCED_PURPOSE_KEYS: Array<{
  key: keyof Pick<DpdpConsentPurposes, "byokInference" | "memoryStorage">;
  serverPurpose: string;
  label: string;
  note: string;
}> = [
  {
    key: "byokInference",
    serverPurpose: "byok_inference",
    label: "BYOK AI Inference Processing",
    note: "Chat, chapters, and agents.",
  },
  {
    key: "memoryStorage",
    serverPurpose: "memory_storage",
    label: "Workspace Memory & File Search",
    note: "Saves and searches workspace context.",
  },
];

const FALLBACK_NOTICE = {
  code: "en",
  dir: "ltr" as const,
  noticeHeadline: "DPDP Act 2023 Rule 3 Privacy & Consent Notice",
  noticeSummary:
    "Encrypted BYOK keys (AES-256-GCM), chats, and files only. No third-party analytics. 18+ only. Logs kept 1 year.",
  grievanceOfficerNote: "90-day DPDP SLA.",
};

interface NoticeLanguage {
  code: string;
  englishName: string;
  nativeName: string;
  dir: "ltr" | "rtl";
  eighthSchedule: boolean;
}

interface NoticePayload {
  code: string;
  dir: "ltr" | "rtl";
  noticeHeadline: string;
  noticeSummary: string;
  grievanceOfficerNote: string;
  languages?: NoticeLanguage[];
}

interface NomineeRecord {
  nomineeName: string;
  relationship: string;
  contactEmail: string;
  contactPhone?: string;
  updatedAt: string;
}

type GrievanceCategory = "consent" | "erasure" | "access" | "breach" | "nominee" | "other";

interface GrievanceTicketView {
  id: string;
  category: GrievanceCategory;
  summary: string;
  status: string;
  createdAt: string;
  slaDueAt: string;
  sla?: {
    daysRemaining: number;
    overdue: boolean;
    dpbiEscalationEligible: boolean;
  };
}

const GRIEVANCE_CATEGORIES: Array<{ value: GrievanceCategory; label: string }> = [
  { value: "consent", label: "Consent" },
  { value: "erasure", label: "Erasure" },
  { value: "access", label: "Access / Export" },
  { value: "nominee", label: "Nominee" },
  { value: "breach", label: "Security / Breach" },
  { value: "other", label: "Other" },
];

export const PrivacyDpdpPanel: React.FC<PrivacyDpdpPanelProps> = ({ userId = null }) => {
  const [prefs, setPrefs] = useState<PrivacyPreferences>(() => loadPrivacyPreferences());
  const [ageStatus, setAgeStatus] = useState<"unknown" | "verified" | "blocked">("unknown");
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [erasureConfirmOpen, setErasureConfirmOpen] = useState(false);
  const [dataAction, setDataAction] = useState<"downloading" | "erasing" | null>(null);

  // Rule 3 multi-language notice state
  const [noticeLang, setNoticeLang] = useState("en");
  const [noticeLanguages, setNoticeLanguages] = useState<NoticeLanguage[]>([]);
  const [notice, setNotice] = useState<Omit<NoticePayload, "languages">>(FALLBACK_NOTICE);

  // Rule 14 nominee state
  const [nomineeOpen, setNomineeOpen] = useState(false);
  const [nominee, setNominee] = useState<NomineeRecord | null>(null);
  const [nomineeName, setNomineeName] = useState("");
  const [nomineeRelation, setNomineeRelation] = useState("");
  const [nomineeEmail, setNomineeEmail] = useState("");
  const [nomineePhone, setNomineePhone] = useState("");
  const [nomineeSaving, setNomineeSaving] = useState(false);
  const [nomineeFeedback, setNomineeFeedback] = useState<string | null>(null);

  // 90-day grievance tracker state
  const [grievancesOpen, setGrievancesOpen] = useState(false);
  const [tickets, setTickets] = useState<GrievanceTicketView[]>([]);
  const [grievanceCategory, setGrievanceCategory] = useState<GrievanceCategory>("consent");
  const [grievanceSummary, setGrievanceSummary] = useState("");
  const [grievanceSaving, setGrievanceSaving] = useState(false);
  const [grievanceFeedback, setGrievanceFeedback] = useState<string | null>(null);

  const { signOut } = useChatAuth();

  // Load Rule 3 privacy notice (with all 22 Eighth Schedule languages)
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await authenticatedChatFetch(
          `/api/privacy/notice?lang=${encodeURIComponent(noticeLang)}`,
          {},
          userId
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as Partial<NoticePayload>;
        if (cancelled) return;
        if (data.noticeSummary && data.noticeHeadline) {
          setNotice({
            code: data.code ?? noticeLang,
            dir: data.dir === "rtl" ? "rtl" : "ltr",
            noticeHeadline: data.noticeHeadline,
            noticeSummary: data.noticeSummary,
            grievanceOfficerNote: data.grievanceOfficerNote ?? FALLBACK_NOTICE.grievanceOfficerNote,
          });
        }
        if (Array.isArray(data.languages) && data.languages.length > 0) {
          setNoticeLanguages(data.languages);
        }
      } catch {
        // Keep English fallback summary when offline.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, noticeLang]);

  // Hydrate consents, age gate, nominee, and grievance tickets from server ledger
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void (async () => {
      try {
        const [consentRes, nomineeRes, grievanceRes] = await Promise.all([
          authenticatedChatFetch("/api/privacy/consent", {}, userId),
          authenticatedChatFetch("/api/privacy/nominee", {}, userId).catch(() => null),
          authenticatedChatFetch("/api/privacy/grievances", {}, userId).catch(() => null),
        ]);
        if (cancelled) return;

        if (consentRes.ok) {
          const data = (await consentRes.json()) as {
            consents?: Array<{
              purpose: string;
              status: "granted" | "withdrawn";
              grantedAt: number;
            }>;
          };
          if (!cancelled && Array.isArray(data.consents)) {
            const redaction = data.consents.find((item) => item.purpose === PII_REDACTION_PURPOSE);
            if (redaction) {
              setPrefs((prev) => setPiiRedactionEnabled(prev, redaction.status === "granted"));
            }
            const consents = data.consents.filter((item) => item.purpose !== PII_REDACTION_PURPOSE);
            if (consents.length > 0) {
              const byPurpose = new Map(consents.map((item) => [item.purpose, item]));
              const ageRecord = byPurpose.get("age_18_plus_attestation");
              if (ageRecord?.status === "granted") {
                setAgeStatus("verified");
              } else if (ageRecord?.status === "withdrawn") {
                setAgeStatus("blocked");
              }
              const latestTs = Math.max(...consents.map((item) => item.grantedAt || 0));
              const processingConsents = consents.filter(
                (item) => item.purpose !== "age_18_plus_attestation"
              );
              if (processingConsents.length > 0) {
                const anyGranted = processingConsents.some((item) => item.status === "granted");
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
                    },
                  })
                );
              }
            }
          }
        }

        if (nomineeRes?.ok && !cancelled) {
          const data = (await nomineeRes.json()) as { nominee?: NomineeRecord | null };
          if (!cancelled && data.nominee) {
            setNominee(data.nominee);
            setNomineeName(data.nominee.nomineeName);
            setNomineeRelation(data.nominee.relationship);
            setNomineeEmail(data.nominee.contactEmail);
            setNomineePhone(data.nominee.contactPhone ?? "");
          }
        }

        if (grievanceRes?.ok && !cancelled) {
          const data = (await grievanceRes.json()) as { tickets?: GrievanceTicketView[] };
          if (!cancelled && Array.isArray(data.tickets)) {
            setTickets(data.tickets);
          }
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
    try {
      const results = await Promise.all(
        ENFORCED_PURPOSE_KEYS.map(({ key, serverPurpose }) =>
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
      if (results.some((res) => !res.ok)) {
        setActionMessage("Couldn't save your consent update to the server. Please try again.");
      } else {
        setActionMessage(null);
      }
    } catch {
      setActionMessage("Couldn't reach the privacy ledger right now. Please try again.");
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

  const handleTogglePurpose = (
    key: keyof Pick<DpdpConsentPurposes, "byokInference" | "memoryStorage">
  ) => {
    setPrefs((prev) => {
      const nextValue = !prev.purposes[key];
      const nextPurposes = { ...prev.purposes, [key]: nextValue };
      const anyOn = nextPurposes.byokInference || nextPurposes.memoryStorage;
      const next = updateDpdpConsent(prev, {
        granted: nextValue ? true : prev.dpdpConsentGranted && anyOn,
        purposes: { [key]: nextValue },
      });
      void syncConsentToServer(next);
      return next;
    });
  };

  const handleConsentAction = (granted: boolean) => {
    setPrefs((prev) => {
      const next = updateDpdpConsent(prev, {
        granted,
        purposes: {
          byokInference: granted,
          memoryStorage: granted,
        },
      });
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
        setActionMessage(
          "Under-18 accounts are blocked from cloud processing under DPDP Act 2023 Section 9."
        );
      }
    } catch {
      setActionMessage("Could not reach the privacy ledger right now.");
    }
  };

  const handleSaveNominee = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!userId) {
      setNomineeFeedback("Sign in to save a nominee.");
      return;
    }
    setNomineeSaving(true);
    setNomineeFeedback(null);
    try {
      const payload: Record<string, string> = {
        nomineeName: nomineeName.trim(),
        relationship: nomineeRelation.trim(),
        contactEmail: nomineeEmail.trim(),
      };
      if (nomineePhone.trim()) payload["contactPhone"] = nomineePhone.trim();
      const res = await authenticatedChatFetch(
        "/api/privacy/nominee",
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
        userId
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setNomineeFeedback(err?.error ?? "Check nominee name, relationship, and valid email.");
        return;
      }
      const data = (await res.json()) as { nominee: NomineeRecord };
      setNominee(data.nominee);
      setNomineeFeedback("Nominee saved.");
    } catch {
      setNomineeFeedback("Couldn't save nominee right now. Please try again.");
    } finally {
      setNomineeSaving(false);
    }
  };

  const handleSubmitGrievance = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!userId) {
      setGrievanceFeedback("Sign in to file a grievance.");
      return;
    }
    if (grievanceSummary.trim().length < 8) {
      setGrievanceFeedback("Describe the issue in at least 8 characters.");
      return;
    }
    setGrievanceSaving(true);
    setGrievanceFeedback(null);
    try {
      const res = await authenticatedChatFetch(
        "/api/privacy/grievances",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category: grievanceCategory,
            summary: grievanceSummary.trim(),
          }),
        },
        userId
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setGrievanceFeedback(err?.error ?? "Couldn't submit grievance. Please try again.");
        return;
      }
      const data = (await res.json()) as {
        ticket: GrievanceTicketView;
        sla?: GrievanceTicketView["sla"];
      };
      setTickets((prev) => [{ ...data.ticket, sla: data.sla }, ...prev]);
      setGrievanceSummary("");
      setGrievanceFeedback(`Ticket ${data.ticket.id} logged (90-day SLA).`);
    } catch {
      setGrievanceFeedback("Couldn't reach the privacy ledger right now. Please try again.");
    } finally {
      setGrievanceSaving(false);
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
    await clearBrowserData();
    await signOut();
    for (let tries = 0; tries < 50 && window.location.pathname !== "/sign-in"; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    window.history.replaceState(null, "", "/sign-in?erased=1");
    window.location.reload();
  };

  const formattedUpdatedAt = prefs.dpdpConsentUpdatedAt
    ? new Date(prefs.dpdpConsentUpdatedAt).toLocaleDateString()
    : null;

  return (
    <section
      aria-label="Privacy and DPDP Act 2023 controls"
      className="mx-auto mt-4 flex w-full max-w-[680px] flex-col gap-5"
      data-testid="privacy-dpdp-panel"
    >
      {/* Inline Rule 3 notice — no box */}
      <div className="flex flex-wrap items-start justify-between gap-3 px-1">
        <p
          dir={notice.dir}
          className="m-0 min-w-0 flex-1 text-[12.5px] leading-relaxed text-[var(--text-muted)]"
        >
          {notice.noticeSummary} {notice.grievanceOfficerNote}
        </p>
        {noticeLanguages.length > 0 && (
          <select
            aria-label="Privacy notice language"
            data-testid="dpdp-notice-language"
            value={noticeLang}
            onChange={(event) => setNoticeLang(event.target.value)}
            className="h-7 shrink-0 cursor-pointer rounded-full border-0 bg-[var(--surface-raised)] px-3 text-[11.5px] text-[var(--text-strong)] outline-none transition-colors hover:bg-[var(--surface-inset)]"
          >
            {noticeLanguages.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.englishName} ({lang.nativeName})
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Block 1: Controls (Redaction + Enforced DPDP consents) */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 px-1">
            <h2 className="m-0 text-[11.5px] font-medium tracking-wide text-[var(--text-muted)]">
              Controls
            </h2>
            <span className="inline-flex items-center gap-1.5 text-[11.5px] tabular-nums text-[var(--text-muted)]">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  prefs.dpdpConsentGranted
                    ? "bg-emerald-500"
                    : formattedUpdatedAt
                      ? "bg-rose-500"
                      : "bg-[var(--text-muted)] opacity-60"
                }`}
              />
              {prefs.dpdpConsentGranted
                ? `Consent recorded${formattedUpdatedAt ? ` · ${formattedUpdatedAt}` : ""}`
                : formattedUpdatedAt
                  ? `Consent withdrawn · ${formattedUpdatedAt}`
                  : "Not recorded"}
            </span>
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
          <div className={CARD_ROW}>
            <div className={ROW_MAIN}>
              <ShieldCheck className={ROW_ICON} strokeWidth={1.75} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className={ROW_TITLE}>Pre-BYOK PII redaction</div>
                <p className={ROW_NOTE}>
                  {prefs.redactPiiBeforeProvider
                    ? "Masks emails, phones, Aadhaar, PAN, cards."
                    : "Off — prompts sent as typed."}
                </p>
              </div>
            </div>
            <InkSwitch
              checked={prefs.redactPiiBeforeProvider}
              onToggle={handleToggleRedaction}
              label="Pre-BYOK PII redaction"
              testId="pii-redaction-toggle"
            />
          </div>
          {ENFORCED_PURPOSE_KEYS.map(({ key, label, note }) => {
            const Icon = key === "byokInference" ? Cpu : Database;
            return (
              <div key={key} className={CARD_ROW}>
                <div className={ROW_MAIN}>
                  <Icon className={ROW_ICON} strokeWidth={1.75} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className={ROW_TITLE}>{label}</div>
                    <p className={ROW_NOTE}>{note}</p>
                  </div>
                </div>
                <InkSwitch
                  checked={prefs.dpdpConsentGranted && prefs.purposes[key]}
                  onToggle={() => handleTogglePurpose(key)}
                  label={label}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Block 2: Data & rights (Age, Export, Erasure, Nominee, Grievances) */}
      <div className="flex flex-col gap-1.5">
        <h2 className={SECTION_TITLE}>Data &amp; rights</h2>
        <div className={CARD}>
          <div className={CARD_ROW}>
            <div className={`${ROW_MAIN} basis-52`}>
              <UserCheck className={ROW_ICON} strokeWidth={1.75} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className={ROW_TITLE}>Age</div>
                <p className={ROW_NOTE}>
                  {ageStatus === "verified" ? (
                    <span className="inline-flex items-center gap-1 text-[var(--text-strong)]">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      18+ Attestation Verified
                    </span>
                  ) : ageStatus === "blocked" ? (
                    <span className={`inline-flex items-center gap-1 ${DANGER_TEXT}`}>
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Under-18 blocked · privacy@tosara.in
                    </span>
                  ) : (
                    "18+ required."
                  )}
                </p>
              </div>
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
            <div className={`${ROW_MAIN} basis-52`}>
              <Download className={ROW_ICON} strokeWidth={1.75} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className={ROW_TITLE}>Download my data</div>
                <p className={ROW_NOTE}>JSON export.</p>
              </div>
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
            <div className={`${ROW_MAIN} basis-52`}>
              <Trash2
                className={`mt-[3px] h-[15px] w-[15px] shrink-0 ${DANGER_TEXT}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <div className={ROW_TITLE}>Erase my data</div>
                {erasureConfirmOpen ? (
                  <p
                    id="erasure-warning"
                    className="m-0 mt-0.5 text-[12px] leading-relaxed text-[var(--text-strong)]"
                  >
                    Erases chats, files, keys, and settings. You can&apos;t undo it. Logs stay 1
                    year.
                  </p>
                ) : (
                  <p className={ROW_NOTE}>Server and browser data.</p>
                )}
              </div>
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

          <div>
          <button
            type="button"
            aria-expanded={nomineeOpen}
            onClick={() => setNomineeOpen((prev) => !prev)}
            className="flex w-full cursor-pointer items-center justify-between gap-3 border-0 bg-transparent px-4 py-3 text-left transition-colors hover:bg-[var(--surface-inset)]"
          >
            <div className={ROW_MAIN}>
              <Users className={ROW_ICON} strokeWidth={1.75} aria-hidden="true" />
              <div className="min-w-0">
                <div className={ROW_TITLE}>Nominee (DPDP Rule 14)</div>
                <p className={ROW_NOTE}>
                  {nominee
                    ? `${nominee.nomineeName} · ${nominee.relationship} · ${nominee.contactEmail}`
                    : "Data rights representative."}
                </p>
              </div>
            </div>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform ${
                nomineeOpen ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>
          {nomineeOpen && (
            <form
              onSubmit={(event) => void handleSaveNominee(event)}
              className="grid gap-2.5 border-t border-[var(--border-weak)] px-4 pb-4 pt-3 sm:grid-cols-2"
              data-testid="dpdp-nominee-form"
            >
              <input
                type="text"
                required
                minLength={2}
                placeholder="Nominee full name"
                aria-label="Nominee full name"
                value={nomineeName}
                onChange={(event) => setNomineeName(event.target.value)}
                className={FIELD}
              />
              <input
                type="text"
                required
                minLength={2}
                placeholder="Relationship (e.g. Spouse, Parent)"
                aria-label="Nominee relationship"
                value={nomineeRelation}
                onChange={(event) => setNomineeRelation(event.target.value)}
                className={FIELD}
              />
              <input
                type="email"
                required
                placeholder="Nominee email"
                aria-label="Nominee email"
                value={nomineeEmail}
                onChange={(event) => setNomineeEmail(event.target.value)}
                className={FIELD}
              />
              <input
                type="tel"
                placeholder="Phone (optional)"
                aria-label="Nominee phone"
                value={nomineePhone}
                onChange={(event) => setNomineePhone(event.target.value)}
                className={FIELD}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
                <span className="text-[11.5px] text-[var(--text-muted)]">
                  {nomineeFeedback ?? ""}
                </span>
                <button type="submit" disabled={nomineeSaving} className={PILL_INK}>
                  {nomineeSaving ? "Saving…" : "Save nominee"}
                </button>
              </div>
            </form>
          )}
        </div>

        <div>
          <button
            type="button"
            aria-expanded={grievancesOpen}
            onClick={() => setGrievancesOpen((prev) => !prev)}
            className="flex w-full cursor-pointer items-center justify-between gap-3 border-0 bg-transparent px-4 py-3 text-left transition-colors hover:bg-[var(--surface-inset)]"
          >
            <div className={ROW_MAIN}>
              <MessageSquareWarning className={ROW_ICON} strokeWidth={1.75} aria-hidden="true" />
              <div className="min-w-0">
                <div className={ROW_TITLE}>Grievance redressal</div>
                <p className={ROW_NOTE}>
                  {tickets.length > 0
                    ? `${tickets.length} ${tickets.length === 1 ? "ticket" : "tickets"} · 90-day SLA`
                    : "90-day DPDP SLA."}
                </p>
              </div>
            </div>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform ${
                grievancesOpen ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>
          {grievancesOpen && (
            <div className="space-y-3 border-t border-[var(--border-weak)] px-4 pb-4 pt-3">
              {tickets.length > 0 && (
                <ul className="m-0 list-none space-y-2 p-0">
                  {tickets.map((ticket) => (
                    <li
                      key={ticket.id}
                      className="rounded-xl bg-[var(--surface-inset)] px-3 py-2 text-[12px]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          {ticket.id} · {ticket.category}
                        </span>
                        <span className="tabular-nums text-[11px] text-[var(--text-strong)]">
                          {ticket.status}
                          {ticket.sla
                            ? ticket.sla.overdue
                              ? " · Overdue"
                              : ` · ${ticket.sla.daysRemaining}d left`
                            : ""}
                        </span>
                      </div>
                      <p className="m-0 mt-1 text-[var(--text-strong)]">{ticket.summary}</p>
                    </li>
                  ))}
                </ul>
              )}
              <form
                onSubmit={(event) => void handleSubmitGrievance(event)}
                className="flex flex-col gap-2.5"
                data-testid="dpdp-grievance-form"
              >
                <select
                  aria-label="Grievance category"
                  value={grievanceCategory}
                  onChange={(event) => setGrievanceCategory(event.target.value as GrievanceCategory)}
                  className={FIELD}
                >
                  {GRIEVANCE_CATEGORIES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <textarea
                  rows={2}
                  minLength={8}
                  required
                  placeholder="Describe your privacy concern or request (min 8 characters)…"
                  aria-label="Grievance summary"
                  value={grievanceSummary}
                  onChange={(event) => setGrievanceSummary(event.target.value)}
                  className="w-full rounded-xl border-0 bg-[var(--surface-inset)] px-3 py-2 text-[12.5px] text-[var(--text-strong)] outline-none placeholder:text-[var(--text-muted)] focus-visible:ring-1 focus-visible:ring-[var(--border-weak)]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11.5px] text-[var(--text-muted)]">
                    {grievanceFeedback ?? ""}
                  </span>
                  <button type="submit" disabled={grievanceSaving} className={PILL_INK}>
                    {grievanceSaving ? "Submitting…" : "Submit grievance"}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
      {actionMessage && (
        <p role="status" className="m-0 px-1 text-[12px] text-[var(--text-strong)]">
          {actionMessage}
        </p>
      )}
    </div>
    </section>
  );
};
