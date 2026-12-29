import React from "react";
import { RoadmapExplorer } from "../../components/RoadmapExplorer";

export interface RoadmapsScreenProps {
  onBack?: () => void;
  isEmbedded?: boolean;
  onNavigateToChat?: (prompt?: string) => void;
}

export const RoadmapsScreen: React.FC<RoadmapsScreenProps> = ({
  onBack = () => {},
  isEmbedded = true,
  onNavigateToChat,
}) => {
  return (
    <div className="flex-1 w-full h-full min-w-0 overflow-hidden flex flex-col relative">
      <RoadmapExplorer
        onBack={onBack}
        isEmbedded={isEmbedded}
        onNavigateToChat={onNavigateToChat}
      />
    </div>
  );
};

export default RoadmapsScreen;
