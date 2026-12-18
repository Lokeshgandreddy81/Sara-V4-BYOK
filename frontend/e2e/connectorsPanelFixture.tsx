import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { ConnectorsPanel } from "../src/features/customize/components/ConnectorsPanel";

function ConnectorsFixtureApp(): React.ReactElement {
  const [searchQuery, setSearchQuery] = useState("");
  return (
    <main className="mx-auto max-w-7xl bg-white p-8 text-neutral-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-2xl">Connectors</h1>
        <input
          type="search"
          aria-label="Search connectors"
          placeholder="Search connectors"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          className="h-9 w-64 rounded-xl bg-neutral-50 px-3 text-[13px] text-neutral-900 outline-none focus:ring-2 focus:ring-neutral-900/40"
        />
      </div>
      <ConnectorsPanel userId="e2e-user" searchQuery={searchQuery} onSignIn={() => undefined} />
    </main>
  );
}

export function mountConnectorsPanelFixture(container: HTMLElement): void {
  createRoot(container).render(<ConnectorsFixtureApp />);
}
