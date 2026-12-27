import type {
  SkillApprovalStatus,
  SkillFileRecord,
  SkillRecord,
  SkillRepository,
} from "../repositories/skillRepository.js";
import type { ParsedSkillPackage } from "./skillParser.js";
import { createSkillStoragePath, persistSkillFiles } from "./skillStorage.js";
import { createApproval } from "./skillTrust.js";

/** Saves the next version of a skill. Null when someone else has changed it in the meantime. */
export async function saveNextVersion(
  repo: SkillRepository,
  existing: SkillRecord,
  parsed: ParsedSkillPackage,
  approvalStatus: SkillApprovalStatus
): Promise<{ skill: SkillRecord; files: SkillFileRecord[] } | null> {
  const version = existing.version + 1;
  const storagePath = createSkillStoragePath(existing.id, version);
  await persistSkillFiles(storagePath, parsed.files);

  const saved = await repo.replacePackage(existing.id, existing.version, {
    description: parsed.description,
    storagePath,
    toolsRequired: parsed.toolsRequired ?? [],
    changelog: parsed.changelog ?? null,
    approvalStatus,
    approval:
      approvalStatus === "approved"
        ? createApproval({ id: existing.id, version }, parsed.files)
        : undefined,
    files: parsed.files,
    agents: parsed.agents ?? [],
  });
  if (saved) await linkCategories(repo, existing.id, parsed);
  return saved;
}

export async function linkCategories(
  repo: SkillRepository,
  skillId: string,
  { categories = [] }: ParsedSkillPackage
): Promise<void> {
  for (const name of categories) {
    await repo.linkSkillCategory(skillId, await repo.ensureCategory(name));
  }
}
