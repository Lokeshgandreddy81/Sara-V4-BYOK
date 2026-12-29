import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle, X } from "lucide-react";
import type { ChatAttachmentFile } from "../../../app/files/chatAttachments";

export type AttachmentKind = "image" | "pdf" | "spreadsheet" | "code" | "text";

export interface AttachmentVisualMeta {
  kind: AttachmentKind;
  label: string;
}

export interface FileReadProgress {
  current: number;
  total: number;
  fileName: string;
  phase?: "reading" | "extracting";
}

export function formatAttachmentSize(bytes: number): string {
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1_000).toFixed(1)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function isImageAttachment(
  file: Pick<ChatAttachmentFile, "name" | "type" | "mimeType" | "previewUrl">
): boolean {
  const mime = (file.mimeType || file.type || "").toLowerCase();
  if (mime.startsWith("image/")) return true;
  if (/\.(png|jpe?g|webp|gif|avif|heic)$/i.test(file.name)) return true;
  return Boolean(file.previewUrl?.startsWith("data:image/"));
}

export function getAttachmentVisualMeta(
  file: Pick<ChatAttachmentFile, "name" | "type" | "mimeType" | "previewUrl">
): AttachmentVisualMeta {
  const mime = (file.mimeType || file.type || "").toLowerCase();
  const name = file.name.toLowerCase();

  if (isImageAttachment(file)) {
    const ext = name.split(".").pop()?.toUpperCase();
    return {
      kind: "image",
      label: ext && ext.length <= 4 ? ext : "IMG",
    };
  }

  if (mime === "application/pdf" || name.endsWith(".pdf")) {
    return { kind: "pdf", label: "PDF" };
  }

  if (mime.includes("csv") || mime.includes("spreadsheet") || /\.(csv|xlsx?)$/i.test(name)) {
    const ext = name.endsWith(".csv") ? "CSV" : "SHEET";
    return { kind: "spreadsheet", label: ext };
  }

  if (
    mime === "application/json" ||
    mime === "application/xml" ||
    /\.(json|xml|ya?ml|ts|tsx|js|jsx|py|rs|go|sh|sql|html|css)$/i.test(name)
  ) {
    const ext = name.split(".").pop()?.toUpperCase() || "CODE";
    return {
      kind: "code",
      label: ext.length <= 5 ? ext : "CODE",
    };
  }

  const ext = name.split(".").pop()?.toUpperCase();
  return {
    kind: "text",
    label: ext && ext.length <= 4 ? ext : "FILE",
  };
}

interface AttachmentSidePreviewPanelProps {
  file: ChatAttachmentFile;
  meta: AttachmentVisualMeta;
  onClose: () => void;
}

const AttachmentSidePreviewPanel: React.FC<AttachmentSidePreviewPanelProps> = ({
  file,
  meta,
  onClose,
}) => {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [onClose]);

  const showPdfFrame = meta.kind === "pdf" && Boolean(file.previewUrl);

  return createPortal(
    <aside
      data-chat-surface="opencode"
      role="dialog"
      aria-modal="false"
      aria-label={`Preview ${file.name}`}
      className="fixed inset-y-0 right-0 z-[115] flex w-full sm:w-[min(44vw,640px)] flex-col border-l border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] shadow-[-12px_0_40px_-16px_rgba(0,0,0,0.22)] animate-in slide-in-from-right-4 duration-200"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="shrink-0 rounded-full border-0 bg-[var(--surface-inset,#ededed)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-weak,#5c5c5c)]">
            {meta.label}
          </span>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-[var(--text-strong,#161616)]" title={file.name}>
              {file.name}
            </div>
            <div className="text-[11px] text-[var(--text-muted,#808080)] tabular-nums">
              {formatAttachmentSize(file.size)}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {showPdfFrame && file.previewUrl && (
            <a
              href={file.previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 items-center rounded-md px-2.5 text-[12px] font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
            >
              Open
            </a>
          )}
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label={`Close ${file.name} preview`}
            title="Close preview (Esc)"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted,#808080)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] cursor-pointer border-0 bg-transparent"
          >
            <X size={16} strokeWidth={2} />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto bg-[var(--surface-raised,#fafafa)]">
        {showPdfFrame ? (
          <object
            data={file.previewUrl}
            type="application/pdf"
            aria-label={`PDF preview: ${file.name}`}
            className="block h-full w-full border-0 bg-[var(--surface-raised,#fafafa)]"
          >
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-[var(--text-weak,#5c5c5c)]">
              <p className="m-0">Inline PDF preview is unavailable in this browser.</p>
              <a
                href={file.previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-[var(--text-strong,#161616)] underline underline-offset-2"
              >
                Open {file.name}
              </a>
            </div>
          </object>
        ) : file.content ? (
          <pre className="m-0 min-h-full whitespace-pre-wrap break-words bg-[var(--surface-base,#ffffff)] p-5 font-mono text-[12.5px] leading-[1.6] text-[var(--text-strong,#161616)]">
            {file.content}
          </pre>
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-xs text-[var(--text-muted,#808080)]">
            No preview content available for this file.
          </div>
        )}
      </div>
    </aside>,
    document.body
  );
};

export interface ComposerAttachmentsProps {
  attachments: ChatAttachmentFile[];
  isReadingFiles: boolean;
  fileReadProgress: FileReadProgress | null;
  onRemoveAttachment: (fileId: string) => void;
  onOpenImageLightbox: (image: {
    src: string;
    alt: string;
    fileName?: string;
    fileSize?: string;
  }) => void;
}

export const ComposerAttachments: React.FC<ComposerAttachmentsProps> = ({
  attachments,
  isReadingFiles,
  fileReadProgress,
  onRemoveAttachment,
  onOpenImageLightbox,
}) => {
  const [previewingFile, setPreviewingFile] = useState<ChatAttachmentFile | null>(null);

  if (attachments.length === 0 && !isReadingFiles) return null;

  return (
    <>
      <div
        className="flex flex-wrap items-center gap-2.5 px-3.5 pt-3 pb-0.5 animate-in fade-in slide-in-from-bottom-1 duration-150"
        aria-label="Attached files"
      >
        {attachments.map((file) => {
          const isImg = isImageAttachment(file);
          const meta = getAttachmentVisualMeta(file);
          const imageSrc =
            file.previewUrl ||
            (file.base64Data
              ? `data:${file.mimeType || file.type || "image/jpeg"};base64,${file.base64Data}`
              : undefined);
          const canPreview = isImg
            ? Boolean(imageSrc)
            : Boolean(file.content || (meta.kind === "pdf" && file.previewUrl));

          const displayName = file.name.replace(/\.[^.]+$/, "") || file.name;

          return (
            <div
              key={file.id}
              className="group/chip relative flex h-[108px] w-[128px] max-w-full shrink-0 flex-col rounded-[12px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#f5f5f5)] p-3 text-left transition-colors hover:border-[var(--border-strong,rgba(0,0,0,0.24))]"
            >
              <button
                type="button"
                disabled={!canPreview}
                onClick={() => {
                  if (isImg && imageSrc) {
                    onOpenImageLightbox({
                      src: imageSrc,
                      alt: file.name,
                      fileName: file.name,
                      fileSize: formatAttachmentSize(file.size),
                    });
                    return;
                  }
                  if (canPreview) {
                    setPreviewingFile(file);
                  }
                }}
                aria-label={`Preview ${file.name}`}
                title={canPreview ? `Click to preview: ${file.name}` : file.name}
                className={`flex h-full w-full min-w-0 flex-col justify-between gap-2 border-0 bg-transparent p-0 text-left ${
                  canPreview ? "cursor-pointer" : "cursor-default"
                }`}
              >
                <span className="line-clamp-3 w-full pr-3 [overflow-wrap:anywhere] text-[11.5px] font-medium leading-[1.35] text-[var(--text-strong,#161616)]">
                  {displayName}
                </span>
                <span className="flex w-full items-center justify-between gap-1.5">
                  <span className="inline-flex shrink-0 items-center rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-1.5 py-0.5 text-[9.5px] font-semibold uppercase leading-none tracking-[0.04em] text-[var(--text-weak,#5c5c5c)]">
                    {meta.label}
                  </span>
                  <span className="truncate text-[10px] font-normal tabular-nums text-[var(--text-muted,#808080)]">
                    {formatAttachmentSize(file.size)}
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (previewingFile?.id === file.id) {
                    setPreviewingFile(null);
                  }
                  onRemoveAttachment(file.id);
                }}
                className="absolute top-1.5 right-1.5 z-10 flex max-lg:!h-8 max-lg:!w-8 lg:!h-[18px] lg:!w-[18px] lg:!min-h-0 lg:!min-w-0 items-center justify-center rounded-md border-0 bg-transparent p-0 text-[var(--text-muted,#808080)] transition-[opacity,background-color,color] hover:bg-[var(--surface-base,#ffffff)] hover:text-[var(--text-strong,#161616)] lg:opacity-0 lg:group-hover/chip:opacity-100 lg:group-focus-within/chip:opacity-100 cursor-pointer"
                aria-label={`Remove ${file.name}`}
                title={`Remove ${file.name}`}
              >
                <X size={11} strokeWidth={2} />
              </button>
            </div>
          );
        })}

        {isReadingFiles && (
          <div
            className="inline-flex items-center gap-2 rounded-[10px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#f5f5f5)] px-3 py-2 text-[12px] text-[var(--text-weak,#5c5c5c)] tabular-nums"
            role="status"
          >
            <LoaderCircle size={13} className="animate-spin text-[var(--text-muted,#808080)]" />
            <span>
              {fileReadProgress?.phase === "extracting" ? "Extracting PDF" : "Preparing file"}{" "}
              {fileReadProgress?.current ?? 1} of {fileReadProgress?.total ?? 1}
              {fileReadProgress?.fileName ? ` · ${fileReadProgress.fileName}` : "…"}
            </span>
          </div>
        )}
      </div>

      {previewingFile && (
        <AttachmentSidePreviewPanel
          file={previewingFile}
          meta={getAttachmentVisualMeta(previewingFile)}
          onClose={() => setPreviewingFile(null)}
        />
      )}
    </>
  );
};
