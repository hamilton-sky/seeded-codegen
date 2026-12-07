// The Export and Import buttons of a list whose resource declares `csv`: Export downloads the list as the page shows
// it (its filters), Import sends a CSV file and shows the line the server refused it at. Sent with the signed-in
// user's headers, so neither is a plain link. Copied as is into every --ui app (src/web/runtime/csv-actions.tsx).
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import { Button } from "../ui/index.tsx";
import { ApiError, errorText, signedIn } from "./api.ts";
import { afterChange } from "./cache.ts";
import type { ResourceConfig } from "./config.ts";
import { Notice } from "./files.tsx";

/** The message of a refused request: the server's `error`, else its status. */
async function refusal(res: Response): Promise<string> {
  const text = await res.text();
  try {
    const body = JSON.parse(text) as { error?: unknown };
    if (typeof body.error === "string") return body.error;
  } catch {
    // Not JSON: the status says enough.
  }
  return `The server answered ${res.status}`;
}

/** What a list header shows for csv: the buttons, and `notice`, the message of the last import or export, for the page body. */
export function useCsv(resource: ResourceConfig, filters: Record<string, string>): { buttons: ReactNode; notice: ReactNode } {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const p = resource.path;
  const csv = resource.csv;
  if (!csv) return { buttons: null, notice: null };

  const download = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const params = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== ""));
      const res = await fetch(`/${p}.csv${params.size ? `?${params.toString()}` : ""}`, { headers: signedIn() });
      if (!res.ok) throw new ApiError(res.status, await refusal(res));
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `${p}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e) });
    }
    setBusy(false);
  };

  const send = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/${p}/import`, { method: "POST", headers: { ...signedIn(), "content-type": "text/csv" }, body: await file.text() });
      if (!res.ok) throw new ApiError(res.status, await refusal(res));
      const { imported } = (await res.json()) as { imported: number };
      setMessage({ tone: "success", text: `Imported ${imported} ${imported === 1 ? resource.singular.toLowerCase() : resource.title.toLowerCase()}.` });
      await afterChange(client, p);
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e) });
    }
    setBusy(false);
  };

  return {
    buttons: (
      <>
        {csv.export ? (
          <Button data-testid={`${p}-export`} disabled={busy} icon="download" onClick={() => void download()} variant="secondary">
            Export CSV
          </Button>
        ) : null}
        {csv.import ? (
          <>
            <input
              accept=".csv,text/csv"
              aria-label={`Import ${resource.title.toLowerCase()} from a CSV file`}
              data-testid={`${p}-import-file`}
              hidden
              onChange={(e) => {
                const el = e.target;
                void send(el.files?.[0]).then(() => {
                  el.value = "";
                });
              }}
              ref={input}
              type="file"
            />
            <Button data-testid={`${p}-import`} disabled={busy} icon="upload" onClick={() => input.current?.click()} variant="secondary">
              Import CSV
            </Button>
          </>
        ) : null}
      </>
    ),
    notice: message ? (
      <Notice testId={`${p}-csv-notice`} tone={message.tone}>
        {message.text}
      </Notice>
    ) : null,
  };
}
