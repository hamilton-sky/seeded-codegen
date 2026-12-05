export type Unit = "kg" | "l" | "each";
export type Section = "starter" | "main" | "dessert" | "drink";
export type DishStatus = "draft" | "on-menu" | "retired";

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
  status: DishStatus;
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

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export async function api<T>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  const res = await fetch(path, init);
  if (res.status === 204) return undefined as unknown as T;
  const data: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data ? String(data.error) : res.statusText;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

/** Adds the non-empty params to a path as a query string. */
export function withQuery(path: string, params: Record<string, string>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== "") search.set(key, value);
  }
  const qs = search.toString();
  return qs === "" ? path : `${path}?${qs}`;
}
