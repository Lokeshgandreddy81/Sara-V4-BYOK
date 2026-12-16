import React, { useState } from "react";
import type { ChatPluginDefinition } from "../state/pluginStore";

interface PluginCardProps {
  plugin: ChatPluginDefinition;
  isInstalled: boolean;
  onToggleInstall: (plugin: ChatPluginDefinition) => void;
  onViewDetails: (plugin: ChatPluginDefinition) => void;
}

export const PluginCard: React.FC<PluginCardProps> = ({
  plugin,
  isInstalled,
  onToggleInstall,
  onViewDetails,
}) => {
  const [isHovered, setIsHovered] = useState(false);

  return (
    <div className="group rounded-2xl bg-neutral-100/70 hover:bg-neutral-100 transition-colors border border-neutral-200/60 p-5 flex flex-col justify-between min-h-[160px]">
      <div>
        {/* Top Badges & Title */}
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <h3 className="text-[13px] font-serif font-semibold text-neutral-900 tracking-tight">
            {plugin.name}
          </h3>
          <div className="flex items-center gap-1.5 shrink-0">
            {plugin.featured && (
              <span className="text-[10px] font-medium text-neutral-700 bg-neutral-200/60 px-2 py-0.5 rounded-full border border-neutral-200/60">
                Featured
              </span>
            )}
            <span className="text-[10px] font-medium text-neutral-600 bg-neutral-200/80 px-2 py-0.5 rounded-full border border-neutral-200/60">
              {plugin.category}
            </span>
          </div>
        </div>

        {/* Description */}
        <p className="text-[12px] text-neutral-600 leading-relaxed line-clamp-2">
          {plugin.description}
        </p>
      </div>

      {/* Permissions snippet & Footer Actions */}
      <div className="mt-4 pt-3 flex items-center justify-between border-t border-neutral-200/50">
        <button
          type="button"
          onClick={() => onViewDetails(plugin)}
          className="text-[11px] font-medium text-neutral-500 hover:text-neutral-900 transition-colors cursor-pointer border-0"
        >
          <span className="tabular-nums">{plugin.permissions.length}</span>{" "}
          {plugin.permissions.length === 1 ? "capability" : "capabilities"}
        </button>

        <button
          type="button"
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          onClick={() => onToggleInstall(plugin)}
          className={`h-7 px-3.5 rounded-full text-[11px] font-medium transition-all active:scale-95 cursor-pointer border-0 select-none ${
            isInstalled
              ? isHovered
                ? "bg-neutral-300 text-neutral-900"
                : "bg-neutral-200/80 text-neutral-800"
              : "bg-neutral-900 hover:bg-neutral-800 text-white"
          }`}
        >
          {isInstalled ? (isHovered ? "Remove" : "Installed") : "Install"}
        </button>
      </div>
    </div>
  );
};
export default PluginCard;
