import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { AppContextType } from "../../../chapters";
import { ChatWindow } from "../../components/ChatWindow";
import { parseWorkspaceDeepLink } from "../../state/workspaceNavigation";
import type { ChatWorkspaceView } from "./ChatWorkspaceScreens";
import { ChatPageErrorBoundary } from "./ErrorBoundary";

interface ChatPageProps {
  chapters?: AppContextType["engineOutput"]["computedRows"];
}

export const ChatPageContent: React.FC<ChatPageProps> = ({ chapters = [] }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const viewParam = params.get("view");
  const validViews = [
    "chat",
    "projects",
    "artifacts",
    "customize",
    "benchmarks",
    "chapters",
    "roadmaps",
    "teams",
    "archived",
    "feedback",
  ];
  const initialView: ChatWorkspaceView =
    viewParam === "plugins"
      ? "customize"
      : validViews.includes(viewParam || "")
        ? (viewParam as ChatWorkspaceView)
        : "chat";
  const initialCustomizeCategory =
    params.get("category") === "Providers" ? "Providers" : "Connectors";
  const deepLink = parseWorkspaceDeepLink(location.search);
  const initialConversationId = deepLink.conversationId ?? undefined;

  const handleClose = () => {
    navigate("/welcome", { replace: true, state: { source: "chat-close" } });
  };

  const handleViewChange = (
    view:
      | "chat"
      | "projects"
      | "artifacts"
      | "customize"
      | "benchmarks"
      | "chapters"
      | "roadmaps"
      | "teams"
      | "archived"
      | "feedback"
  ) => {
    const nextParams = new URLSearchParams(location.search);
    if (view === "chat") {
      nextParams.delete("view");
    } else {
      nextParams.set("view", view);
    }
    const nextSearch = nextParams.toString();
    const targetSearch = nextSearch ? `?${nextSearch}` : "";
    if (targetSearch !== location.search) {
      navigate({ pathname: location.pathname, search: targetSearch });
    }
  };

  return (
    <div className="w-full h-dvh">
      <ChatWindow
        isOpen={true}
        onClose={handleClose}
        chapters={chapters}
        docTitle="Chat Assistant"
        initialView={initialView}
        initialCustomizeCategory={initialCustomizeCategory}
        initialConversationId={initialConversationId}
        initialRunId={deepLink.runId ?? undefined}
        initialChildAgentId={deepLink.childId ?? undefined}
        initialAgentPane={deepLink.pane ?? undefined}
        initialWorkspaceFilter={deepLink.filter ?? undefined}
        initialWorkspaceProjectId={deepLink.projectId ?? undefined}
        onViewChange={handleViewChange}
      />
    </div>
  );
};

export const ChatPage: React.FC<ChatPageProps> = ({ chapters = [] }) => {
  return (
    <ChatPageErrorBoundary>
      <ChatPageContent chapters={chapters} />
    </ChatPageErrorBoundary>
  );
};

export default ChatPage;
