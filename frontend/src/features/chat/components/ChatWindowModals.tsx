import React from "react";
import type { PromptGeniePreferences } from "@charan-interiors/contracts";
import { SkillsMenuModal, type SkillItem } from "../../skills";
import type { ChatConversation } from "./chatTypes";

const LazyCustomInstructionsModal = React.lazy(() =>
  import("./CustomInstructionsModal").then((m) => ({ default: m.CustomInstructionsModal }))
);
const LazyPromptGenieSettingsModal = React.lazy(() =>
  import("./PromptGenieSettingsModal").then((m) => ({ default: m.PromptGenieSettingsModal }))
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
