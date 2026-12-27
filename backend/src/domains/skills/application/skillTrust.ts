import { createHash } from "node:crypto";
import { isSealed, sealText } from "../../../platform/security/serverSeal.js";
import type {
  SkillApproval,
  SkillApprovalStatus,
  SkillFileRecord,
  SkillRecord,
  SkillScope,
} from "../repositories/skillRepository.js";
import { SkillIntegrityError, readSkillFile } from "./skillStorage.js";

const SEAL_PURPOSE = "skill-approval";

type FileChecksum = Pick<SkillFileRecord, "relativePath" | "sha256">;
type SkillVersion = Pick<SkillRecord, "id" | "version">;
type StoredSkill = Pick<SkillRecord, "id" | "name" | "version" | "storagePath">;

/** Stands for exactly these files with exactly this content. */
export function packageDigest(files: readonly FileChecksum[]): string {
  const lines = files.map(({ relativePath, sha256 }) => JSON.stringify([relativePath, sha256]));
  return createHash("sha256").update(lines.sort().join("\n")).digest("hex");
}

/**
 * Whether a skill has no effect until its owner has reviewed it. Shared skills are never paused:
 * nobody but their author sees them until an admin has approved them.
 */
export function isPaused(skill: Pick<SkillRecord, "scope" | "approvalStatus">): boolean {
  const status = skill.approvalStatus ?? "approved";
  return skill.scope === "user" && status !== "approved" && status !== "draft";
}

/**
 * What new content of a skill may do. What the user writes in Sara works at once. A package can
 * come from anywhere, so someone has to look at it first.
 */
export function statusOfNewContent(content: {
  scope: SkillScope;
  isAdmin: boolean;
  isWrittenHere: boolean;
  wanted: unknown;
  /** The status of the version that it replaces. */
  previous?: SkillApprovalStatus | undefined;
}): SkillApprovalStatus {
  const { scope, isAdmin, isWrittenHere, wanted, previous } = content;
  if (isWrittenHere && wanted === "draft") return "draft";
  if (scope === "user") {
    return isWrittenHere && wanted === "approved" ? "approved" : "pending_review";
  }
  if (wanted === "pending_review") return "pending_review";
  if (isAdmin) return isWrittenHere ? "approved" : "pending_review";
  return previous === "approved" || previous === "pending_review" ? "pending_review" : "draft";
}

const sealedText = ({ id, version }: SkillVersion, { digest, approvedAt }: SkillApproval) =>
  JSON.stringify([id, version, digest, approvedAt]);

/** Records that these files were approved as this version of a skill, and by this server. */
export function createApproval(skill: SkillVersion, files: readonly FileChecksum[]): SkillApproval {
  const approval = { digest: packageDigest(files), approvedAt: Date.now(), seal: "" };
  return { ...approval, seal: sealText(SEAL_PURPOSE, sealedText(skill, approval)) };
}

/** Where the files of a skill and its approval are recorded. */
export interface SkillRecords {
  listFiles(skillId: string): Promise<SkillFileRecord[]>;
  /** Null for skills that were approved before approvals were recorded. */
  getApproval(skillId: string, version: number): Promise<SkillApproval | null>;
}

export interface SkillPackage {
  files: readonly SkillFileRecord[];
  /** The content of a file, or null when the skill has no such file. */
  read(relativePath: string): Promise<Buffer | null>;
}

/** The files of a skill as they were saved: none can be read that has changed since. */
export function openSavedFiles(
  skill: StoredSkill,
  files: readonly SkillFileRecord[]
): SkillPackage {
  const checksums = new Map(files.map((file) => [file.relativePath, file.sha256]));
  return {
    files,
    read: async (relativePath) => {
      const expected = checksums.get(relativePath);
      if (!expected || !skill.storagePath) return null;
      const content = await readSkillFile(skill.storagePath, relativePath);
      if (content && createHash("sha256").update(content).digest("hex") !== expected) {
        throw new SkillIntegrityError(
          `The file ${relativePath} of the skill '${skill.name}' has changed since it was saved.`
        );
      }
      return content;
    },
  };
}

/**
 * Opens a skill to use it. Fails when its files are not the ones that were approved, so that
 * content nobody has seen reaches neither a prompt nor a sandbox.
 */
export async function openSkill(records: SkillRecords, skill: StoredSkill): Promise<SkillPackage> {
  const [files, approval] = await Promise.all([
    records.listFiles(skill.id),
    records.getApproval(skill.id, skill.version),
  ]);
  if (
    approval &&
    (approval.digest !== packageDigest(files) ||
      !isSealed(SEAL_PURPOSE, sealedText(skill, approval), approval.seal))
  ) {
    throw new SkillIntegrityError(
      `The files of the skill '${skill.name}' are not the ones that were approved.`
    );
  }
  return openSavedFiles(skill, files);
}
