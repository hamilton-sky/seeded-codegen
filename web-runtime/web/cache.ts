// The UI's server state: one TanStack Query cache for every page, its query keys, and what a change to a resource
// does to it (optimistic updates, rollback, and refetching what the change made stale). The HTTP calls are the
// ones api.ts makes; this only decides when to make them and what to show meanwhile. No DOM or React here, so
// node --test can run it. Copied as is into every --ui app (src/web/runtime/cache.ts).
import { QueryClient, type Query, type QueryKey } from "@tanstack/react-query";
import type { Row } from "./config.ts";

/**
 * The app's cache. Data stays fresh for 5 s, so going back to a page just seen shows it at once without a request;
 * after that a page shows what it has and refetches in the background, and refetches again when the window regains
 * focus. A refused request is not retried: its message is the answer, and a page shows it at once.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 5_000, gcTime: 5 * 60_000, retry: false, refetchOnWindowFocus: true },
      mutations: { retry: false },
    },
  });
}

/**
 * Every key starts with the resource's path, so everything a resource's change can touch is found by the path:
 * its lists, its rows, every row of it the ref selects hold, and the nested lists of its parents that show it.
 */
export const keys = {
  /** One page of the list with these filters. */
  list: (path: string, filters: Record<string, string>, page: number): QueryKey => [path, "list", filters, page],
  /** Every row (the ref selects and ref columns of other resources read this). */
  all: (path: string): QueryKey => [path, "all"],
  row: (path: string, id: string): QueryKey => [path, "row", id],
  /** A nestedList: the rows of `child` that refer to this row of `path`. */
  children: (path: string, id: string, child: string): QueryKey => [path, "row", id, "children", child],
};

/** Whether a query holds rows of `path`: its own lists and rows, and the nested lists that show them. */
export function holds(query: Pick<Query, "queryKey">, path: string): boolean {
  const key = query.queryKey;
  return key[0] === path || (key[3] === "children" && key[4] === path);
}

/** Every cached query that holds a list of `path`'s rows (lists, every-row lists, nested lists of its parents). */
const listsOf = (client: QueryClient, path: string): Query[] =>
  client.getQueryCache().findAll({
    predicate: ({ queryKey: k }) => (k[0] === path && k[1] !== "row") || (k[3] === "children" && k[4] === path),
  });

/** A snapshot of the queries a change is about to touch, to put back if the server refuses the change. */
export type Snapshot = [QueryKey, unknown][];

function snapshot(client: QueryClient, queries: Query[]): Snapshot {
  return queries.map((q) => [q.queryKey, client.getQueryData(q.queryKey)]);
}

/** Puts back what a refused change had changed in the cache. */
export function rollback(client: QueryClient, saved: Snapshot): void {
  for (const [key, data] of saved) client.setQueryData(key, data);
}

/** Replaces the row with `id` in a cached list, if it is there. */
const patchList = (rows: unknown, id: string, patch: (row: Row) => Row | null): unknown =>
  Array.isArray(rows) ? (rows as Row[]).flatMap((row) => (row.id === id ? (patch(row) ?? []) : [row])) : rows;

/**
 * Before an edit is sent: shows the edited values everywhere the row is cached (its detail and every list holding
 * it). Returns what to put back if the server refuses. Queries in flight are cancelled first so a late answer does
 * not overwrite the change.
 */
export async function optimisticEdit(client: QueryClient, path: string, id: string, body: Record<string, unknown>): Promise<Snapshot> {
  await client.cancelQueries({ predicate: (q) => holds(q, path) });
  const lists = listsOf(client, path);
  const row = client.getQueryCache().find({ queryKey: keys.row(path, id), exact: true });
  const saved = snapshot(client, row ? [row, ...lists] : lists);
  const apply = (r: Row): Row => ({ ...r, ...body });
  if (row) client.setQueryData<Row>(keys.row(path, id), (old) => (old ? apply(old) : old));
  for (const q of lists) client.setQueryData(q.queryKey, (old: unknown) => patchList(old, id, apply));
  return saved;
}

/** Before rows are deleted: takes them out of every cached list at once. Returns what to put back on a refusal. */
export async function optimisticRemove(client: QueryClient, path: string, ids: string[]): Promise<Snapshot> {
  await client.cancelQueries({ predicate: (q) => holds(q, path) });
  const lists = listsOf(client, path);
  const saved = snapshot(client, lists);
  const gone = new Set(ids);
  for (const q of lists)
    client.setQueryData(q.queryKey, (old: unknown) => (Array.isArray(old) ? (old as Row[]).filter((r) => !gone.has(r.id)) : old));
  return saved;
}

/** After the server answered a change with the row: that row is what its detail page shows. */
export function settleRow(client: QueryClient, path: string, row: Row): void {
  client.setQueryData(keys.row(path, row.id), row);
}

/**
 * After any change to `path` (answered or refused): every other query holding its rows is stale. Queries a page is
 * showing refetch now; the rest are dropped, so a page opened next loads the server's answer instead of showing an
 * old list first. The row the change answered with (`keep`) stays as it is, and so do the deleted rows (`gone`)
 * a page still shows: asking for them again would only answer 404 while the page leaves.
 */
export async function afterChange(client: QueryClient, path: string, { keep, gone = [] }: { keep?: string; gone?: string[] } = {}): Promise<void> {
  const isRow = (q: Query, id: string): boolean => q.queryKey[0] === path && q.queryKey[1] === "row" && q.queryKey[2] === id;
  const kept = (q: Query): boolean => (keep !== undefined && isRow(q, keep) && q.queryKey.length === 3) || gone.some((id) => isRow(q, id));
  client.removeQueries({ predicate: (q) => holds(q, path) && q.getObserversCount() === 0 && !(keep !== undefined && isRow(q, keep) && q.queryKey.length === 3) });
  await client.invalidateQueries({ predicate: (q) => holds(q, path) && !kept(q) });
}
