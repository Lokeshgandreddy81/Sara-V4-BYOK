import assert from "node:assert/strict";
import test from "node:test";
import { createElement, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ensureModelCatalog } from "../../customize/services/modelCatalog";
import { ModelCatalogModal, buildModelCatalogSections } from "./ModelCatalogModal.js";

test("buildModelCatalogSections distinguishes Free-key-required from ready and includes live discovered models", () => {
  const withoutOpenRouter = buildModelCatalogSections({
    hasKey: (provider) => provider === "google",
    hasAccessToFreeModels: false,
    query: "",
    filter: "all",
  });

  assert.equal(withoutOpenRouter[0]?.id, "free");
  assert.equal(withoutOpenRouter[0]?.label, "OpenRouter Free ($0/M)");
  assert.equal(withoutOpenRouter[0]?.connected, false);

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
    hasKey: (provider) => provider === "custom",
    hasAccessToFreeModels: true,
    discoveredModelsByProvider: {
      custom: [{ id: "openai/gpt-4o-mini", name: "GPT-4o mini" }],
    },
    query: "",
    filter: "connected",
  });
  assert.equal(withLiveDiscovery[0]?.id, "free");
  assert.equal(withLiveDiscovery[0]?.connected, true);
  assert.equal(withLiveDiscovery[1]?.id, "custom");
  assert.deepEqual(withLiveDiscovery[1]?.discoveredModels, [
    { id: "openai/gpt-4o-mini", name: "GPT-4o mini" },
  ]);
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
    ["free", "google"]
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
  assert.match(markup, /Catalog checked/);
  assert.match(markup, /Listed/);
  assert.match(markup, /Not listed for this Google key/);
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
  assert.match(withCta, /Your custom model/);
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
