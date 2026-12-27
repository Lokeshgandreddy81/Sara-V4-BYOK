import assert from "node:assert/strict";
import test from "node:test";
import { createElement, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { getModelMeta } from "@charan-interiors/contracts";
import { ensureModelCatalog } from "../../customize/services/modelCatalog";
import {
  ModelCatalogModal,
  buildModelCatalogProviderOptions,
  buildModelCatalogSections,
} from "./ModelCatalogModal.js";

test("buildModelCatalogSections merges OpenRouter curated, catalog, and live models into one section without duplicates", () => {
  const withoutOpenRouter = buildModelCatalogSections({
    hasKey: (provider) => provider === "google",
    hasAccessToFreeModels: false,
    query: "",
    filter: "all",
  });

  const openRouterWithoutKey = withoutOpenRouter.find((section) => section.id === "openrouter");
  assert.equal(openRouterWithoutKey?.label, "OpenRouter");
  assert.equal(openRouterWithoutKey?.connected, false);
  assert.equal(openRouterWithoutKey?.collapsed, true);

  const freeWithoutKey = buildModelCatalogSections({
    hasKey: (provider) => provider === "google",
    hasAccessToFreeModels: false,
    query: "",
    filter: "free",
  });
  const freeOpenRouterSections = freeWithoutKey.filter((section) => section.id === "openrouter");
  assert.equal(freeOpenRouterSections.length, 1);
  assert.equal(freeOpenRouterSections[0]?.label, "OpenRouter");
  assert.equal(freeOpenRouterSections[0]?.connected, false);
  assert.equal(freeOpenRouterSections[0]?.collapsed, false);

  const connectedWithoutOpenRouter = buildModelCatalogSections({
    hasKey: (provider) => provider === "google",
    hasAccessToFreeModels: false,
    query: "",
    filter: "connected",
  });
  assert.deepEqual(
    connectedWithoutOpenRouter.map((section) => section.id),
    ["google"]
  );

  const withLiveDiscovery = buildModelCatalogSections({
    hasKey: (provider) => provider === "custom" || provider === "openrouter",
    hasAccessToFreeModels: true,
    discoveredModelsByProvider: {
      custom: [
        {
          id: "nvidia/nemotron-3.5-lightning:free",
          name: "NVIDIA: Nemotron 3.5 Lightning",
          isFree: true,
        },
        { id: "vendor/live-free-test:free", name: "Live Free Test", isFree: true },
        { id: "vendor/live-paid-test", name: "Live Paid Test", isFree: false },
      ],
      openrouter: [
        {
          id: "nvidia/nemotron-3-ultra-550b-a55b:free",
          name: "NVIDIA: Nemotron 3 Ultra",
          isFree: true,
        },
        { id: "vendor/live-free-test:free", name: "Live Free Test", isFree: true },
      ],
    },
    query: "",
    filter: "connected",
  });
  assert.deepEqual(
    withLiveDiscovery.map((section) => section.id),
    ["openrouter"]
  );
  assert.equal(withLiveDiscovery[0]?.label, "OpenRouter");
  assert.equal(withLiveDiscovery[0]?.connected, true);
  assert.deepEqual(
    withLiveDiscovery[0]?.discoveredModels.map((item) => item.id),
    ["vendor/live-free-test:free", "vendor/live-paid-test"]
  );
  const openRouterUpstreamIds = withLiveDiscovery[0]!.models.map(
    (model) => getModelMeta(model.id).upstreamModelId
  );
  assert.equal(new Set(openRouterUpstreamIds).size, openRouterUpstreamIds.length);
  assert.equal(
    openRouterUpstreamIds.filter((id) => id === "nvidia/nemotron-3.5-lightning:free").length,
    1
  );

  const freeOnly = buildModelCatalogSections({
    hasKey: (provider) => provider === "custom" || provider === "openrouter",
    hasAccessToFreeModels: true,
    discoveredModelsByProvider: {
      custom: [
        {
          id: "nvidia/nemotron-3.5-lightning:free",
          name: "NVIDIA: Nemotron 3.5 Lightning",
          isFree: true,
        },
        { id: "vendor/live-free-test:free", name: "Live Free Test", isFree: true },
        { id: "vendor/live-paid-test", name: "Live Paid Test", isFree: false },
      ],
    },
    query: "",
    filter: "free",
  });
  assert.equal(freeOnly.filter((section) => section.id === "openrouter").length, 1);
  assert.equal(freeOnly[0]?.id, "openrouter");
  assert.deepEqual(
    freeOnly[0]?.discoveredModels.map((item) => item.id),
    ["vendor/live-free-test:free"]
  );
});

test("buildModelCatalogSections omits retired provider models from chat choices", () => {
  const sections = buildModelCatalogSections({
    hasKey: (provider) => provider === "github-models",
    customModel: { modelId: "openai/gpt-4o", provider: "github-models" },
    discoveredModelsByProvider: {
      "github-models": [{ id: "openai/gpt-4o", name: "GPT-4o" }],
    },
    query: "",
    filter: "all",
  });

  assert.ok(sections.every((section) => section.providerId !== "github-models"));
  assert.ok(
    sections.every((section) =>
      section.discoveredModels.every((model) => model.id !== "openai/gpt-4o")
    )
  );
});

test("buildModelCatalogSections does not promote Perplexity Agent API listings to chat choices", () => {
  const sections = buildModelCatalogSections({
    hasKey: (provider) => provider === "perplexity",
    customModel: { modelId: "my-existing-sonar-model", provider: "perplexity" },
    discoveredModelsByProvider: {
      perplexity: [{ id: "perplexity/sonar", name: "Sonar" }],
    },
    query: "",
    filter: "all",
  });
  const perplexity = sections.find((section) => section.providerId === "perplexity");

  assert.deepEqual(perplexity?.discoveredModels, []);
  assert.equal(perplexity?.customModelId, "my-existing-sonar-model");
  assert.doesNotMatch(JSON.stringify(perplexity), /perplexity\/sonar/);
});

test("buildModelCatalogSections respects connected filter and search query", () => {
  const connectedOnlyWithoutFree = buildModelCatalogSections({
    hasKey: (provider) => provider === "google",
    query: "",
    filter: "connected",
  });

  assert.deepEqual(
    connectedOnlyWithoutFree.map((section) => section.id),
    ["google"]
  );

  const connectedOnlyWithFree = buildModelCatalogSections({
    hasKey: (provider) => provider === "google",
    hasAccessToFreeModels: true,
    query: "",
    filter: "connected",
  });

  assert.deepEqual(
    connectedOnlyWithFree.map((section) => section.id),
    ["google", "openrouter"]
  );

  const filteredByQuery = buildModelCatalogSections({
    hasKey: () => false,
    query: "gemini-3.5-flash-lite",
    filter: "all",
  });
  // Other hosts of the same model also match; the first-party provider leads by catalog order.
  assert.equal(filteredByQuery[0]?.id, "google");
  assert.ok(
    filteredByQuery[0]?.models.some((model) => model.id === "gemini-3.5-flash-lite"),
    "the curated Gemini entry matches"
  );
  assert.ok(filteredByQuery.every((section) => !section.collapsed));
});

test("ModelCatalogModal renders OpenCode-style grouped catalog with Google listing badges", () => {
  const markup = renderToStaticMarkup(
    createElement(ModelCatalogModal, {
      selectedModel: "gemini-3.5-flash-lite",
      hasKey: (provider) => provider === "google",
      googleModelAvailability: {
        "gemini-3.5-flash-lite": true,
        "gemini-3.8-flash": false,
      },
      isCheckingGoogleModels: false,
      modalRef: createRef<HTMLElement>(),
      closeButtonRef: createRef<HTMLButtonElement>(),
      onSelectModel: () => {},
      onClose: () => {},
    })
  );

  assert.match(markup, /Search models or providers…/);
  assert.doesNotMatch(markup, /Catalog checked/);
  assert.match(markup, /Listed/);
  assert.match(markup, /Not listed/);
  assert.match(markup, /Key required/);
});

test("buildModelCatalogSections lists the configured custom model under its provider", () => {
  const customModel = { modelId: "deepseek/house-tuned-r9", provider: "deepseek" as const };
  const connected = buildModelCatalogSections({
    hasKey: (provider) => provider === "deepseek",
    customModel,
    query: "",
    filter: "connected",
  });
  const deepseek = connected.find((section) => section.id === "deepseek");
  assert.equal(deepseek?.customModelId, "deepseek/house-tuned-r9");
  // Only the section for the custom model's provider carries it.
  assert.equal(
    connected.filter((section) => section.customModelId).length,
    1,
    "custom model must appear exactly once"
  );

  const searched = buildModelCatalogSections({
    hasKey: (provider) => provider === "deepseek",
    customModel,
    query: "house-tuned",
    filter: "all",
  });
  assert.deepEqual(
    searched.map((section) => [section.id, section.customModelId, section.models.length]),
    [["deepseek", "deepseek/house-tuned-r9", 0]]
  );

  // A custom id that duplicates a catalog upstream id shows once, as the catalog entry.
  const duplicate = buildModelCatalogSections({
    hasKey: () => true,
    customModel: { modelId: "deepseek-flash", provider: "deepseek" },
    query: "",
    filter: "all",
  });
  assert.equal(duplicate.find((section) => section.id === "deepseek")?.customModelId, undefined);
});

test("buildModelCatalogSections matches catalog models by their upstream model id", () => {
  const sections = buildModelCatalogSections({
    hasKey: () => false,
    query: "deepseek-flash",
    filter: "all",
  });
  assert.deepEqual(
    [sections[0]?.id, sections[0]?.models.map((model) => model.id)],
    ["deepseek", ["deepseek-v4.1-flash"]]
  );
});

test("ModelCatalogModal shows the custom entry and a Connect key CTA only when wired", () => {
  const baseProps = {
    selectedModel: "custom-model" as const,
    selectedCustomModel: "deepseek/house-tuned-r9",
    selectedCustomProvider: "deepseek" as const,
    hasKey: (provider: string) => provider === "deepseek",
    googleModelAvailability: {},
    isCheckingGoogleModels: false,
    modalRef: createRef<HTMLElement>(),
    closeButtonRef: createRef<HTMLButtonElement>(),
    onSelectModel: () => {},
    onClose: () => {},
  };
  const withCta = renderToStaticMarkup(
    createElement(ModelCatalogModal, { ...baseProps, onConnectProvider: () => {} })
  );
  assert.match(withCta, /deepseek\/house-tuned-r9/);
  assert.match(withCta, /Custom/);
  assert.match(withCta, /Connect key/);

  const withoutCta = renderToStaticMarkup(createElement(ModelCatalogModal, baseProps));
  assert.doesNotMatch(withoutCta, /Connect key/);
});

test("buildModelCatalogSections lists the full 150+ model catalog with connected providers first", async () => {
  await ensureModelCatalog();
  const sections = buildModelCatalogSections({
    hasKey: (provider) => provider === "groq" || provider === "mistral",
    query: "",
    filter: "all",
  });
  const providerSections = sections.filter((section) => !section.isFree);
  const total = providerSections.reduce((count, section) => count + section.models.length, 0);
  assert.ok(total >= 150, `expected 150+ models, got ${total}`);
  assert.ok(providerSections.length >= 15, "most providers have a section");

  // Connected providers lead, in catalog order, and stay open.
  assert.deepEqual(
    providerSections
      .slice(0, 2)
      .map((section) => [section.id, section.connected, section.collapsed]),
    [
      ["groq", true, false],
      ["mistral", true, false],
    ]
  );
  // Every unconnected provider starts folded while browsing.
  assert.ok(
    providerSections.slice(2).every((section) => !section.connected && section.collapsed),
    "unconnected providers are folded"
  );
});

test("buildModelCatalogSections keeps the selected model's provider open and unfolds on search", async () => {
  await ensureModelCatalog();
  const browsing = buildModelCatalogSections({
    hasKey: () => false,
    selectedModel: "gemini-3.8-flash",
    query: "",
    filter: "all",
  });
  assert.equal(browsing.find((section) => section.id === "google")?.collapsed, false);
  assert.equal(browsing.find((section) => section.id === "anthropic")?.collapsed, true);

  // Search reaches every provider: by provider name, display name, and upstream ID.
  const byProvider = buildModelCatalogSections({
    hasKey: () => false,
    query: "fireworks",
    filter: "all",
  });
  assert.ok(byProvider.some((section) => section.id === "fireworks" && section.models.length > 0));
  assert.ok(byProvider.every((section) => !section.collapsed));

  const byUpstream = buildModelCatalogSections({
    hasKey: () => false,
    query: "meta-llama/",
    filter: "all",
  });
  assert.ok(byUpstream.some((section) => section.id === "openrouter"));
  assert.ok(
    byUpstream.every((section) =>
      section.models.every((model) =>
        `${model.id} ${model.name}`.toLowerCase().includes("meta-llama/")
      )
    )
  );
});

test("ModelCatalogModal folds unconnected providers behind a count toggle", async () => {
  await ensureModelCatalog();
  const markup = renderToStaticMarkup(
    createElement(ModelCatalogModal, {
      selectedModel: "gemini-3.8-flash",
      hasKey: (provider) => provider === "google",
      googleModelAvailability: null,
      isCheckingGoogleModels: false,
      modalRef: createRef<HTMLElement>(),
      closeButtonRef: createRef<HTMLButtonElement>(),
      onSelectModel: () => {},
      onConnectProvider: () => {},
      onClose: () => {},
    })
  );
  assert.match(markup, /aria-label="Show Groq models"/);
  assert.match(markup, /aria-expanded="false"/);
  // Folded sections keep their Connect key CTA but render no model rows.
  assert.match(markup, /aria-label="Connect Groq key"/);
  assert.doesNotMatch(markup, /aria-label="Llama 3\.3 70B"/);
  // The connected provider renders its models directly.
  assert.match(markup, /Gemini 3\.8 Flash/);
});

test("ModelCatalogModal renders strictly one OpenRouter block across all filters and mixed-case live IDs", async () => {
  await ensureModelCatalog();
  const discoveredModelsByProvider = {
    custom: [
      {
        id: "NVIDIA/Nemotron-3.5-Lightning:free",
        name: "NVIDIA: Nemotron 3.5 Lightning",
        isFree: true,
      },
      { id: "google/gemma-4-26b-a4b-it:free", name: "Google: Gemma 4 26B A4B", isFree: true },
      { id: "liquid/lfm-3-1.7b:free", name: "LiquidAI: LFM3-1.7B", isFree: true },
      { id: "vendor/unique-live:free", name: "Vendor Unique Live", isFree: true },
    ],
    openrouter: [
      {
        id: "nvidia/nemotron-3-ultra-550b-a55b:free",
        name: "NVIDIA: Nemotron 3 Ultra",
        isFree: true,
      },
      { id: "VENDOR/UNIQUE-LIVE:FREE", name: "Vendor Unique Live", isFree: true },
    ],
  };

  for (const filter of ["all", "free", "paid", "connected"] as const) {
    for (const query of ["", "openrouter", "nemotron"]) {
      const sections = buildModelCatalogSections({
        hasKey: (provider) => provider === "custom" || provider === "openrouter",
        hasAccessToFreeModels: true,
        discoveredModelsByProvider,
        query,
        filter,
      });
      const openRouterSections = sections.filter((section) =>
        section.label.toLowerCase().includes("openrouter")
      );
      assert.ok(
        openRouterSections.length <= 1,
        `expected <= 1 OpenRouter section for filter=${filter} query=${query}, got ${openRouterSections.length}`
      );
      for (const section of openRouterSections) {
        const upstreamIds = section.models.map((m) =>
          getModelMeta(m.id).upstreamModelId.trim().toLowerCase()
        );
        assert.equal(new Set(upstreamIds).size, upstreamIds.length);
        const liveIds = section.discoveredModels.map((item) => item.id.trim().toLowerCase());
        assert.equal(new Set(liveIds).size, liveIds.length);
        assert.ok(liveIds.every((id) => !upstreamIds.includes(id)));
      }
    }
  }

  const markup = renderToStaticMarkup(
    createElement(ModelCatalogModal, {
      selectedModel: "openrouter-nemotron-3.5-lightning-free",
      hasKey: (provider) => provider === "custom" || provider === "openrouter",
      hasAccessToFreeModels: true,
      discoveredModelsByProvider,
      googleModelAvailability: null,
      isCheckingGoogleModels: false,
      modalRef: createRef<HTMLElement>(),
      closeButtonRef: createRef<HTMLButtonElement>(),
      onSelectModel: () => {},
      onSelectDiscoveredModel: () => {},
      onClose: () => {},
    })
  );
  assert.equal((markup.match(/aria-label="OpenRouter models"/g) ?? []).length, 1);
  assert.equal((markup.match(/>OpenRouter</g) ?? []).length, 1);
});

test("providerFilter composes accurately with tier filter, connected filter, and search", async () => {
  await ensureModelCatalog();
  const discoveredModelsByProvider = {
    openrouter: [
      { id: "vendor/live-free:free", name: "Live Free", isFree: true },
      { id: "vendor/live-paid", name: "Live Paid", isFree: false },
    ],
  };

  const options = buildModelCatalogProviderOptions({
    hasKey: (provider) =>
      provider === "custom" || provider === "openrouter" || provider === "google",
    hasAccessToFreeModels: true,
  });
  assert.equal(options.filter((opt) => opt.id === "openrouter").length, 1);
  assert.equal(options.filter((opt) => opt.label.toLowerCase().includes("openrouter")).length, 1);
  assert.equal(options[0]?.id, "google");
  assert.equal(options[1]?.id, "openrouter");
  assert.ok(options[0]?.connected && options[1]?.connected);
  assert.ok(options.slice(2).every((opt) => !opt.connected));
  assert.ok(options.every((opt) => opt.id !== "github-models"));

  // Unconnected provider selected explicitly opens immediately with only its own models.
  const anthropicOnly = buildModelCatalogSections({
    hasKey: (provider) => provider === "google",
    query: "",
    filter: "all",
    providerFilter: "anthropic",
  });
  assert.deepEqual(
    anthropicOnly.map((section) => [section.id, section.collapsed]),
    [["anthropic", false]]
  );

  // Connected filter rejects an unconnected provider even when explicitly selected.
  const anthropicConnected = buildModelCatalogSections({
    hasKey: (provider) => provider === "google",
    query: "",
    filter: "connected",
    providerFilter: "anthropic",
  });
  assert.deepEqual(anthropicConnected, []);

  // Legacy "custom" normalizes to the single OpenRouter section.
  const openRouterFree = buildModelCatalogSections({
    hasKey: (provider) => provider === "openrouter",
    hasAccessToFreeModels: false,
    discoveredModelsByProvider,
    query: "",
    filter: "free",
    providerFilter: "custom",
  });
  assert.deepEqual(
    openRouterFree.map((section) => section.id),
    ["openrouter"]
  );
  assert.deepEqual(
    openRouterFree[0]?.discoveredModels.map((item) => item.id),
    ["vendor/live-free:free"]
  );
  assert.ok(
    openRouterFree[0]!.models.every((model) => {
      const meta = getModelMeta(model.id);
      return (
        meta.isFree === true ||
        meta.upstreamModelId.endsWith(":free") ||
        meta.upstreamModelId === "openrouter/free" ||
        (meta.pricing?.inputUsdPerMillion === 0 && meta.pricing?.outputUsdPerMillion === 0)
      );
    })
  );

  const openRouterPaid = buildModelCatalogSections({
    hasKey: (provider) => provider === "openrouter",
    hasAccessToFreeModels: false,
    discoveredModelsByProvider,
    query: "",
    filter: "paid",
    providerFilter: "openrouter",
  });
  assert.deepEqual(
    openRouterPaid.map((section) => section.id),
    ["openrouter"]
  );
  assert.deepEqual(
    openRouterPaid[0]?.discoveredModels.map((item) => item.id),
    ["vendor/live-paid"]
  );

  const googleFlash = buildModelCatalogSections({
    hasKey: (provider) => provider === "google" || provider === "openrouter",
    query: "flash",
    filter: "all",
    providerFilter: "google",
  });
  assert.deepEqual(
    googleFlash.map((section) => section.id),
    ["google"]
  );
  assert.ok(googleFlash[0]!.models.length > 0);
  assert.ok(googleFlash[0]!.models.every((model) => getModelMeta(model.id).provider === "google"));

  // Anthropic has no free models, so Anthropic + Free is cleanly empty.
  const anthropicFree = buildModelCatalogSections({
    hasKey: () => true,
    query: "",
    filter: "free",
    providerFilter: "anthropic",
  });
  assert.deepEqual(anthropicFree, []);

  // Modal renders the Provider filter dropdown beside the tier dropdown.
  const markup = renderToStaticMarkup(
    createElement(ModelCatalogModal, {
      selectedModel: "gemini-3.5-flash-lite",
      hasKey: (provider) => provider === "google" || provider === "openrouter",
      hasAccessToFreeModels: true,
      googleModelAvailability: null,
      isCheckingGoogleModels: false,
      modalRef: createRef<HTMLElement>(),
      closeButtonRef: createRef<HTMLButtonElement>(),
      onSelectModel: () => {},
      onClose: () => {},
    })
  );
  assert.match(markup, /data-testid="provider-filter-dropdown"/);
  assert.match(markup, /All providers/);
});
