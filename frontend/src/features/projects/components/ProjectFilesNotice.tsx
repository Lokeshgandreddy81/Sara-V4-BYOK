import type { ProjectFilesNotice as Notice } from "./useProjectFiles";

export function ProjectFilesNotice({ notice }: { notice: Notice | null }) {
  if (!notice) return null;
  return (
    <p
      role={notice.isError ? "alert" : "status"}
      className={`text-xs ${notice.isError ? "text-rose-700" : "text-neutral-500"}`}
    >
      {notice.text}
    </p>
  );
}
