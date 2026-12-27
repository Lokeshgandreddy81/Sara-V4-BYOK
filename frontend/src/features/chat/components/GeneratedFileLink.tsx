import { useEffect, useState, type ReactNode } from "react";
import {
  downloadGeneratedFile,
  loadGeneratedFile,
  type GeneratedFile,
} from "../../../app/files/generatedFiles";
import { ImageLightboxModal } from "./ImageLightboxModal";

/** A link to a file that Sara made. Downloads it with the user's sign-in. */
export function GeneratedFileLink({
  file,
  children,
}: {
  file: GeneratedFile;
  children: ReactNode;
}) {
  const [state, setState] = useState<"ready" | "loading" | "failed">("ready");
  return (
    <>
      <a
        href={file.path}
        download={file.name}
        aria-busy={state === "loading"}
        onClick={(event) => {
          event.preventDefault();
          if (state === "loading") return;
          setState("loading");
          downloadGeneratedFile(file).then(
            () => setState("ready"),
            () => setState("failed")
          );
        }}
      >
        {children}
      </a>
      <span role="status">
        {state === "failed" ? " (Could not be downloaded. Try again.)" : null}
      </span>
    </>
  );
}

/** A picture that Sara made, shown in the answer. Opens large when clicked. */
export function GeneratedPicture({ file, alt }: { file: GeneratedFile; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const { path } = file;

  useEffect(() => {
    let created: string | undefined;
    let isCurrent = true;
    loadGeneratedFile(file).then(
      (blob) => {
        if (!isCurrent) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      },
      () => isCurrent && setHasFailed(true)
    );
    return () => {
      isCurrent = false;
      if (created) URL.revokeObjectURL(created);
    };
    // The path names the file; the object is a new one each time the answer is drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  if (hasFailed) return <span className="generated-picture-note">{alt} (picture unavailable)</span>;
  if (!url) {
    return (
      <span className="generated-picture-note" role="status">
        Loading {alt}…
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        className="generated-picture"
        aria-label={`Open picture: ${alt}`}
        onClick={() => setIsOpen(true)}
      >
        <img src={url} alt={alt} />
      </button>
      {isOpen && (
        <ImageLightboxModal
          src={url}
          alt={alt}
          fileName={file.name}
          onClose={() => setIsOpen(false)}
        />
      )}
    </>
  );
}
