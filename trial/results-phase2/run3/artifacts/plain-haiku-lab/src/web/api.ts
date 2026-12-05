export type Kind = "blood" | "tissue" | "water" | "soil";
export const KINDS: readonly Kind[] = ["blood", "tissue", "water", "soil"];
export type SampleStatus = "received" | "in-analysis" | "reported" | "disposed";
export type Step = "received" | "moved" | "aliquoted" | "analysed" | "disposed";
export const STEPS: readonly Step[] = ["received", "moved", "aliquoted", "analysed", "disposed"];

export interface Sample {
  id: string;
  number: string;
  kind: Kind;
  collectedAt: string;
  location: string;
  temperature: number;
  notes: string | null;
  status: SampleStatus;
  archivedAt: string | null;
  handlingCount: number;
}

export interface Handling {
  id: string;
  sampleId: string;
  handledBy: string;
  handledAt: string;
  step: Step;
  note: string | null;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** One request to the API. Refusals throw an ApiError carrying the server's `error` text. */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const data: unknown = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data
        ? String(data.error)
        : response.statusText;
    throw new ApiError(response.status, message);
  }
  return data as T;
}
