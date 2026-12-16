import React from "react";
import type { PromptGeniePreferences } from "@charan-interiors/contracts";
import { SkillsMenuModal, type SkillItem } from "../../skills";
import type { AiModelId, ChatConversation } from "./chatTypes";

const LazyCustomInstructionsModal = React.lazy(() =>
  import("./CustomInstructionsModal").then((m) => ({ default: m.CustomInstructionsModal }))
);
const LazyPromptGenieSettingsModal = React.lazy(() =>
  import("./PromptGenieSettingsModal").then((m) => ({ default: m.PromptGenieSettingsModal }))
);
const LazyQuickScheduleModal = React.lazy(() =>
  import("./QuickScheduleModal").then((m) => ({ default: m.QuickScheduleModal }))
);
const LazyWelcomeCinematicModal = React.lazy(() =>
  import("./WelcomeCinematicModal").then((m) => ({ default: m.WelcomeCinematicModal }))
);
const LazySessionQuickSwitcherModal = React.lazy(() =>
  import("./SessionQuickSwitcherModal").then((m) => ({
    default: m.SessionQuickSwitcherModal,
  }))
);
const LazyKeyboardShortcutsModal = React.lazy(() =>
  import("./KeyboardShortcutsModal").then((m) => ({ default: m.KeyboardShortcutsModal }))
);

interface ChatWindowModalsProps {
  isSkillsModalOpen: boolean;
  onCloseSkillsModal: () => void;
  activeConversationId: string;
  userId?: string;
  enabledSkills: SkillItem[];
  onSkillsChange: (skills: SkillItem[]) => void;

  isCustomInstructionsOpen: boolean;
  onCloseCustomInstructions: () => void;

  scheduleModalOpen: boolean;
  onCloseScheduleModal: () => void;
  scheduleInitialPrompt: string;
  selectedModel: AiModelId;
  onOpenScheduledTab: () => void;

  isWelcomeIntroOpen: boolean;
  onCloseWelcomeIntro: () => void;

  isQuickSwitcherOpen: boolean;
  onCloseQuickSwitcher: () => void;
  conversations: ChatConversation[];
  quickSwitcherActiveId: string;
  onSelectQuickSwitcherConversation: (id: string) => void;
  onQuickSwitcherNewChat: () => void;
  onQuickSwitcherToggleSidebar: () => void;

  isShortcutsOpen: boolean;
  onCloseShortcuts: () => void;

  isPromptGenieSettingsOpen: boolean;
  onClosePromptGenieSettings: () => void;
  promptGeniePrefs: PromptGeniePreferences;
  onSavePromptGeniePrefs: (next: PromptGeniePreferences) => Promise<void> | void;
}

export const ChatWindowModals: React.FC<ChatWindowModalsProps> = React.memo(
  ({
    isSkillsModalOpen,
    onCloseSkillsModal,
    activeConversationId,
    userId,
    enabledSkills,
    onSkillsChange,
    isCustomInstructionsOpen,
    onCloseCustomInstructions,
    scheduleModalOpen,
    onCloseScheduleModal,
    scheduleInitialPrompt,
    selectedModel,
    onOpenScheduledTab,
    isWelcomeIntroOpen,
    onCloseWelcomeIntro,
    isQuickSwitcherOpen,
    onCloseQuickSwitcher,
    conversations,
    quickSwitcherActiveId,
    onSelectQuickSwitcherConversation,
    onQuickSwitcherNewChat,
    onQuickSwitcherToggleSidebar,
    isShortcutsOpen,
    onCloseShortcuts,
    isPromptGenieSettingsOpen,
    onClosePromptGenieSettings,
    promptGeniePrefs,
    onSavePromptGeniePrefs,
  }) => (
    <>
      <SkillsMenuModal
        isOpen={isSkillsModalOpen}
        onClose={onCloseSkillsModal}
        conversationId={activeConversationId}
        userId={userId}
        enabledSkills={enabledSkills}
        onSkillsChange={onSkillsChange}
      />

      <React.Suspense fallback={null}>
        {isCustomInstructionsOpen && (
          <LazyCustomInstructionsModal
            isOpen={isCustomInstructionsOpen}
            onClose={onCloseCustomInstructions}
            userId={userId}
          />
        )}
        {scheduleModalOpen && (
          <LazyQuickScheduleModal
            isOpen={scheduleModalOpen}
            onClose={onCloseScheduleModal}
            userId={userId}
            conversationId={
              activeConversationId &&
              !activeConversationId.startsWith("draft:") &&
              !activeConversationId.startsWith("temp:")
                ? activeConversationId
                : null
            }
            initialPrompt={scheduleInitialPrompt}
            selectedModel={selectedModel}
            onOpenScheduledTab={onOpenScheduledTab}
          />
        )}
        {isWelcomeIntroOpen && (
          <LazyWelcomeCinematicModal isOpen={isWelcomeIntroOpen} onClose={onCloseWelcomeIntro} />
        )}
        {isQuickSwitcherOpen && (
          <LazySessionQuickSwitcherModal
            isOpen={isQuickSwitcherOpen}
            onClose={onCloseQuickSwitcher}
            conversations={conversations}
            activeConversationId={quickSwitcherActiveId}
            onSelectConversation={onSelectQuickSwitcherConversation}
            onNewChat={onQuickSwitcherNewChat}
            onToggleSidebar={onQuickSwitcherToggleSidebar}
          />
        )}
        {isShortcutsOpen && (
          <LazyKeyboardShortcutsModal isOpen={isShortcutsOpen} onClose={onCloseShortcuts} />
        )}
        {isPromptGenieSettingsOpen && (
          <LazyPromptGenieSettingsModal
            isOpen={isPromptGenieSettingsOpen}
            onClose={onClosePromptGenieSettings}
            preferences={promptGeniePrefs}
            onSavePreferences={onSavePromptGeniePrefs}
            userId={userId ?? null}
          />
        )}
      </React.Suspense>
    </>
  )
);
