import type { ChatMessage } from "../components/chatTypes";

export interface UserEditBranchGroup {
  anchorIndex: number;
  activeIndex: number;
  /** Stored message tails (`messages.slice(anchorIndex)`) for each branch. */
  branches: ChatMessage[][];
}

export interface UserBranchMeta {
  currentIndex: number;
  total: number;
}

/**
 * Snapshot the current tail at `anchorIndex` before an edit replaces it, and reserve
 * a new active slot for the edited branch that is about to run.
 */
export function recordUserEditBranch(
  groups: readonly UserEditBranchGroup[],
  messages: readonly ChatMessage[],
  anchorIndex: number
): UserEditBranchGroup[] {
  const currentTail = messages.slice(anchorIndex);
  if (currentTail.length === 0) return [...groups];
  // Discard any deeper branch points strictly below this anchor since the new edit replaces that tail.
  const retained = groups.filter((group) => group.anchorIndex < anchorIndex);
  const existing = groups.find((group) => group.anchorIndex === anchorIndex);
  if (!existing) {
    return [
      ...retained,
      {
        anchorIndex,
        activeIndex: 1,
        branches: [currentTail, []],
      },
    ];
  }
  const updatedBranches = existing.branches.map((branch, idx) =>
    idx === existing.activeIndex ? currentTail : branch
  );
  return [
    ...retained,
    {
      anchorIndex,
      activeIndex: updatedBranches.length,
      branches: [...updatedBranches, []],
    },
  ];
}

/**
 * Switch the active branch at `anchorIndex`, saving the live tail into the outgoing branch
 * and restoring the target branch's messages.
 */
export function selectUserEditBranch(
  groups: readonly UserEditBranchGroup[],
  messages: readonly ChatMessage[],
  anchorIndex: number,
  targetIndex: number
): { nextGroups: UserEditBranchGroup[]; nextMessages: ChatMessage[] } | null {
  const existing = groups.find((group) => group.anchorIndex === anchorIndex);
  if (!existing) return null;
  if (targetIndex < 0 || targetIndex >= existing.branches.length) return null;
  if (targetIndex === existing.activeIndex) return null;

  const liveTail = messages.slice(anchorIndex);
  const updatedBranches = existing.branches.map((branch, idx) =>
    idx === existing.activeIndex ? liveTail : branch
  );
  const targetTail = updatedBranches[targetIndex] ?? [];
  if (targetTail.length === 0) return null;

  const nextGroups = groups.map((group) =>
    group.anchorIndex === anchorIndex
      ? { ...group, activeIndex: targetIndex, branches: updatedBranches }
      : group
  );
  return {
    nextGroups,
    nextMessages: [...messages.slice(0, anchorIndex), ...targetTail],
  };
}

/** Map active user message IDs at branched anchor indices to `{ currentIndex, total }`. */
export function getUserBranchMetaMap(
  groups: readonly UserEditBranchGroup[],
  messages: readonly ChatMessage[]
): Record<string, UserBranchMeta> {
  const result: Record<string, UserBranchMeta> = {};
  for (const group of groups) {
    if (group.branches.length < 2) continue;
    const msg = messages[group.anchorIndex];
    if (!msg || msg.role !== "user") continue;
    result[msg.id] = {
      currentIndex: group.activeIndex,
      total: group.branches.length,
    };
  }
  return result;
}
