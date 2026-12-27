import { authenticatedChatFetch } from "../api/chatApi";

const FILE_PATH = /^\/api\/conversations\/[^/]+\/files\/([^/]+)$/;
/** Files kept in storage carry an ID in front of their name. */
const STORAGE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}-/i;
const PICTURE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
};
const MAX_REMEMBERED = 20;
/** A chat is only saved once its first answer is under way, so its files may take a moment. */
const RETRY_DELAYS_MS = [1_000, 3_000];

export interface GeneratedFile {
  path: string;
  name: string;
  /** Set for a picture. */
  pictureType?: string;
}

/** The file that Sara made behind a link, or null for any other link. */
export function generatedFileOf(href: string): GeneratedFile | null {
  if (typeof window === "undefined") return null;
  const url = new URL(href, window.location.href);
  const key = url.origin === window.location.origin && FILE_PATH.exec(url.pathname)?.[1];
  if (!key) return null;
  let name = key;
  try {
    name = decodeURIComponent(key);
  } catch {
    // Shown as it is.
  }
  name = name.replace(STORAGE_ID, "");
  const pictureType = PICTURE_TYPES[name.split(".").at(-1)?.toLowerCase() ?? ""];
  return { path: url.pathname, name, ...(pictureType ? { pictureType } : {}) };
}

async function fetchFile(
  { path, pictureType }: GeneratedFile,
  fetchAsUser: typeof authenticatedChatFetch
): Promise<Blob> {
  // Such a file only opens with the user's token, which a plain link does not send.
  let response = await fetchAsUser(`${path}?link=1`);
  for (const delay of RETRY_DELAYS_MS) {
    if (response.status !== 404) break;
    await new Promise((resolve) => setTimeout(resolve, delay));
    response = await fetchAsUser(`${path}?link=1`);
  }
  // Files in storage are answered with a short-lived link instead of their bytes.
  if (response.ok && !response.headers.has("Content-Disposition")) {
    const { url } = (await response.json()) as { url: string };
    response = await fetch(url);
  }
  if (!response.ok) throw new Error("This file is not available.");
  const blob = await response.blob();
  return pictureType ? new Blob([blob], { type: pictureType }) : blob;
}

const remembered = new Map<string, Promise<Blob>>();

/** The content of a file that Sara made. Pictures are kept, as an answer is drawn many times. */
export function loadGeneratedFile(
  file: GeneratedFile,
  fetchAsUser: typeof authenticatedChatFetch = authenticatedChatFetch
): Promise<Blob> {
  if (!file.pictureType) return fetchFile(file, fetchAsUser);
  const known = remembered.get(file.path);
  if (known) return known;
  const loading = fetchFile(file, fetchAsUser);
  remembered.set(file.path, loading);
  loading.catch(() => remembered.delete(file.path));
  const oldest = remembered.keys().next().value;
  if (remembered.size > MAX_REMEMBERED && oldest) remembered.delete(oldest);
  return loading;
}

export async function downloadGeneratedFile(file: GeneratedFile): Promise<void> {
  const url = URL.createObjectURL(await loadGeneratedFile(file));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Safari still reads the address after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
