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
      className="fixed inset-y-0 right-0 z-[115] flex w-full sm:w-1/2 flex-col border-l border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] shadow-[-12px_0_40px_-16px_rgba(0,0,0,0.18)] animate-in slide-in-from-right-4 duration-200"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="shrink-0 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#ededed)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-weak,#5c5c5c)]">
            {meta.label}
          </span>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-[var(--text-strong,#161616)]" title={file.name}>
              {file.name}
            </div>
            <div className="text-[11px] text-neutral-400 tabular-nums">
              {formatAttachmentSize(file.size)}
            </div>
          </div>
        </div>
        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          aria-label={`Close ${file.name} preview`}
          title="Close preview (Esc)"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 cursor-pointer border-0 bg-transparent"
        >
          <X size={16} strokeWidth={2} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto bg-[var(--surface-raised,#fafafa)]">
        {showPdfFrame ? (
          <iframe
            src={file.previewUrl}
            title={`PDF preview: ${file.name}`}
            className="block h-full w-full border-0 bg-white"
          />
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

          return (
            <div
              key={file.id}
              className="group/chip relative inline-flex w-[184px] max-w-full shrink-0 flex-col rounded-lg border border-[var(--border-weak,#e5e5e5)] bg-[var(--surface-inset,#f5f5f5)] px-3 py-2 text-left transition-colors hover:bg-[var(--surface-raised,#eeeeee)]"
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
                className={`flex w-full min-w-0 max-lg:min-h-[44px] lg:!min-h-0 flex-col justify-center gap-0.5 border-0 bg-transparent p-0 text-left ${
                  canPreview ? "cursor-pointer" : "cursor-default"
                }`}
              >
                <span className="w-full truncate text-[12px] font-semibold leading-[16px] text-neutral-900">
                  {file.name}
                </span>
                <span className="text-[11px] font-normal uppercase leading-[15px] text-neutral-500">
                  {meta.label}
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
                className="absolute -top-1.5 -right-1.5 z-10 flex max-lg:!h-11 max-lg:!w-11 max-lg:min-h-[44px] max-lg:min-w-[44px] lg:!h-[18px] lg:!w-[18px] lg:!min-h-0 lg:!min-w-0 items-center justify-center rounded-full bg-neutral-500/85 p-0 text-white shadow-xs ring-2 ring-white transition-colors hover:bg-neutral-700 cursor-pointer border-0"
                aria-label={`Remove ${file.name}`}
                title={`Remove ${file.name}`}
              >
                <X size={10} strokeWidth={2.5} />
              </button>
            </div>
          );
        })}

        {isReadingFiles && (
          <div
            className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-weak,#e5e5e5)] bg-[var(--surface-inset,#f5f5f5)] px-3 py-2 text-[12px] text-neutral-600 tabular-nums"
            role="status"
          >
            <LoaderCircle size={13} className="animate-spin text-neutral-500" />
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
