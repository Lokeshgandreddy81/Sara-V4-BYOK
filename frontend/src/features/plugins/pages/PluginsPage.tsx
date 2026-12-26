import React from "react";
import { CustomizePluginsTab } from "../components/CustomizePluginsTab";

interface PluginsScreenProps {
  onOpenConnectors?: () => void;
  onUsePrompt?: (prompt: string) => void;
}

export const PluginsScreen: React.FC<PluginsScreenProps> = ({ onOpenConnectors, onUsePrompt }) => {
  return (
    <div className="h-full w-full flex-1 overflow-y-auto bg-white font-sans">
      <div className="flex w-full flex-col px-6 pb-8 pt-2 sm:px-8 md:px-10 md:pt-8 lg:px-12 max-w-7xl mx-auto">
        <div className="mb-2 max-md:pl-9">
          <h1 className="text-[28px] font-serif font-normal tracking-tight text-neutral-900 md:text-[30px]">
            Plugins
          </h1>
          <p className="text-[12px] text-neutral-500 mt-1">
            Workflows that shape how Sara works, using connectors from your own accounts.
          </p>
        </div>

        <CustomizePluginsTab
          {...(onOpenConnectors ? { onOpenConnectors } : {})}
          {...(onUsePrompt ? { onUsePrompt } : {})}
        />
      </div>
    </div>
  );
};

export default PluginsScreen;
