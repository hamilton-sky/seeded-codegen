// Attachments in the UI: the control of a `file` or `image` field (a native file input that uploads at once and keeps
// the upload's id), and how such a field's value is shown (a thumbnail for an image, a download link for a file).
// The value of a field is the id POST /files answered; the name comes from GET /files/:id/info.
// Copied as is into every --ui app (src/web/runtime/files.tsx).
import { useEffect, useState, type ReactNode } from "react";
import { Alert } from "../ui/index.tsx";
import { errorText, signedIn } from "./api.ts";
import type { FieldConfig } from "./config.ts";

/** What /files answers about an upload. */
export type FileInfo = { id: string; name: string; size: number; contentType: string };

/** The infos fetched so far, by id: a table of rows shows each file's name without asking twice. */
const known = new Map<string, FileInfo | null>();

/** The info of an upload, or null while it loads or when there is none. */
export function useFileInfo(id: string | undefined): FileInfo | null {
  const [info, setInfo] = useState<FileInfo | null>(id ? (known.get(id) ?? null) : null);
  useEffect(() => {
    if (!id) {
      setInfo(null);
      return;
    }
    const cached = known.get(id);
    if (cached !== undefined) {
      setInfo(cached);
      return;
    }
    let live = true;
    fetch(`/files/${encodeURIComponent(id)}/info`, { headers: signedIn() })
      .then((r) => (r.ok ? (r.json() as Promise<FileInfo>) : null))
      .catch(() => null)
      .then((found) => {
        known.set(id, found);
        if (live) setInfo(found);
      });
    return () => {
      live = false;
    };
  }, [id]);
  return info;
}

/** POST /files with `file` as multipart form data: the upload's info, or the server's message as an Error. */
export async function uploadFile(file: File): Promise<FileInfo> {
  const form = new FormData();
  form.append("file", file, file.name);
  let res: Response;
  try {
    res = await fetch("/files", { method: "POST", body: form, headers: signedIn() });
  } catch (e) {
    throw new Error(`The upload did not reach the server: ${errorText(e)}`);
  }
  const text = await res.text();
  let body: { error?: unknown } & Partial<FileInfo> = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    // Not JSON: the status below says enough.
  }
  if (!res.ok) throw new Error(typeof body.error === "string" ? body.error : `The upload answered ${res.status}`);
  known.set(body.id!, body as FileInfo);
  return body as FileInfo;
}

const sizeText = (n: number): string => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** A file's value as shown: an image as a thumbnail that opens the picture, any other file as a download link. */
export function FileValue({ field, id, small = false }: { field: FieldConfig; id: string; small?: boolean }): ReactNode {
  const info = useFileInfo(id);
  const url = `/files/${encodeURIComponent(id)}`;
  const name = info?.name ?? "Download";
  const isImage = field.kind === "image" || (info?.contentType ?? "").startsWith("image/");
  if (isImage && info !== null && info.contentType.startsWith("image/"))
    return (
      <a className="ui-file-thumb" data-testid={`file-${field.name}`} href={url} rel="noreferrer" target="_blank" title={name}>
        <img alt={name} className={small ? "ui-file-img ui-file-img-small" : "ui-file-img"} loading="lazy" src={url} />
      </a>
    );
  return (
    <a className="ui-file-link ui-wrap" data-testid={`file-${field.name}`} download={info?.name ?? ""} href={url}>
      {name}
    </a>
  );
}

/**
 * The control of a file or image field: id and data-testid `<p>-field-<f>` on the native input, its error at
 * `#<id>-error`. Choosing a file uploads it at once; the field then holds the upload's id (`value`, "" for none).
 */
export function FileControl({
  id,
  field,
  value,
  error,
  onChange,
}: {
  id: string;
  field: FieldConfig;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const info = useFileInfo(value || undefined);
  const shown = problem ?? error;
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setProblem(null);
    try {
      onChange((await uploadFile(file)).id);
    } catch (e) {
      setProblem(errorText(e));
    }
    setBusy(false);
  };
  return (
    <div className="ui-file" data-testid={`${id}-group`}>
      <label className="ui-file-label" htmlFor={id}>
        {field.label}
      </label>
      <input
        accept={(field.accept ?? []).join(",") || undefined}
        aria-describedby={shown ? `${id}-error` : undefined}
        aria-invalid={shown ? true : undefined}
        className="ui-file-input"
        data-testid={id}
        disabled={busy}
        id={id}
        onChange={(e) => {
          const input = e.target;
          void pick(input.files?.[0]).then(() => {
            input.value = "";
          });
        }}
        type="file"
      />
      {busy ? <span className="ui-file-note">Uploading…</span> : null}
      {value && !busy ? (
        <span className="ui-file-current" data-testid={`${id}-current`}>
          <FileValue field={field} id={value} small />
          {info ? <span className="ui-file-note">{sizeText(info.size)}</span> : null}
          {field.required ? null : (
            <button className="ui-file-clear" data-testid={`${id}-clear`} onClick={() => onChange("")} type="button">
              Remove
            </button>
          )}
        </span>
      ) : null}
      {shown ? (
        <p className="ui-file-error" id={`${id}-error`} role="alert">
          {shown}
        </p>
      ) : null}
    </div>
  );
}

/** A refused import or export, shown above the table. */
export function Notice({ tone, children, testId }: { tone: "error" | "success"; children: ReactNode; testId: string }) {
  return (
    <Alert data-testid={testId} tone={tone}>
      {children}
    </Alert>
  );
}
