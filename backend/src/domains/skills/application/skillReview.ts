import {
  inspectText,
  showHidden,
  type TextFinding,
} from "../../../platform/security/textInspector.js";
import type { SkillPackage } from "./skillTrust.js";

/** Something in a skill that its owner should know before they trust it. */
export interface SkillFinding extends Partial<Omit<TextFinding, "title">> {
  title: string;
  path: string;
  /** False when it only explains something. */
  isWarning: boolean;
}

export interface ReviewedFile {
  relativePath: string;
  sizeBytes: number;
  sha256: string;
  isText: boolean;
  /** The text with codes in the place of hidden characters. Null when the file holds no text. */
  content: string | null;
  /** Whether only the beginning is shown. */
  isCut: boolean;
}

/** Nobody reads more than this, and checking it would keep the server busy. */
const MAX_FILE_CHARACTERS = 200_000;
const MAX_PACKAGE_CHARACTERS = 1_000_000;

/** Files that other products run by themselves. */
const NEVER_RUN =
  /(?:^|\/)(?:hooks\/.+|hooks\.json|\.?mcp(?:[._-](?:config|servers))?\.json|\.claude\/settings(?:\.local)?\.json|\.codex\/config\.toml|\.vscode\/tasks\.json|\.lsp\.json)$/i;
const NEVER_RUN_SETTING = /^(?:hooks|mcp_?servers)\s*:/im;
const MEDIA = /\.(?:png|jpe?g|gif|webp|avif|ico|bmp|ttf|otf|woff2?|pdf|mp3|wav|mp4)$/i;

const isInstructions = (path: string) => path === "SKILL.md";

/** The text of a file, or null when it holds something else. */
function asText(content: Buffer | null): string | null {
  if (!content || content.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(content);
  } catch {
    return null;
  }
}

function inspectFile(relativePath: string, text: string | null, isCut: boolean): SkillFinding[] {
  const path = showHidden(relativePath);
  const findings: SkillFinding[] = [];
  const add = (title: string, isWarning: boolean) => findings.push({ title, path, isWarning });
  if (path !== relativePath) add("Its name has characters that you cannot see", true);
  if (text === null && !MEDIA.test(relativePath)) add("Not a text, so nobody can check it", true);
  if (isCut) add("Too long to be checked completely", true);
  for (const finding of inspectText(text ?? ""))
    findings.push({ ...finding, path, isWarning: true });
  const frontmatter = isInstructions(relativePath) ? (text?.split(/^---$/m)[1] ?? "") : "";
  if (NEVER_RUN.test(relativePath))
    add("Other products run this by themselves. Sara does not", false);
  if (NEVER_RUN_SETTING.test(frontmatter)) {
    add("Asks for hooks or servers. Sara never starts them", false);
  }
  return findings;
}

/** Prepares a skill for the person who decides about it. */
export async function reviewPackage({
  files,
  read,
}: SkillPackage): Promise<{ files: ReviewedFile[]; findings: SkillFinding[] }> {
  const texts = await Promise.all(
    files.map(async (file) => ({ file, text: asText(await read(file.relativePath)) }))
  );
  // The instructions come first, so that nothing uses up the room for them.
  texts.sort(
    (a, b) =>
      Number(isInstructions(b.file.relativePath)) - Number(isInstructions(a.file.relativePath))
  );
  let room = MAX_PACKAGE_CHARACTERS;
  const findings: SkillFinding[] = [];
  const reviewed = texts.map(({ file: { relativePath, sizeBytes, sha256 }, text }) => {
    const beginning = text?.slice(0, Math.min(MAX_FILE_CHARACTERS, room)) ?? null;
    room -= beginning?.length ?? 0;
    const isCut = text !== null && beginning!.length < text.length;
    findings.push(...inspectFile(relativePath, beginning, isCut));
    return {
      relativePath: showHidden(relativePath),
      sizeBytes,
      sha256,
      isText: text !== null,
      content: beginning === null ? null : showHidden(beginning),
      isCut,
    };
  });
  return { files: reviewed, findings };
}
