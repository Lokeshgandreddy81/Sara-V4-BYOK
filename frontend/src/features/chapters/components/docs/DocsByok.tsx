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
        Use your own provider key. Keys need an account and are stored encrypted in your vault; they
        are decrypted only for outbound requests to the endpoint saved with them, and are never sent
        back to the browser. Changing a saved key&rsquo;s endpoint requires entering the key again.
        Sara has no server-owned provider keys: every model, including the $0/M free models, runs on
        your own key. Free models need your OpenRouter key.
      </p>
      <p id="keys-connectors" className="mt-2 scroll-mt-28 text-[14px] leading-6 text-neutral-600">
        Connectors work the same way. Web search needs your own Tavily, Brave Search or Serper key.
        MCP tools come from servers you connect in Customize &rarr; Connectors: pick one from the
        directory (GitHub, Linear, Notion, Sentry, Supabase, Stripe and more) or add any server by
        URL, then sign in with your account or paste a token. A few servers, such as Asana and the
        Google Workspace apps (Gmail, Drive, Calendar, Docs, Sheets, Slides, Chat and Tasks), need
        you to create your own OAuth app first; Sara shows the redirect URL to register. Google apps
        use your own Google Cloud project, so Google&rsquo;s quotas apply to your project. When
        Google asks to confirm an action, such as sending mail, Sara shows that question in its
        approval prompt and sends your answer back. Sign-ins and tokens are stored encrypted in your
        vault, checked before they are saved, and never sent back to the browser. Plugins add
        workflows that use those connectors and also guide your scheduled tasks; they never run
        code. Connector tools run only in chats, where you can approve them; in a multi-agent chat
        or in Teamwork, Sara can hand them to the specialists that need them, and each of their tool
        calls still asks you first. Sara has no search key or tool server of its own.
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
