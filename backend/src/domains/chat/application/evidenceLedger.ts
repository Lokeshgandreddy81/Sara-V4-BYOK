import type { CapabilityId } from "@charan-interiors/contracts";
import type { SwarmToolStatus } from "./swarmWorkspaceTools.js";

export interface EvidenceRecord {
  id: string;
  slotIndex: number;
  capabilityId: CapabilityId;
  toolName: string;
  sourceLabel: string;
  capturedAtOffsetMs: number;
  excerpt: string;
  status: SwarmToolStatus;
}

/** Run-local evidence source. Each specialist observation receives its own slot-bound ID. */
export class EvidenceLedger {
  private readonly recordsById = new Map<string, EvidenceRecord>();
  private readonly recordsBySlot = new Map<number, EvidenceRecord[]>();
  private readonly nextIndexBySlot = new Map<number, number>();
  private readonly inheritedIdsBySlot = new Map<number, Set<string>>();

  constructor(
    private readonly startedAt: number,
    private readonly now: () => number = () => performance.now()
  ) {}

  register(record: Omit<EvidenceRecord, "id" | "capturedAtOffsetMs">): EvidenceRecord {
    const nextIndex = (this.nextIndexBySlot.get(record.slotIndex) ?? 0) + 1;
    this.nextIndexBySlot.set(record.slotIndex, nextIndex);
    const evidence: EvidenceRecord = {
      ...record,
      id: `ev_s${record.slotIndex}_${nextIndex}`,
      capturedAtOffsetMs: Math.max(0, this.now() - this.startedAt),
    };
    this.recordsById.set(evidence.id, evidence);
    const slotRecords = this.recordsBySlot.get(record.slotIndex) ?? [];
    slotRecords.push(evidence);
    this.recordsBySlot.set(record.slotIndex, slotRecords);
    return evidence;
  }

  get(id: string): EvidenceRecord | undefined {
    return this.recordsById.get(id);
  }

  forSlot(slotIndex: number): readonly EvidenceRecord[] {
    return this.recordsBySlot.get(slotIndex) ?? [];
  }

  /**
   * Records verified upstream evidence as inherited by a downstream slot. Inherited records keep
   * their original IDs and slot ownership and are tracked apart from `forSlot`, so they never count
   * as observations the downstream specialist made itself.
   */
  inheritForSlot(targetSlot: number, ids: readonly string[]): EvidenceRecord[] {
    const inheritedIds = this.inheritedIdsBySlot.get(targetSlot) ?? new Set<string>();
    const inherited: EvidenceRecord[] = [];
    for (const id of ids) {
      const rec = this.recordsById.get(id);
      if (!rec || rec.status !== "ok" || rec.slotIndex === targetSlot || inheritedIds.has(id)) {
        continue;
      }
      inheritedIds.add(id);
      inherited.push(rec);
    }
    if (inherited.length > 0) this.inheritedIdsBySlot.set(targetSlot, inheritedIds);
    return inherited;
  }

  inheritedForSlot(slotIndex: number): EvidenceRecord[] {
    const ids = this.inheritedIdsBySlot.get(slotIndex);
    if (!ids) return [];
    return [...ids].flatMap((id) => {
      const rec = this.recordsById.get(id);
      return rec ? [rec] : [];
    });
  }
}
