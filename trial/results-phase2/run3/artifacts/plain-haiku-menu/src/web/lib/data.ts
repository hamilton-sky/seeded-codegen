import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useSearchParams } from "react-router";

import { api } from "./api";
import type { DishLine } from "./types";

/** The list's query string, taken from the URL (filters and search). */
export function useListQuery(): string {
  const [searchParams] = useSearchParams();
  return useMemo(() => {
    const query = new URLSearchParams();
    searchParams.forEach((value, key) => {
      if (value !== "") {
        query.set(key, value);
      }
    });
    return query.toString();
  }, [searchParams]);
}

export function useList<T>(path: string, query = "") {
  return useQuery<T[]>({
    queryKey: ["api", path, "list", query],
    queryFn: () => api.get<T[]>(`/${path}${query ? `?${query}` : ""}`),
  });
}

export function useRow<T>(path: string, id: string) {
  return useQuery<T>({
    queryKey: ["api", path, "row", id],
    queryFn: () => api.get<T>(`/${path}/${id}`),
  });
}

export function useRecipe(dishId: string) {
  return useQuery<DishLine[]>({
    queryKey: ["api", "dishes", dishId, "recipe"],
    queryFn: () => api.get<DishLine[]>(`/dishes/${dishId}/dish-lines`),
  });
}
