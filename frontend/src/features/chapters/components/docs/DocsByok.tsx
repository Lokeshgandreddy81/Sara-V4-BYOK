import React from "react";
import { docProviders } from "../../data/docsContent";

export const DocsByok: React.FC = () => {
  return (
    <section id="security" className="scroll-mt-28 border-t border-neutral-200/80 py-9">
      <span id="keys-byok" className="scroll-mt-28" />
      <h2 className="font-serif text-[23px] font-normal leading-tight tracking-[-0.02em] text-neutral-950">
        Keys &amp; privacy
      </h2>
      <p className="mt-3 text-[14px] leading-6 text-neutral-600">
        Use your own provider key. Signed in, saved keys are encrypted at rest in your account vault
        and decrypted only for outbound requests. Signed out, keys stay in this tab&rsquo;s memory
        and are never written to browser storage. Paid models never fall back to server credentials;
        only catalog models priced at $0/M may use the operator&rsquo;s OpenRouter free-tier key
        (OPENROUTER_FREE_API_KEY) when you have not connected your own.
      </p>
      <p id="keys-providers" className="mt-2 scroll-mt-28 text-[14px] leading-6 text-neutral-600">
        Supported providers ({docProviders.length}): {docProviders.join(", ")}. The model list is a
        reviewed snapshot of the public models.dev catalog plus Sara&rsquo;s curated models.
        Providers with per-account endpoints, such as Cloudflare Workers AI, also need your
        endpoint.
      </p>
      <p className="mt-2 text-[14px] leading-6 text-neutral-600">
        Text PDFs are parsed locally when possible. Scanned pages may be sent to your selected
        vision provider.
      </p>
    </section>
  );
};
