/**
 * One-time personalized greeting for the first chat after onboarding.
 * Onboarding writes it; the chat home shows "Good <part of day>, <name>" in
 * place of the wordmark and clears it after the first message, after which
 * the standard Sara home returns.
 */

export interface FirstChatGreeting {
  name: string;
}

const keyFor = (userId: string) => `sara_first_chat_greeting_v1_${userId}`;

export function saveFirstChatGreeting(userId: string, greeting: FirstChatGreeting): void {
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify(greeting));
  } catch {
    // Storage unavailable: the standard home is shown instead.
  }
}

export function readFirstChatGreeting(userId: string | null | undefined): FirstChatGreeting | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(keyFor(userId));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<FirstChatGreeting>;
    return { name: typeof value.name === "string" ? value.name : "" };
  } catch {
    return null;
  }
}

export function clearFirstChatGreeting(userId: string | null | undefined): void {
  if (!userId) return;
  try {
    localStorage.removeItem(keyFor(userId));
  } catch {
    // ignore
  }
}

/** "Good morning/afternoon/evening, Name" (or without a name). */
export function greetingText(name: string, now: Date = new Date()): string {
  const hour = now.getHours();
  const part = hour < 5 ? "evening" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  const trimmed = name.trim();
  return trimmed ? `Good ${part}, ${trimmed}` : `Good ${part}`;
}
