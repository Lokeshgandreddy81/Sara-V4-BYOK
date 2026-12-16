import React from "react";
import { X, ShieldCheck } from "lucide-react";
import type { ChatPluginDefinition } from "../state/pluginStore";

interface PluginDetailModalProps {
  plugin: ChatPluginDefinition | null;
  isInstalled: boolean;
  onToggleInstall: (plugin: ChatPluginDefinition) => void;
  onClose: () => void;
}

export const PluginDetailModal: React.FC<PluginDetailModalProps> = ({
  plugin,
  isInstalled,
  onToggleInstall,
  onClose,
}) => {
  if (!plugin) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-neutral-950/40 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6 select-none animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl shadow-[0_30px_90px_-20px_rgba(0,0,0,0.3)] w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-150 border border-neutral-200/60 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 flex items-center justify-between border-b border-neutral-100 shrink-0">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-serif font-medium text-neutral-900 tracking-tight">
              {plugin.name}
            </h2>
            <span className="text-[10px] font-medium text-neutral-600 bg-neutral-100 px-2 py-0.5 rounded-full border border-neutral-200/60">
              {plugin.category}
            </span>
            {plugin.version && (
              <span className="text-[10px] font-mono text-neutral-400 tabular-nums">
                v{plugin.version}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 flex items-center justify-center text-neutral-400 hover:text-neutral-800 rounded-full hover:bg-neutral-100 transition-colors cursor-pointer border-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5 overflow-y-auto max-h-[70vh]">
          <div>
            <h3 className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
              Description
            </h3>
            <p className="text-[12px] text-neutral-700 leading-relaxed">{plugin.description}</p>
          </div>

          {plugin.author && (
            <div>
              <h3 className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider mb-1">
                Author
              </h3>
              <p className="text-[12px] text-neutral-600">{plugin.author}</p>
            </div>
          )}

          <div>
            <h3 className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <ShieldCheck size={13} className="text-neutral-700" />
              <span>Permissions & Capabilities</span>
            </h3>
            {plugin.permissions.length > 0 ? (
              <ul className="space-y-1.5">
                {plugin.permissions.map((perm) => (
                  <li
                    key={perm}
                    className="text-[12px] text-neutral-600 bg-neutral-100/70 rounded-xl px-3 py-2 flex items-center gap-2"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-neutral-400 shrink-0" />
                    <span>{perm}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12px] text-neutral-400">
                This plugin does not require special permissions.
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 flex items-center justify-between border-t border-neutral-100 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] font-medium text-neutral-500 hover:text-neutral-900 transition-colors cursor-pointer border-0"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => onToggleInstall(plugin)}
            className={`h-8 px-4 rounded-full text-[11px] font-medium transition-all active:scale-95 cursor-pointer border-0 ${
              isInstalled
                ? "bg-neutral-200/80 hover:bg-neutral-300 text-neutral-800"
                : "bg-neutral-900 hover:bg-neutral-800 text-white"
            }`}
          >
            {isInstalled ? "Uninstall plugin" : "Install plugin"}
          </button>
        </div>
      </div>
    </div>
  );
};
export default PluginDetailModal;
