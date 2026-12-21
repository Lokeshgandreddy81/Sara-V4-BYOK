export type SidebarDateBucketLabel = "Today" | "Yesterday" | "Previous 7 days" | "Older";

export interface SidebarDateGroup<T> {
  label: SidebarDateBucketLabel;
  items: T[];
}

interface DatedConversationLike {
  lastUpdated?: string;
  messages?: Array<{ timestamp?: string }>;
}

const BUCKET_ORDER: readonly SidebarDateBucketLabel[] = [
  "Today",
  "Yesterday",
  "Previous 7 days",
  "Older",
];

function startOfLocalDayMs(timestampMs: number): number {
  const date = new Date(timestampMs);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function resolveConversationTimestampMs(conv: DatedConversationLike): number | null {
  const candidates: Array<string | undefined> = [
    conv.lastUpdated,
    conv.messages && conv.messages.length > 0
      ? conv.messages[conv.messages.length - 1]?.timestamp
      : undefined,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return null;
}

export function classifySidebarDateBucket(
  timestampMs: number | null,
  nowMs: number = Date.now()
): SidebarDateBucketLabel {
  if (timestampMs === null) return "Older";
  const todayStart = startOfLocalDayMs(nowMs);
  const targetStart = startOfLocalDayMs(timestampMs);
  const diffDays = Math.floor((todayStart - targetStart) / 86_400_000);
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays <= 7) return "Previous 7 days";
  return "Older";
}

export function groupConversationsByDate<T extends DatedConversationLike>(
  conversations: readonly T[],
  nowMs: number = Date.now()
): SidebarDateGroup<T>[] {
  const buckets = new Map<SidebarDateBucketLabel, T[]>();
  for (const conv of conversations) {
    const label = classifySidebarDateBucket(resolveConversationTimestampMs(conv), nowMs);
    const list = buckets.get(label) ?? [];
    list.push(conv);
    buckets.set(label, list);
  }
  return BUCKET_ORDER.flatMap((label) => {
    const items = buckets.get(label);
    return items && items.length > 0 ? [{ label, items }] : [];
  });
}
