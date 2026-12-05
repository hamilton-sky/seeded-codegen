import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export const UNITS = ["kg", "l", "each"] as const;
export const SECTIONS = ["starter", "main", "dessert", "drink"] as const;
export const STATUSES = ["draft", "on-menu", "retired"] as const;

export type Unit = (typeof UNITS)[number];
export type Section = (typeof SECTIONS)[number];
export type Status = (typeof STATUSES)[number];

export interface Ingredient {
  id: string;
  name: string;
  unit: Unit;
  costPerUnit: number;
}

export interface Dish {
  id: string;
  name: string;
  section: Section;
  price: number;
  cost: number;
  margin: number;
  lowMargin: boolean;
  lineCount: number;
  status: Status;
}

export interface DishLine {
  id: string;
  dishId: string;
  ingredientId: string;
  quantity: number;
  lineCost: number;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** One request to the API. Errors carry the server's `error` message. */
export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const hasBody = body !== undefined;
  const response = await fetch(path, {
    method,
    headers: hasBody ? { "Content-Type": "application/json" } : undefined,
    body: hasBody ? JSON.stringify(body) : undefined,
  });
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  const data: unknown = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : `The request failed (${response.status}).`;
    throw new ApiError(message, response.status);
  }
  return data as T;
}

/** A query string for the parameters that have a value. */
export function qs(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export function useIngredients(params: Record<string, string | undefined> = {}) {
  const query = qs(params);
  return useQuery({
    queryKey: ["ingredients", query],
    queryFn: () => request<Ingredient[]>("GET", `/ingredients${query}`),
  });
}

export function useIngredient(id: string) {
  return useQuery({
    queryKey: ["ingredient", id],
    queryFn: () => request<Ingredient>("GET", `/ingredients/${encodeURIComponent(id)}`),
  });
}

export function useDishes(params: Record<string, string | undefined> = {}) {
  const query = qs(params);
  return useQuery({
    queryKey: ["dishes", query],
    queryFn: () => request<Dish[]>("GET", `/dishes${query}`),
  });
}

export function useDish(id: string) {
  return useQuery({
    queryKey: ["dish", id],
    queryFn: () => request<Dish>("GET", `/dishes/${encodeURIComponent(id)}`),
  });
}

export function useDishLines(dishId: string) {
  return useQuery({
    queryKey: ["dish-lines", dishId],
    queryFn: () => request<DishLine[]>("GET", `/dishes/${encodeURIComponent(dishId)}/dish-lines`),
  });
}

/**
 * A change to the server. Whatever it touches (a price changes every dish that uses the
 * ingredient), every cached read is refetched afterwards.
 */
export function useChange<TInput, TOutput>(run: (input: TInput) => Promise<TOutput>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => {
      void queryClient.invalidateQueries();
    },
  });
}
