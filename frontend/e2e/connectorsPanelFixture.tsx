import React from "react";
import { createRoot } from "react-dom/client";
import { ConnectorsPanel } from "../src/features/customize/components/ConnectorsPanel";

export function mountConnectorsPanelFixture(container: HTMLElement): void {
  createRoot(container).render(
    <main className="mx-auto max-w-5xl bg-white p-8 text-neutral-900">
      <h1 className="font-serif text-2xl">Connectors</h1>
      <ConnectorsPanel userId="e2e-user" onSignIn={() => undefined} />
    </main>
  );
}
