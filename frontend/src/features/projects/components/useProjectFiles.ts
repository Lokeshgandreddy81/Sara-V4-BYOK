import { useRef, useState } from "react";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { revokeChatAttachmentPreviewUrls } from "../../../app/files/chatAttachments";
import { readProjectFiles } from "./projectFiles";
import type { ProjectFile } from "./projectTypes";

export interface ProjectFilesNotice {
  text: string;
  isError: boolean;
}

/** Adds files to a project, and says what happens meanwhile: a long PDF takes a while to read. */
export function useProjectFiles(existing: ProjectFile[], onAdd: (files: ProjectFile[]) => void) {
  const userId = useChatAuth().user?.uid ?? null;
  const [notice, setNotice] = useState<(ProjectFilesNotice & { userId: string | null }) | null>(
    null
  );
  const say = (text: string, isError = false) => setNotice({ text, isError, userId });
  const latest = useRef({ existing, onAdd, userId });
  latest.current = { existing, onAdd, userId };

  const addFiles = async (selected: File[]) => {
    if (selected.length === 0) return;
    const what = selected.length === 1 ? selected[0]!.name : `${selected.length} files`;
    say(`Adding ${what}…`);
    try {
      const { files, errors } = await readProjectFiles(selected, latest.current.existing, userId);
      if (latest.current.userId !== userId) {
        revokeChatAttachmentPreviewUrls(files);
        return;
      }
      latest.current.onAdd(files);
      if (errors.length > 0) say(errors.join(" "), true);
      else setNotice(null);
    } catch (error) {
      say(error instanceof Error ? error.message : "The files could not be read.", true);
    }
  };
  return { addFiles, notice: notice?.userId === userId ? notice : null };
}
