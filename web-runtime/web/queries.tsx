// The hooks the pages read and change server state with: TanStack Query over api.ts, with the keys, optimistic
// updates and invalidation of cache.ts; and the hook that reads a resource's UI store (store.ts).
// Copied as is into every --ui app (src/web/runtime/queries.tsx).
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useStore } from "zustand";
import { afterChange, keys, optimisticEdit, optimisticRemove, rollback, settleRow } from "./cache.ts";
import { displayOf, type Body, type ResourceConfig, type Row } from "./config.ts";
import type { PageState } from "./store.ts";

/** What the page shows while a query runs, after it failed, and once it has data. */
export type Load<T> = { status: "loading" } | { status: "error"; error: unknown } | { status: "ok"; data: T };

/** A query's state as a Load: a page shows its data, its error or its Loading block, never two at once. */
function asLoad<T>(q: { status: "pending" | "error" | "success"; data: T | undefined; error: unknown }): Load<T> {
  if (q.status === "success") return { status: "ok", data: q.data as T };
  if (q.status === "error") return { status: "error", error: q.error };
  return { status: "loading" };
}

/** One page of a resource's list, with these filters. */
export function useList(resource: ResourceConfig, filters: Record<string, string>, page: number): Load<Row[]> {
  return asLoad(useQuery({ queryKey: keys.list(resource.path, filters, page), queryFn: () => resource.api.list(filters, page) }));
}

export function useRow(resource: ResourceConfig, id: string): Load<Row> {
  return asLoad(useQuery({ queryKey: keys.row(resource.path, id), queryFn: () => resource.api.get(id) }));
}

/** A nestedList on the detail page of `parent`'s row `id`. */
export function useChildren(parent: ResourceConfig, id: string, child: ResourceConfig): Load<Row[]> {
  return asLoad(
    useQuery({ queryKey: keys.children(parent.path, id, child.path), queryFn: async () => (await parent.api.children(id, child.path)) as Row[] }),
  );
}

/**
 * How many rows of each child resource refer to row `id` of `parent`, for the delete dialog: from the child's nested
 * list (the cache the detail page's own table reads) or the row's count aggregate. A child counted by neither is
 * absent: the dialog then names it without a number.
 */
export function useChildCounts(parent: ResourceConfig, id: string, row: Row | undefined, resources: ResourceConfig[]): Record<string, number> {
  const nested = (parent.consequences ?? []).filter((c) => c.count !== null && "nested" in c.count);
  const results = useQueries({
    queries: nested.map((c) => {
      const child = resources.find((r) => r.path === c.child);
      return {
        queryKey: keys.children(parent.path, id, c.child),
        queryFn: async () => (await parent.api.children(id, c.child)) as Row[],
        enabled: child !== undefined,
      };
    }),
  });
  const counts: Record<string, number> = {};
  nested.forEach((c, i) => {
    const n = results[i]?.data?.length;
    if (n !== undefined) counts[c.child] = n;
  });
  for (const c of parent.consequences ?? []) {
    if (c.count !== null && "field" in c.count) {
      const n = row?.[c.count.field];
      if (typeof n === "number") counts[c.child] = n;
    }
  }
  return counts;
}

/** Every row of a resource (page by page when it paginates), from the cache the ref selects share: the board's and the dashboard's rows. */
export function useAll(resource: ResourceConfig): Load<Row[]> {
  return asLoad(useQuery({ queryKey: keys.all(resource.path), queryFn: () => resource.api.listAll() }));
}

/** How many rows each nestedList child of `parent`'s row `id` has, for the detail page's tabs; a child still loading is absent. */
export function useNestedCounts(parent: ResourceConfig, id: string, resources: ResourceConfig[]): Record<string, number> {
  const results = useQueries({
    queries: parent.nested.map(({ child }) => ({
      queryKey: keys.children(parent.path, id, child),
      queryFn: async () => (await parent.api.children(id, child)) as Row[],
      enabled: resources.some((r) => r.path === child),
    })),
  });
  const counts: Record<string, number> = {};
  parent.nested.forEach(({ child }, i) => {
    const n = results[i]?.data?.length;
    if (n !== undefined) counts[child] = n;
  });
  return counts;
}

/** Per ref or links field, the parent (or linked) rows as options: `{ id, label }`, in the parent list's order. */
export type RefOptions = Record<string, { id: string; label: string }[]>;

/**
 * For each ref field of `resource`, every row of its parent (page by page when the parent paginates), from the
 * shared cache: every table and form showing the same parent reads one request. A parent without a list has no
 * options; its field then shows and takes the id. A parent list that fails leaves the ids showing; the page's own
 * request reports any real problem. Null until every parent list has answered.
 */
export function useRefOptions(resource: ResourceConfig, resources: ResourceConfig[]): RefOptions | null {
  const refs = resource.fields.flatMap((f) => {
    const linked = f.kind === "ref" || f.kind === "links";
    const parent = linked ? resources.find((r) => r.path === f.ref) : undefined;
    return linked ? [{ field: f.name, parent: parent?.list ? parent : undefined }] : [];
  });
  const results = useQueries({
    queries: refs.map(({ parent }) => ({
      queryKey: parent ? keys.all(parent.path) : ["none"],
      queryFn: () => (parent ? parent.api.listAll() : Promise.resolve([])),
      enabled: parent !== undefined,
    })),
  });
  if (results.some((r, i) => refs[i]!.parent !== undefined && r.status === "pending")) return null;
  return Object.fromEntries(
    refs.map(({ field, parent }, i) => {
      const rows = results[i]!.data;
      return [field, parent && rows ? rows.map((row) => ({ id: row.id, label: displayOf(parent, row) })) : []];
    }),
  );
}

/** Creates a row; every list that could hold it loads afresh. Answers the created row. */
export function useCreate(resource: ResourceConfig) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Body) => resource.api.create(body),
    onSuccess: (row) => settleRow(client, resource.path, row),
    onSettled: (row) => afterChange(client, resource.path, { keep: row?.id }),
  });
}

/** Edits a row (PUT or PATCH): the new values show at once everywhere the row is cached, and go back if refused. */
export function useEdit(resource: ResourceConfig, id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Body) => resource.api.edit(id, body),
    onMutate: (body) => optimisticEdit(client, resource.path, id, body),
    onError: (_e, _body, saved) => {
      if (saved) rollback(client, saved);
    },
    onSuccess: (row) => settleRow(client, resource.path, row),
    onSettled: (row) => afterChange(client, resource.path, { keep: row?.id }),
  });
}

/** Deletes rows one after another: they leave every cached list at once, and come back if a delete is refused. */
export function useRemove(resource: ResourceConfig) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) await resource.api.remove(id);
    },
    onMutate: (ids) => optimisticRemove(client, resource.path, ids),
    onError: (_e, _ids, saved) => {
      if (saved) rollback(client, saved);
    },
    onSettled: (_r, error, ids) => afterChange(client, resource.path, { gone: error ? [] : ids }),
  });
}

/**
 * A counter or a custom action: `POST /<path>/<id>/<action>`. What it does is the server's business, so nothing is
 * guessed in advance: the row it answers with is shown, and whatever else holds the resource refetches.
 */
export function useRowAction(resource: ResourceConfig, id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ action, body }: { action: string; body: Body }) => resource.api.counter(id, action, body),
    onSuccess: (row) => settleRow(client, resource.path, row),
    onSettled: (row) => afterChange(client, resource.path, { keep: row?.id }),
  });
}

/** Moves any row of a resource along one of its transitions (a board card's button): `POST /<path>/<id>/<action>`. */
export function useMove(resource: ResourceConfig) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) => resource.api.counter(id, action, {}),
    onSuccess: (row) => settleRow(client, resource.path, row),
    onSettled: (row) => afterChange(client, resource.path, { keep: row?.id }),
  });
}

/** Reads one slice of a resource's UI store; the component re-renders when that slice changes. */
export function usePageState<T>(resource: ResourceConfig, pick: (state: PageState) => T): T {
  return useStore(resource.store, pick);
}
