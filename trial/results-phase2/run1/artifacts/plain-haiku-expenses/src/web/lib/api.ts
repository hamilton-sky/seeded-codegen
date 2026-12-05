export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface CostCentre {
  id: string;
  code: string;
  name: string;
  budget: number;
  approvedTotal: number;
}

export interface CostCentreInput {
  code: string;
  name: string;
  budget: number;
}

export interface Expense {
  id: string;
  costCentreId: string;
  description: string;
  category: string;
  amount: number;
  spentOn: string;
  notes: string | null;
  receipt: string | null;
  status: string;
  claimantId: string;
  approvedBy: string | null;
}

export interface ExpenseInput {
  costCentreId: string;
  description: string;
  category: string;
  amount: number;
  spentOn: string;
  notes?: string | null;
  receipt?: string | null;
}

export interface ExpenseList {
  items: Expense[];
  total: number;
}

export interface UploadedFile {
  id: string;
  name: string;
  size: number;
  contentType: string;
}

export type MoveName = "submit" | "approve" | "reject" | "reopen" | "pay";

// The user the UI acts as is kept in localStorage; no user means no identity headers.
export function identityHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const userId = localStorage.getItem("codegen-user-id");
  if (userId) {
    headers["x-user-id"] = userId;
    const role = localStorage.getItem("codegen-user-role");
    if (role) headers["x-user-role"] = role;
  }
  return headers;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  form?: FormData;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = identityHeaders();
  let body: BodyInit | undefined;
  if (options.form) {
    body = options.form;
  } else if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  const res = await fetch(path, { method: options.method ?? "GET", headers, body });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { error?: unknown };
  if (!res.ok) {
    const message = typeof data.error === "string" ? data.error : `The request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export const api = {
  costCentres: {
    list: () => request<CostCentre[]>("/cost-centres"),
    get: (id: string) => request<CostCentre>(`/cost-centres/${id}`),
    expenses: (id: string) => request<ExpenseList>(`/cost-centres/${id}/expenses?limit=100`),
    create: (input: CostCentreInput) => request<CostCentre>("/cost-centres", { method: "POST", body: input }),
    update: (id: string, input: CostCentreInput) =>
      request<CostCentre>(`/cost-centres/${id}`, { method: "PATCH", body: input }),
    remove: (id: string) => request<void>(`/cost-centres/${id}`, { method: "DELETE" }),
  },
  expenses: {
    list: (params: Record<string, string>) =>
      request<ExpenseList>(`/expenses?${new URLSearchParams(params).toString()}`),
    get: (id: string) => request<Expense>(`/expenses/${id}`),
    create: (input: ExpenseInput) => request<Expense>("/expenses", { method: "POST", body: input }),
    update: (id: string, input: ExpenseInput) =>
      request<Expense>(`/expenses/${id}`, { method: "PATCH", body: input }),
    remove: (id: string) => request<void>(`/expenses/${id}`, { method: "DELETE" }),
    move: (id: string, move: MoveName) => request<Expense>(`/expenses/${id}/${move}`, { method: "POST" }),
  },
  files: {
    upload: (file: File) => {
      const form = new FormData();
      form.append("file", file, file.name);
      return request<UploadedFile>("/files", { method: "POST", form });
    },
  },
};

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}
