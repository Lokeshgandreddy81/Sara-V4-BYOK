import React, { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ShieldCheck, Mail, Globe, UserCheck } from "lucide-react";

export const PrivacyPolicyPage: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.title = "Privacy Policy - Sara";
    containerRef.current?.scrollTo({ top: 0, behavior: "instant" });
    window.scrollTo(0, 0);

    const origBg = document.body.style.backgroundColor;
    document.body.style.backgroundColor = "#000000";
    return () => {
      document.body.style.backgroundColor = origBg;
    };
  }, []);

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      className="legal-scroll-container bg-black text-white antialiased selection:bg-neutral-800 selection:text-white focus:outline-none"
    >
      <div className="mx-auto max-w-4xl px-6 py-16 sm:py-20 pb-28 sm:pb-36">
        {/* Top Navigation Row */}
        <div className="mb-10 flex flex-wrap items-center justify-between gap-4">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm font-light text-white/70 transition-opacity hover:opacity-100 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Sara</span>
          </Link>

          <div className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] p-1 text-xs font-light">
            <span className="rounded-full bg-white/15 px-3 py-1 font-medium text-white">
              Privacy Policy
            </span>
            <Link
              to="/terms"
              className="rounded-full px-3 py-1 text-white/60 transition-colors hover:text-white"
            >
              Terms of Service
            </Link>
          </div>
        </div>

        {/* Header */}
        <header className="mb-12">
          <h1 className="text-4xl font-light tracking-tight text-white sm:text-5xl mb-4">
            Privacy Policy
          </h1>
          <p className="text-base font-light text-white/70 sm:text-lg">
            Last updated: December 29, 2026
          </p>
        </header>

        {/* Commitment Highlight Callout */}
        <div className="mb-12 rounded-2xl border border-white/10 bg-white/[0.03] p-6 backdrop-blur-sm sm:p-7">
          <div className="flex items-start gap-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-medium tracking-tight text-white">
                Sara Never Trains Models on Your Data
              </h2>
              <p className="text-sm font-light leading-relaxed text-white/70">
                Sara (<span className="text-white/90">tosara.in</span>) does not train AI models on
                your chats, code, uploaded PDFs, notes, or memories. Because Sara is Bring Your Own
                Key (BYOK), inference requests are sent to the AI provider and API tier connected to
                your own key — that provider&apos;s retention and training terms govern its API.
              </p>
            </div>
          </div>
        </div>

        {/* Policy Content Sections */}
        <div className="space-y-12 max-sm:[overflow-wrap:anywhere]">
          {/* Section: Introduction */}
          <section className="space-y-3">
            <h2 className="text-2xl font-light tracking-tight text-white">Your Privacy Matters</h2>
            <p className="font-light leading-relaxed text-white/80">
              Sara (
              <a href="https://tosara.in" className="underline hover:text-white">
                tosara.in
              </a>
              ) is designed to keep your workspace transparent and under your control. This Privacy
              Policy explains what data Sara actually stores, how it is protected, how BYOK model
              calls work, and how you can exercise your rights in-app — including under India&apos;s
              Digital Personal Data Protection (DPDP) Act, 2023 and DPDP Rules, 2025.
            </p>
          </section>

          {/* Section 1: Information We Collect */}
          <section className="space-y-5">
            <h2 className="text-2xl font-light tracking-tight text-white">
              1. Information We Collect
            </h2>

            <div className="space-y-3">
              <h3 className="text-xl font-light tracking-tight text-white/95">
                Information You Provide
              </h3>
              <ul className="ml-4 list-disc space-y-2 font-light text-white/80">
                <li>
                  <strong className="font-medium text-white">Account Information:</strong> Your
                  name, email address, avatar, authentication session (via Supabase Auth with Google
                  OAuth or email sign-in), and workspace preferences.
                </li>
                <li>
                  <strong className="font-medium text-white">Workspace &amp; Study Data:</strong>{" "}
                  Conversations, prompts, uploaded documents and PDFs, extracted chapter text and
                  embeddings, notes, flashcards, coding challenge sessions, memories, and artifacts.
                </li>
                <li>
                  <strong className="font-medium text-white">BYOK Provider Keys:</strong> API keys
                  you choose to connect are stored encrypted at rest using AES-256-GCM envelope
                  encryption and decrypted only when fulfilling your model requests.
                </li>
                <li>
                  <strong className="font-medium text-white">Privacy &amp; Support Records:</strong>{" "}
                  Consent choices, 18+ age attestation, optional DPDP Rule 14 nominee details,
                  grievance tickets, and support correspondence.
                </li>
              </ul>
            </div>

            <div className="space-y-3 pt-2">
              <h3 className="text-xl font-light tracking-tight text-white/95">
                Operational Logs
              </h3>
              <p className="font-light leading-relaxed text-white/80">
                Sara records basic operational telemetry on the server — request IDs, HTTP status
                codes, latency, token usage counts for your own spend ledger, and error logs — to
                keep the service reliable and prevent abuse. Sara does{" "}
                <strong className="font-medium text-white">not</strong> run third-party advertising
                trackers or behavioral analytics scripts.
              </p>
            </div>
          </section>

          {/* Section 2: How BYOK & Optional PII Redaction Work */}
          <section className="space-y-3">
            <h2 className="text-2xl font-light tracking-tight text-white">
              2. BYOK Inference &amp; Pre-BYOK PII Redaction
            </h2>
            <ul className="ml-4 list-disc space-y-2 font-light text-white/80">
              <li>
                <strong className="font-medium text-white">Your Provider, Your Terms:</strong> When
                you send a prompt, Sara forwards the necessary context to the AI provider associated
                with your selected API key or connected account. Retention, logging, and training
                commitments for that request depend on the provider and API tier you chose (for
                example, paid vs. free API tiers).
              </li>
              <li>
                <strong className="font-medium text-white">Opt-In PII Redaction:</strong> You can
                enable <strong className="font-medium text-white">Pre-BYOK PII redaction</strong> in{" "}
                <em>Settings → Privacy</em>. When turned on, Sara replaces detected personal
                identifiers (emails, phone numbers, Aadhaar, PAN, and card numbers) with ephemeral
                placeholders on the wire to the model provider and restores them when the response
                returns.
              </li>
              <li>
                <strong className="font-medium text-white">Images Require Confirmation:</strong>{" "}
                Images and scanned PDF pages cannot be redacted automatically. While PII redaction
                is enabled, Sara blocks requests containing images until you explicitly confirm
                sending them unredacted.
              </li>
            </ul>
          </section>

          {/* Section 3: Information Sharing */}
          <section className="space-y-3">
            <h2 className="text-2xl font-light tracking-tight text-white">
              3. Information Sharing
            </h2>
            <p className="font-light leading-relaxed text-white/80">
              <strong className="font-medium text-white">
                We do not sell, rent, or trade your personal information.
              </strong>{" "}
              Data is shared only with:
            </p>
            <ul className="ml-4 list-disc space-y-2 font-light text-white/80">
              <li>
                <strong className="font-medium text-white">Core Infrastructure:</strong> Hosting and
                database providers used to run Sara (such as Vercel and Supabase for authentication,
                Postgres database storage, and file storage).
              </li>
              <li>
                <strong className="font-medium text-white">Providers &amp; Connectors You Pick:</strong>{" "}
                Your chosen BYOK LLM providers and any external MCP plugins or connectors you
                explicitly authorize.
              </li>
              <li>
                <strong className="font-medium text-white">Legal Obligations:</strong> When required
                by valid law, court order, or lawful government request.
              </li>
            </ul>
          </section>

          {/* Section 4: Data Security */}
          <section className="space-y-3">
            <h2 className="text-2xl font-light tracking-tight text-white">4. Data Security</h2>
            <ul className="ml-4 list-disc space-y-2 font-light text-white/80">
              <li>
                <strong className="font-medium text-white">Encryption:</strong> Traffic is encrypted
                in transit via HTTPS/TLS. Connected BYOK API keys are encrypted at rest with
                AES-256-GCM before storage.
              </li>
              <li>
                <strong className="font-medium text-white">Tenant Isolation:</strong> Account data,
                memories, files, and privacy records are scoped to your authenticated user ID.
              </li>
              <li>
                <strong className="font-medium text-white">Account Guardrails:</strong> Requests
                verify your active user identity and enforce your recorded DPDP consent and age
                attestation state server-side.
              </li>
            </ul>
          </section>

          {/* Section 5: Your Rights & In-App Controls */}
          <section className="space-y-3">
            <h2 className="text-2xl font-light tracking-tight text-white">
              5. Your Rights &amp; Self-Service Controls
            </h2>
            <p className="font-light leading-relaxed text-white/80">
              Signed-in users can manage privacy controls directly inside Sara under{" "}
              <Link to="/chat" className="underline hover:text-white">
                Account menu → Privacy
              </Link>
              :
            </p>
            <ul className="ml-4 list-disc space-y-2 font-light text-white/80">
              <li>
                <strong className="font-medium text-white">Rule 3 Privacy Notice:</strong> Available
                in English and all 22 Eighth Schedule Indian languages.
              </li>
              <li>
                <strong className="font-medium text-white">Purpose-Specific Consent:</strong>{" "}
                Enforced server-side controls to grant or withdraw BYOK AI inference and workspace
                memory/file search consent at any time.
              </li>
              <li>
                <strong className="font-medium text-white">Export (Data Portability):</strong>{" "}
                One-click download of your account records, chats, memories, files metadata,
                consents, audit logs, and grievances as JSON (<code>sara-my-data.json</code>).
              </li>
              <li>
                <strong className="font-medium text-white">Immediate Erasure:</strong> One-click
                deletion of your database rows, stored files, saved keys, and local browser data,
                followed by sign-out.
              </li>
              <li>
                <strong className="font-medium text-white">Nominee Designation (Rule 14):</strong>{" "}
                Designate a nominee who can exercise your data rights in the event of incapacity or
                death.
              </li>
              <li>
                <strong className="font-medium text-white">Grievance Redressal (90-Day SLA):</strong>{" "}
                File and track privacy complaints inside the app against the statutory 90-day DPDP
                resolution timeline.
              </li>
            </ul>
          </section>

          {/* Section 6: Cookies and Local Storage */}
          <section className="space-y-3">
            <h2 className="text-2xl font-light tracking-tight text-white">
              6. Cookies &amp; Browser Storage
            </h2>
            <p className="font-light leading-relaxed text-white/80">
              Sara uses strictly necessary cookies and local browser storage to keep you signed in,
              remember UI theme and workspace preferences, and cache your PII redaction choice so it
              applies immediately on send. We do not use cross-site advertising cookies.
            </p>
          </section>

          {/* Section 7: Data Retention */}
          <section className="space-y-3">
            <h2 className="text-2xl font-light tracking-tight text-white">7. Data Retention</h2>
            <ul className="ml-4 list-disc space-y-2 font-light text-white/80">
              <li>
                <strong className="font-medium text-white">Workspace Data:</strong> Retained until
                you delete it or trigger <em>Erase my data</em> in Privacy settings, which deletes
                mutable database rows and uploaded files immediately.
              </li>
              <li>
                <strong className="font-medium text-white">Statutory Audit Proof:</strong> Proof of
                consents, data export/erasure requests, and grievance tickets is retained for{" "}
                <strong className="font-medium text-white">1 year</strong> as required under India
                DPDP Rules, 2025.
              </li>
            </ul>
          </section>

          {/* Section 8: Children's Privacy */}
          <section className="space-y-3">
            <h2 className="text-2xl font-light tracking-tight text-white">
              8. Children&apos;s Privacy (18+ Only)
            </h2>
            <p className="font-light leading-relaxed text-white/80">
              Sara is intended for users aged 18 and older under India DPDP Act 2023 Section 9.
              Accounts marked under 18 in the in-app age check are blocked server-side from cloud AI
              processing. If you believe a minor created an account, contact{" "}
              <a
                href="mailto:privacy@tosara.in"
                className="underline hover:text-white transition-colors"
              >
                privacy@tosara.in
              </a>{" "}
              and we will remove it promptly.
            </p>
          </section>

          {/* Section 9: Changes to This Policy */}
          <section className="space-y-3">
            <h2 className="text-2xl font-light tracking-tight text-white">
              9. Changes to This Policy
            </h2>
            <p className="font-light leading-relaxed text-white/80">
              We may update this policy as Sara evolves. Material changes will be reflected by the
              &ldquo;Last updated&rdquo; date above and, where required, an in-app notice.
            </p>
          </section>

          {/* Section 10: Contact Us */}
          <section className="space-y-4">
            <h2 className="text-2xl font-light tracking-tight text-white">10. Contact Us</h2>
            <ul className="space-y-2 font-light text-white/80">
              <li className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-white/60" />
                <span>Privacy &amp; Grievances:</span>
                <a
                  href="mailto:privacy@tosara.in"
                  className="underline hover:text-white transition-colors"
                >
                  privacy@tosara.in
                </a>
              </li>
              <li className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-white/60" />
                <span>General Support:</span>
                <a
                  href="mailto:support@tosara.in"
                  className="underline hover:text-white transition-colors"
                >
                  support@tosara.in
                </a>
              </li>
              <li className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-white/60" />
                <span>Website:</span>
                <a
                  href="https://tosara.in"
                  className="underline hover:text-white transition-colors"
                >
                  tosara.in
                </a>
              </li>
            </ul>
          </section>
        </div>

        {/* Footer Note */}
        <div className="mt-16 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-8 text-center text-sm font-light text-white/50 sm:flex-row sm:text-left">
          <div>&copy; 2026 Sara &middot; tosara.in</div>
          <div>Accurate to the controls implemented inside Sara.</div>
        </div>
      </div>
    </div>
  );
};

export default PrivacyPolicyPage;
