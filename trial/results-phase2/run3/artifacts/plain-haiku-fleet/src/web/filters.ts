// The readings filters, as the API names them. They are kept in the page's URL so each list is shareable.

export const FILTER_KEYS = [
  "vanId",
  "driver",
  "readAt.gte",
  "readAt.lt",
  "odometerKm.gte",
  "odometerKm.lte",
] as const;

export type Filters = Record<(typeof FILTER_KEYS)[number], string>;

export const emptyFilters: Filters = {
  vanId: "",
  driver: "",
  "readAt.gte": "",
  "readAt.lt": "",
  "odometerKm.gte": "",
  "odometerKm.lte": "",
};

export function filtersFrom(params: URLSearchParams): Filters {
  const filters: Filters = { ...emptyFilters };
  for (const key of FILTER_KEYS) filters[key] = params.get(key) ?? "";
  return filters;
}
