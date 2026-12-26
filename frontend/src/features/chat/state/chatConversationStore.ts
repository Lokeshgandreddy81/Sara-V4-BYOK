import type { ChatConversation, ChatMessage } from "../components/chatTypes";

export type ChatConversationUpdate<T> = readonly T[] | ((current: readonly T[]) => readonly T[]);

export interface ChatConversationSnapshot {
  conversations: readonly ChatConversation[];
  temporaryMessages: readonly ChatMessage[];
  activeConversationId: string;
  isTemporaryChat: boolean;
  temporaryRunKey: string;
  ownerUserId: string | null;
}

/** A chat that exists only in the browser, because its first message was not sent yet. */
export function isDraftConversationId(id: string): boolean {
  return id.startsWith("draft:") || id.startsWith("chat-");
}

/** Module-owned transcript cache so stream callbacks never depend on a mounted view. */
export class ChatConversationStore {
  private readonly listeners = new Set<() => void>();
  private ownerUserId: string | null | undefined;
  private conversations: readonly ChatConversation[] = [];
  private temporaryMessages: readonly ChatMessage[] = [];
  private activeConversationId = "";
  private isTemporaryChat = false;
  private temporaryRunKey = `temporary:${crypto.randomUUID()}`;
  private snapshot: ChatConversationSnapshot = {
    conversations: this.conversations,
    temporaryMessages: this.temporaryMessages,
    activeConversationId: this.activeConversationId,
    isTemporaryChat: this.isTemporaryChat,
    temporaryRunKey: this.temporaryRunKey,
    ownerUserId: null,
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): ChatConversationSnapshot => this.snapshot;

  setIdentity(ownerUserId: string | null): void {
    if (this.ownerUserId === ownerUserId) return;
    this.ownerUserId = ownerUserId;
    this.conversations = [];
    this.temporaryMessages = [];
    this.activeConversationId = "";
    this.isTemporaryChat = false;
    this.temporaryRunKey = `temporary:${crypto.randomUUID()}`;
    this.publish();
  }

  setConversations = (update: ChatConversationUpdate<ChatConversation>): void => {
    this.conversations = this.resolve(update, this.conversations);
    this.publish();
  };

  setTemporaryMessages = (update: ChatConversationUpdate<ChatMessage>): void => {
    this.temporaryMessages = this.resolve(update, this.temporaryMessages);
    this.publish();
  };

  setActiveConversationId = (update: string | ((current: string) => string)): void => {
    this.activeConversationId =
      typeof update === "function" ? update(this.activeConversationId) : update;
    this.publish();
  };

  setTemporaryChatEnabled = (update: boolean | ((current: boolean) => boolean)): void => {
    this.isTemporaryChat = typeof update === "function" ? update(this.isTemporaryChat) : update;
    this.publish();
  };

  setTemporaryRunKey = (runKey: string): void => {
    this.temporaryRunKey = runKey;
    this.publish();
  };

  private resolve<T>(update: ChatConversationUpdate<T>, current: readonly T[]): readonly T[] {
    return typeof update === "function"
      ? (update as (value: readonly T[]) => readonly T[])(current)
      : update;
  }

  private publish(): void {
    this.snapshot = {
      conversations: this.conversations,
      temporaryMessages: this.temporaryMessages,
      activeConversationId: this.activeConversationId,
      isTemporaryChat: this.isTemporaryChat,
      temporaryRunKey: this.temporaryRunKey,
      ownerUserId: this.ownerUserId ?? null,
    };
    for (const listener of this.listeners) listener();
  }
}

export const chatConversationStore = new ChatConversationStore();
