import React, { useEffect, useRef, useState } from "react";
import { CheckCircle2, Cpu, Loader2, RefreshCw, XCircle } from "lucide-react";
import {
  LOCAL_MODEL_PRESETS,
  type LocalModelCapabilities,
  type LocalModelPresetId,
  formatLocalContextLength,
  isAllowedLoopbackUrl,
  probeLocalModelCapabilities,
  probeLocalModels,
  shouldShowCloudEgressBanner,
} from "../services/localModelClient";
import {
  type LocalModelConfig,
  applyLocalModelPreset,
} from "../state/localModelStorage";

export interface LocalModelPopoverProps {
  config: LocalModelConfig;
  onChange: (next: LocalModelConfig) => void;
  disabled?: boolean;
  isLocalThread?: boolean;
}

const PRESET_IDS: LocalModelPresetId[] = ["ollama-local", "lmstudio-local"];

export const LocalModelPopover: React.FC<LocalModelPopoverProps> = ({
  config,
  onChange,
  disabled = false,
  isLocalThread = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isProbing, setIsProbing] = useState(false);
  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);
  const [capabilities, setCapabilities] = useState<LocalModelCapabilities | null>(null);
  const [probeStatus, setProbeStatus] = useState<{
    kind: "idle" | "ok" | "error";
    message?: string;
    lnaRecoveryHint?: string;
  }>({ kind: "idle" });

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const isLoopbackValid = isAllowedLoopbackUrl(config.baseUrl);

  const handleToggleEnabled = () => {
    onChange({
      ...config,
      enabled: !config.enabled,
    });
  };

  const handleSelectPreset = (presetId: LocalModelPresetId) => {
    setProbeStatus({ kind: "idle" });
    setDiscoveredModels([]);
    onChange(applyLocalModelPreset(config, presetId));
  };

  const handleProbe = async () => {
    if (!isLoopbackValid) {
      setProbeStatus({
        kind: "error",
        message: "Only localhost / 127.0.0.1 / [::1] endpoints are allowed.",
      });
      return;
    }

    setIsProbing(true);
    setProbeStatus({ kind: "idle" });
    try {
      const result = await probeLocalModels(config.baseUrl);
      if (result.ok) {
        setDiscoveredModels(result.models);
        setProbeStatus({
          kind: "ok",
          message:
            result.models.length > 0
              ? `Connected · ${result.models.length} model${result.models.length === 1 ? "" : "s"} found`
              : "Connected · no models listed",
        });
        const activeModel =
          result.models.length > 0 && !result.models.includes(config.model)
            ? result.models[0]
            : config.model;
        if (activeModel !== config.model) {
          onChange({
            ...config,
            model: activeModel,
          });
        }
        if (activeModel) {
          const caps = await probeLocalModelCapabilities(config.baseUrl, activeModel, {
            presetId: config.presetId,
          });
          setCapabilities(caps);
        }
      } else {
        setDiscoveredModels([]);
        setCapabilities(null);
        setProbeStatus({
          kind: "error",
          message: result.error || "Could not reach local model server.",
          ...(result.lnaRecoveryHint ? { lnaRecoveryHint: result.lnaRecoveryHint } : {}),
        });
      }
    } catch (error) {
      setDiscoveredModels([]);
      setProbeStatus({
        kind: "error",
        message:
          error instanceof Error
            ? error.message
            : "Could not reach local model server.",
      });
    } finally {
      setIsProbing(false);
    }
  };

  const presetPlaceholder = LOCAL_MODEL_PRESETS[config.presetId].baseUrl;

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen((prev) => !prev)}
        className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
          config.enabled
            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
            : "border-black/10 bg-transparent text-neutral-600 hover:bg-black/[0.05] dark:border-white/15 dark:text-neutral-300 dark:hover:bg-white/[0.08]"
        }`}
        title={
          config.enabled
            ? `Local model active: ${config.model} (${config.baseUrl})`
            : "Configure browser-direct local model (Ollama / LM Studio)"
        }
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        data-testid="local-model-toggle-button"
      >
        <Cpu className="h-3.5 w-3.5 shrink-0" />
        <span className="max-w-[96px] truncate">
          {config.enabled ? config.model || "Local" : "Local"}
        </span>
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Local model settings"
          className="absolute bottom-full right-0 z-50 mb-2 w-80 rounded-2xl border border-black/10 bg-white p-3.5 text-left shadow-xl dark:border-white/15 dark:bg-neutral-900"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-black/10 dark:border-white/10">
            <div>
              <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                Browser-Direct Local Model
              </div>
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Streams straight from localhost · ₹0 API cost
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={config.enabled}
              onClick={handleToggleEnabled}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                config.enabled
                  ? "bg-emerald-600"
                  : "bg-neutral-300 dark:bg-neutral-700"
              }`}
              data-testid="local-model-enable-switch"
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                  config.enabled ? "translate-x-4.5" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          <div className="mt-3 space-y-2.5">
            <div className="flex gap-1.5">
              {PRESET_IDS.map((presetId) => {
                const preset = LOCAL_MODEL_PRESETS[presetId];
                const active = config.presetId === presetId;
                return (
                  <button
                    key={presetId}
                    type="button"
                    onClick={() => handleSelectPreset(presetId)}
                    className={`flex-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                      active
                        ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                        : "border-black/10 bg-transparent text-neutral-600 hover:bg-black/[0.04] dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/[0.06]"
                    }`}
                  >
                    {preset.name}
                  </button>
                );
              })}
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
                Loopback Endpoint
              </label>
              <input
                type="text"
                value={config.baseUrl}
                onChange={(e) => {
                  setProbeStatus({ kind: "idle" });
                  onChange({ ...config, baseUrl: e.target.value });
                }}
                placeholder={presetPlaceholder}
                className={`w-full rounded-lg border bg-transparent px-2.5 py-1.5 text-xs text-neutral-900 outline-none dark:text-neutral-100 ${
                  isLoopbackValid
                    ? "border-black/15 focus:border-emerald-500 dark:border-white/15"
                    : "border-red-500/60 focus:border-red-500"
                }`}
              />
              {!isLoopbackValid && (
                <p className="mt-1 text-[10px] text-red-600 dark:text-red-400">
                  Must be a loopback address (localhost, 127.0.0.1, or [::1]).
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
                Model ID
              </label>
              {discoveredModels.length > 0 ? (
                <select
                  value={config.model}
                  onChange={(e) =>
                    onChange({ ...config, model: e.target.value })
                  }
                  className="w-full rounded-lg border border-black/15 bg-white px-2.5 py-1.5 text-xs text-neutral-900 outline-none focus:border-emerald-500 dark:border-white/15 dark:bg-neutral-900 dark:text-neutral-100"
                >
                  {!discoveredModels.includes(config.model) && config.model && (
                    <option value={config.model}>{config.model}</option>
                  )}
                  {discoveredModels.map((modelId) => (
                    <option key={modelId} value={modelId}>
                      {modelId}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={config.model}
                  onChange={(e) =>
                    onChange({ ...config, model: e.target.value })
                  }
                  placeholder={LOCAL_MODEL_PRESETS[config.presetId].defaultModel}
                  className="w-full rounded-lg border border-black/15 bg-transparent px-2.5 py-1.5 text-xs text-neutral-900 outline-none focus:border-emerald-500 dark:border-white/15 dark:text-neutral-100"
                />
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={handleProbe}
                disabled={isProbing || !isLoopbackValid}
                className="inline-flex items-center gap-1.5 rounded-lg border border-black/15 px-2.5 py-1 text-[11px] font-medium text-neutral-700 hover:bg-black/[0.04] disabled:opacity-50 dark:border-white/15 dark:text-neutral-200 dark:hover:bg-white/[0.06] cursor-pointer"
              >
                {isProbing ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                <span>Test &amp; Discover</span>
              </button>

              {probeStatus.kind === "ok" && (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate max-w-[150px]">
                    {probeStatus.message}
                  </span>
                </span>
              )}
              {probeStatus.kind === "error" && (
                <span
                  className="inline-flex items-center gap-1 text-[11px] text-red-600 dark:text-red-400"
                  title={probeStatus.message}
                >
                  <XCircle className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate max-w-[150px]">
                    {probeStatus.message}
                  </span>
                </span>
              )}
            </div>

            {capabilities && (
              <div
                data-testid="local-model-capabilities"
                className="flex flex-wrap items-center gap-1.5 pt-0.5"
              >
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                    capabilities.vision
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : "bg-black/[0.05] text-neutral-500 dark:bg-white/[0.08] dark:text-neutral-400"
                  }`}
                >
                  {capabilities.vision ? "Vision" : "No Vision"}
                </span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                    capabilities.tools
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : "bg-black/[0.05] text-neutral-500 dark:bg-white/[0.08] dark:text-neutral-400"
                  }`}
                >
                  {capabilities.tools ? "Tools" : "No Tools"}
                </span>
                <span className="rounded-md bg-black/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-neutral-700 dark:bg-white/[0.08] dark:text-neutral-300">
                  {formatLocalContextLength(capabilities.contextLength)}
                </span>
                {capabilities.parameterSize && (
                  <span className="rounded-md bg-black/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-neutral-600 dark:bg-white/[0.08] dark:text-neutral-400">
                    {capabilities.parameterSize}
                  </span>
                )}
              </div>
            )}

            {shouldShowCloudEgressBanner({
              threadStartedLocal: isLocalThread,
              targetIsLocal: config.enabled,
            }) && (
              <div
                role="alert"
                data-testid="local-cloud-egress-banner"
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-900 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200"
              >
                <p className="font-semibold">Switching local thread to BYOK cloud</p>
                <p className="mt-0.5 text-[10.5px] opacity-90">
                  Next message will send this thread&apos;s context to your selected cloud provider.
                </p>
              </div>
            )}

            {probeStatus.lnaRecoveryHint && (
              <div
                role="alert"
                data-testid="local-model-lna-recovery-banner"
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-900 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200"
              >
                <p className="font-semibold">Local Network Access blocked</p>
                <p className="mt-0.5 text-[10.5px] opacity-90">
                  {probeStatus.lnaRecoveryHint}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
