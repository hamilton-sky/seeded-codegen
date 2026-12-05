import { QueryClient } from "@tanstack/react-query";
import type { Contract, ContractMove, ContractPage } from "../shared/contracts.ts";
import type { Supplier } from "../shared/suppliers.ts";

export class ApiError extends Error {
  status: number;
  fields: Record<string, string>;
  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false, staleTime: 5_000 },
  },
});

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined || body instanceof FormData ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "The server could not be reached");
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = undefined;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = undefined;
  }
  if (!res.ok) {
    const err = (data ?? {}) as { error?: string; fields?: Record<string, string> };
    throw new ApiError(res.status, err.error ?? `Request failed (${res.status})`, err.fields ?? {});
  }
  return data as T;
}

export const api = {
  suppliers: () => request<Supplier[]>("GET", "/suppliers"),
  supplier: (id: string) => request<Supplier>("GET", `/suppliers/${encodeURIComponent(id)}`),
  supplierContracts: (id: string) => request<Contract[]>("GET", `/suppliers/${encodeURIComponent(id)}/contracts`),
  createSupplier: (body: unknown) => request<Supplier>("POST", "/suppliers", body),
  updateSupplier: (id: string, body: unknown) => request<Supplier>("PATCH", `/suppliers/${encodeURIComponent(id)}`, body),
  deleteSupplier: (id: string) => request<void>("DELETE", `/suppliers/${encodeURIComponent(id)}`),

  contracts: (params: URLSearchParams) => request<ContractPage>("GET", `/contracts?${params.toString()}`),
  contract: (id: string) => request<Contract>("GET", `/contracts/${encodeURIComponent(id)}`),
  createContract: (body: unknown) => request<Contract>("POST", "/contracts", body),
  updateContract: (id: string, body: unknown) => request<Contract>("PATCH", `/contracts/${encodeURIComponent(id)}`, body),
  deleteContract: (id: string) => request<void>("DELETE", `/contracts/${encodeURIComponent(id)}`),
  moveContract: (id: string, move: ContractMove) =>
    request<Contract>("POST", `/contracts/${encodeURIComponent(id)}/${move}`),

  upload: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ id: string; filename: string }>("POST", "/files", form);
  },
};

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
