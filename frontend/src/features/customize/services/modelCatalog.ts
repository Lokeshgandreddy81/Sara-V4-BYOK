import { useEffect, useSyncExternalStore } from "react";
import { getChatModels, loadModelCatalog } from "@charan-interiors/contracts";

const listeners = new Set<() => void>();
let catalog = { models: getChatModels(), failed: false };
let loading: Promise<void> | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getCatalog() {
  return catalog;
}

// All mounted pickers see the same update, including ones that only show curated models initially.
export function ensureModelCatalog() {
  return (loading ??= loadModelCatalog()
    .then(() => {
      catalog = { models: getChatModels(), failed: false };
    })
    .catch(() => {
      loading = undefined;
      catalog = { ...catalog, failed: true };
    })
    .finally(() => {
      for (const listener of listeners) listener();
    }));
}

export function useModelCatalog(enabled = true) {
  const snapshot = useSyncExternalStore(subscribe, getCatalog, getCatalog);
  useEffect(() => {
    if (enabled) void ensureModelCatalog();
  }, [enabled]);
  return snapshot;
}
