import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { LayoutGroup, motion } from "motion/react";
import { api, errorMessage, uploadFile } from "../lib/api.ts";
import { check, keys, useLocations, useWorkOrder, useWorkOrderComments, useWorkOrders } from "../lib/queries.ts";
import { Link, navigate, ui } from "../lib/router.tsx";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DetailList,
  Field,
  Input,
  Page,
  PageHeader,
  Pagination,
  Row,
  Select,
  Skeleton,
  Td,
  Textarea,
  cn,
} from "../components/ui.tsx";
import {
  MOVES_BY_STATUS,
  OPEN_STATUSES,
  PRIORITIES,
  STATUSES,
  workOrderCreateSchema,
  workOrderUpdateSchema,
  type Move,
  type Page as ListPage,
  type WorkOrder,
} from "../../shared/workOrders.ts";
import type { Location } from "../../shared/locations.ts";
import type { Comment } from "../../shared/comments.ts";

const P = "work-orders";
const PAGE_SIZE = 25;

const MOVE_LABEL: Record<Move, string> = {
  take: "Take",
  release: "Release",
  start: "Start",
  hold: "Hold",
  resume: "Resume",
  finish: "Finish",
  cancel: "Cancel",
};

const STATUS_LABEL: Record<string, string> = {
  reported: "Reported",
  assigned: "Assigned",
  "in-progress": "In progress",
  "on-hold": "On hold",
  done: "Done",
  cancelled: "Cancelled",
};

function useLocationNames() {
  const q = useLocations();
  return useMemo(() => new Map((q.data ?? []).map((l) => [l.id, l.name])), [q.data]);
}

function Photo({ id, size = "sm" }: { id: string | null; size?: "sm" | "lg" }) {
  if (!id) return null;
  return (
    <a href={`/files/${encodeURIComponent(id)}`} target="_blank" rel="noreferrer" title="Open photo">
      <img
        src={`/files/${encodeURIComponent(id)}`}
        alt=""
        className={cn("rounded border border-border object-cover", size === "sm" ? "h-7 w-7" : "max-h-48 max-w-xs")}
      />
    </a>
  );
}

function fmtDue(iso: string) {
  const d = new Date(iso);
  const diff = d.getTime() - Date.now();
  const h = Math.round(Math.abs(diff) / 36e5);
  const span = h >= 48 ? `${Math.round(h / 24)}d` : `${h}h`;
  return diff < 0 ? `overdue ${span}` : `in ${span}`;
}

/* ------------------------------------------------------------------ list */

const FILTERS = [
  { key: "status", param: "status", label: "Status", testId: `${P}-filter-status` },
  { key: "priority", param: "priority", label: "Priority", testId: `${P}-filter-priority` },
  { key: "locationId", param: "locationId", label: "Location", testId: `${P}-filter-locationId` },
  { key: "assigneeId", param: "assigneeId", label: "Assignee id", testId: `${P}-filter-assigneeId` },
  { key: "dueMin", param: "dueBy.gte", label: "Due by from", testId: `${P}-filter-dueBy-min` },
  { key: "dueMax", param: "dueBy.lt", label: "Due by to", testId: `${P}-filter-dueBy-max` },
] as const;

type FilterKey = (typeof FILTERS)[number]["key"] | "q";
type FilterDraft = Record<FilterKey, string>;
const EMPTY_FILTERS: FilterDraft = { q: "", status: "", priority: "", locationId: "", assigneeId: "", dueMin: "", dueMax: "" };

const useFilterDraft = create<{ draft: FilterDraft; set: (k: FilterKey, v: string) => void; load: (d: FilterDraft) => void }>((set) => ({
  draft: EMPTY_FILTERS,
  set: (k, v) => set((s) => ({ draft: { ...s.draft, [k]: v } })),
  load: (draft) => set({ draft }),
}));

function filtersFromUrl(search: URLSearchParams): FilterDraft {
  const d: FilterDraft = { ...EMPTY_FILTERS, q: search.get("q") ?? "" };
  for (const f of FILTERS) d[f.key] = search.get(f.param) ?? "";
  return d;
}

export function WorkOrdersList({ search }: { search: URLSearchParams }) {
  const view = search.get("view") === "board" ? "board" : "table";
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const applied = filtersFromUrl(search);
  const { draft, set, load } = useFilterDraft();
  const searchKey = search.toString();
  useEffect(() => {
    load(filtersFromUrl(new URLSearchParams(searchKey)));
  }, [searchKey, load]);

  const apiParams = new URLSearchParams();
  if (applied.q) apiParams.set("q", applied.q);
  for (const f of FILTERS) if (applied[f.key]) apiParams.set(f.param, applied[f.key]);
  const hasFilters = apiParams.toString() !== "";
  if (view === "board") {
    apiParams.set("limit", "1000");
  } else {
    apiParams.set("limit", String(PAGE_SIZE));
    apiParams.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const qs = apiParams.toString();
  const q = useWorkOrders(qs);
  const names = useLocationNames();

  const go = (d: FilterDraft, extra: Record<string, string> = {}) => {
    const u = new URLSearchParams();
    if (view === "board") u.set("view", "board");
    if (d.q.trim()) u.set("q", d.q.trim());
    for (const f of FILTERS) if (d[f.key].trim()) u.set(f.param, d[f.key].trim());
    for (const [k, v] of Object.entries(extra)) u.set(k, v);
    const s = u.toString();
    navigate(ui(`/${P}${s ? `?${s}` : ""}`));
  };
  const setView = (v: "board" | "table") => {
    const u = new URLSearchParams(search);
    u.set("view", v);
    u.delete("page");
    navigate(ui(`/${P}?${u.toString()}`));
  };
  const clear = () => {
    load(EMPTY_FILTERS);
    go(EMPTY_FILTERS);
  };

  return (
    <Page>
      <PageHeader title={applied.assigneeId === "me" ? "My work orders" : "Work orders"}>
        <div className="flex rounded-md border border-border p-0.5" role="group" aria-label="View">
          {(["table", "board"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              aria-pressed={view === v}
              className={cn(
                "relative rounded px-2.5 py-1 text-xs font-medium capitalize text-muted-foreground transition-colors cursor-pointer",
                view === v && "text-foreground",
              )}
            >
              {view === v ? <motion.span layoutId="view-pill" className="absolute inset-0 -z-10 rounded bg-muted" /> : null}
              {v}
            </button>
          ))}
        </div>
        <Button data-testid={`${P}-new`} onClick={() => navigate(ui(`/${P}/new`))}>
          New
        </Button>
      </PageHeader>

      <Card className="mb-3 p-3">
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            go(draft);
          }}
          className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8 lg:items-end"
        >
          <div className="col-span-2 flex flex-col gap-1">
            <label htmlFor={`${P}-search`} className="text-xs font-medium text-muted-foreground">
              Search
            </label>
            <Input
              id={`${P}-search`}
              data-testid={`${P}-search`}
              type="search"
              placeholder="Words in title or details"
              value={draft.q}
              onChange={(e) => set("q", e.target.value)}
            />
          </div>
          {FILTERS.map((f) => (
            <div key={f.key} className="flex flex-col gap-1">
              <label htmlFor={f.testId} className="text-xs font-medium text-muted-foreground">
                {f.label}
              </label>
              <Input
                id={f.testId}
                data-testid={f.testId}
                type="text"
                value={draft[f.key]}
                list={f.key === "status" ? "wo-statuses" : f.key === "priority" ? "wo-priorities" : undefined}
                placeholder={f.key.startsWith("due") ? "2031-04-10" : f.key === "assigneeId" ? "me" : ""}
                onChange={(e) => set(f.key, e.target.value)}
              />
            </div>
          ))}
          <datalist id="wo-statuses">
            {STATUSES.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <datalist id="wo-priorities">
            {PRIORITIES.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <div className="col-span-2 flex items-end justify-end gap-2 sm:col-span-4 lg:col-span-8">
            <Button variant="ghost" data-testid={`${P}-clear-filters`} onClick={clear}>
              Clear
            </Button>
            <Button type="submit">Apply</Button>
          </div>
        </form>
      </Card>

      {q.isPending ? (
        <Skeleton rows={6} />
      ) : q.isError ? (
        <Alert testId={`${P}-alert`}>{errorMessage(q.error)}</Alert>
      ) : q.data.items.length === 0 && (view === "table" ? page === 1 || q.data.total === 0 : true) && !(view === "table" && page > 1) ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          <div data-testid={`${P}-empty`} className="flex flex-col items-center gap-2">
            {hasFilters ? (
              <>
                <span>No work orders match these filters.</span>
                <Button variant="outline" size="sm" onClick={clear}>
                  Clear filters
                </Button>
              </>
            ) : (
              <span>No work orders yet. Nothing is broken — or nobody has said so.</span>
            )}
          </div>
        </Card>
      ) : view === "board" ? (
        <Board items={q.data.items} names={names} queryKey={keys.workOrderList(qs)} />
      ) : (
        <>
          <WorkOrderTable items={q.data.items} names={names} />
          <Pagination
            testId={`${P}-pagination`}
            page={page}
            hasNext={page * PAGE_SIZE < q.data.total}
            onPage={(p) => go(applied, { page: String(p) })}
          />
        </>
      )}
    </Page>
  );
}

const TABLE_HEADERS = [
  "Number",
  "Location",
  "Title",
  "Details",
  "Priority",
  "Photo",
  "Status",
  "Reported by",
  "Assignee id",
  "Created at",
  "Due by",
  "Closed at",
  "Comment count",
];

function WorkOrderTable({ items, names, testId = `${P}-table` }: { items: WorkOrder[]; names: Map<string, string>; testId?: string }) {
  return (
    <DataTable testId={testId} headers={TABLE_HEADERS}>
      {items.map((w, i) => (
        <Row key={w.id} testId={`${P}-row-${w.id}`} index={i}>
          <Td className="whitespace-nowrap">
            <Link href={ui(`/${P}/${w.id}`)} className="font-mono font-medium text-primary hover:underline">
              {w.number}
            </Link>
          </Td>
          <Td>{names.get(w.locationId) ?? ""}</Td>
          <Td className="min-w-48">{w.title}</Td>
          <Td className="max-w-64 truncate text-muted-foreground">{w.details ?? ""}</Td>
          <Td>{w.priority}</Td>
          <Td>
            <Photo id={w.photo} />
          </Td>
          <Td className="whitespace-nowrap">{w.status}</Td>
          <Td>{w.reportedBy}</Td>
          <Td>{w.assigneeId ?? ""}</Td>
          <Td className="whitespace-nowrap font-mono text-xs">{w.createdAt}</Td>
          <Td className="whitespace-nowrap font-mono text-xs">{w.dueBy}</Td>
          <Td className="whitespace-nowrap font-mono text-xs">{w.closedAt ?? ""}</Td>
          <Td>{String(w.commentCount)}</Td>
        </Row>
      ))}
    </DataTable>
  );
}

const MOVE_TARGET: Record<Move, WorkOrder["status"]> = {
  take: "assigned",
  release: "reported",
  start: "in-progress",
  hold: "on-hold",
  resume: "in-progress",
  finish: "done",
  cancel: "cancelled",
};

function Board({ items, names, queryKey }: { items: WorkOrder[]; names: Map<string, string>; queryKey: readonly unknown[] }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const move = useMutation({
    mutationFn: ({ id, move }: { id: string; move: Move }) => api<WorkOrder>("POST", `/${P}/${encodeURIComponent(id)}/${move}`),
    onMutate: async ({ id, move }) => {
      setError(null);
      await qc.cancelQueries({ queryKey });
      const prev = qc.getQueryData<ListPage<WorkOrder>>(queryKey);
      if (prev) {
        qc.setQueryData<ListPage<WorkOrder>>(queryKey, {
          ...prev,
          items: prev.items.map((w) => (w.id === id ? { ...w, status: MOVE_TARGET[move] } : w)),
        });
      }
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKey, ctx.prev);
      setError(errorMessage(e));
    },
    onSuccess: (wo) => {
      qc.setQueryData(keys.workOrder(wo.id), wo);
      const cur = qc.getQueryData<ListPage<WorkOrder>>(queryKey);
      if (cur) qc.setQueryData(queryKey, { ...cur, items: cur.items.map((w) => (w.id === wo.id ? wo : w)) });
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: keys.workOrders });
      qc.invalidateQueries({ queryKey: keys.locations });
    },
  });

  return (
    <>
      {error ? (
        <div className="mb-3">
          <Alert testId={`${P}-alert`}>{error}</Alert>
        </div>
      ) : null}
      <LayoutGroup>
        <div data-testid={`${P}-board`} className="grid auto-cols-[minmax(15rem,1fr)] grid-flow-col gap-3 overflow-x-auto pb-2">
          {STATUSES.map((s) => {
            const col = items.filter((w) => w.status === s);
            return (
              <section key={s} aria-label={STATUS_LABEL[s]} className="flex min-h-40 flex-col rounded-lg border border-border bg-muted/30">
                <header className="flex items-center justify-between border-b border-border px-2.5 py-1.5">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{STATUS_LABEL[s]}</h2>
                  <span className="rounded bg-muted px-1.5 text-[11px] text-muted-foreground">{col.length}</span>
                </header>
                <div className="flex flex-col gap-2 p-2">
                  {col.map((w) => (
                    <motion.article
                      layout
                      layoutId={`card-${w.id}`}
                      key={w.id}
                      data-testid={`${P}-card-${w.id}`}
                      initial={{ opacity: 0, scale: 0.97 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      whileHover={{ y: -1 }}
                      className="rounded-md border border-border bg-card p-2 shadow-sm"
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <Link href={ui(`/${P}/${w.id}`)} className="font-mono text-[11px] text-primary hover:underline">
                          {w.number}
                        </Link>
                        <Badge value={w.priority} />
                      </div>
                      <p className="text-sm font-medium leading-snug">{w.title}</p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {names.get(w.locationId) ?? ""} · due {fmtDue(w.dueBy)}
                        {w.assigneeId ? ` · ${w.assigneeId}` : ""}
                      </p>
                      {MOVES_BY_STATUS[w.status].length ? (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {MOVES_BY_STATUS[w.status].map((m) => (
                            <Button
                              key={m}
                              size="sm"
                              variant={m === "cancel" ? "ghost" : "secondary"}
                              data-testid={`${P}-move-${w.id}-${m}`}
                              disabled={move.isPending && move.variables?.id === w.id}
                              onClick={() => move.mutate({ id: w.id, move: m })}
                            >
                              {MOVE_LABEL[m]}
                            </Button>
                          ))}
                        </div>
                      ) : null}
                    </motion.article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </LayoutGroup>
    </>
  );
}

/* ---------------------------------------------------------------- detail */

export function WorkOrderDetail({ id }: { id: string }) {
  const q = useWorkOrder(id);
  const names = useLocationNames();
  const qc = useQueryClient();
  const [alert, setAlert] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  const act = useMutation({
    mutationFn: (m: Move) => api<WorkOrder>("POST", `/${P}/${encodeURIComponent(id)}/${m}`),
    onMutate: () => setAlert(null),
    onSuccess: (wo) => {
      qc.setQueryData(keys.workOrder(id), wo);
      qc.invalidateQueries({ queryKey: [P, "list"] });
      qc.invalidateQueries({ queryKey: keys.locations });
    },
    onError: (e) => setAlert(errorMessage(e)),
  });
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/${P}/${encodeURIComponent(id)}`),
    onSuccess: () => {
      qc.removeQueries({ queryKey: keys.workOrder(id) });
      qc.invalidateQueries({ queryKey: keys.workOrders });
      qc.invalidateQueries({ queryKey: keys.comments });
      qc.invalidateQueries({ queryKey: keys.locations });
      navigate(ui(`/${P}`));
    },
    onError: (e) => {
      setConfirm(false);
      setAlert(errorMessage(e));
    },
  });

  const w = q.data;
  return (
    <Page>
      <PageHeader title={w ? `${w.number} · ${w.title}` : "Work order"}>
        {w ? (
          <>
            {MOVES_BY_STATUS[w.status].map((m) => (
              <Button
                key={m}
                variant={m === "cancel" ? "outline" : "secondary"}
                data-testid={`${P}-action-${m}`}
                disabled={act.isPending}
                onClick={() => act.mutate(m)}
              >
                {MOVE_LABEL[m]}
              </Button>
            ))}
            <Button variant="outline" data-testid={`${P}-edit`} onClick={() => navigate(ui(`/${P}/${id}/edit`))}>
              Edit
            </Button>
            <Button variant="destructive" data-testid={`${P}-delete`} onClick={() => setConfirm(true)}>
              Delete
            </Button>
          </>
        ) : null}
      </PageHeader>
      {alert && !q.isError ? (
        <div className="mb-3">
          <Alert testId={`${P}-alert`}>{alert}</Alert>
        </div>
      ) : null}
      {q.isPending ? (
        <Skeleton rows={8} />
      ) : q.isError ? (
        <Alert testId={`${P}-alert`}>{errorMessage(q.error)}</Alert>
      ) : (
        <div className="grid gap-3 lg:grid-cols-[1fr_1fr]">
          <Card className="p-4">
            <DetailList
              testId={`${P}-detail`}
              items={[
                ["Id", q.data.id],
                ["Number", q.data.number],
                ["Location", names.get(q.data.locationId) ?? ""],
                ["Title", q.data.title],
                ["Details", q.data.details ? <span className="whitespace-pre-wrap">{q.data.details}</span> : ""],
                ["Priority", q.data.priority],
                ["Photo", <Photo id={q.data.photo} size="lg" />],
                ["Status", q.data.status],
                ["Reported by", q.data.reportedBy],
                ["Assignee id", q.data.assigneeId ?? ""],
                ["Created at", q.data.createdAt],
                ["Due by", q.data.dueBy],
                ["Closed at", q.data.closedAt ?? ""],
                ["Comment count", String(q.data.commentCount)],
              ]}
            />
          </Card>
          <CommentsPanel wo={q.data} />
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        title="Delete this work order?"
        message="The work order and all its comments go for good."
        confirmTestId={`${P}-confirm-delete`}
        busy={del.isPending}
        onConfirm={() => del.mutate()}
        onClose={() => setConfirm(false)}
      />
    </Page>
  );
}

function CommentsPanel({ wo }: { wo: WorkOrder }) {
  const q = useWorkOrderComments(wo.id);
  const qc = useQueryClient();
  const [body, setBody] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const open = OPEN_STATUSES.includes(wo.status);
  const add = useMutation({
    mutationFn: (text: string) => api<Comment>("POST", "/comments", { workOrderId: wo.id, body: text }),
    onSuccess: (c) => {
      setBody("");
      qc.setQueryData<Comment[]>(keys.workOrderComments(wo.id), (prev) => [...(prev ?? []), c]);
      qc.setQueryData<WorkOrder>(keys.workOrder(wo.id), (prev) => (prev ? { ...prev, commentCount: prev.commentCount + 1 } : prev));
      qc.invalidateQueries({ queryKey: keys.comments });
      qc.invalidateQueries({ queryKey: [P, "list"] });
    },
    onError: (e) => setErr(errorMessage(e)),
  });
  return (
    <Card className="p-4">
      <h2 className="mb-2 text-sm font-semibold">Comments</h2>
      {q.isPending ? (
        <Skeleton rows={2} />
      ) : q.isError ? (
        <Alert testId="comments-alert">{errorMessage(q.error)}</Alert>
      ) : q.data.length === 0 ? (
        <p className="text-xs text-muted-foreground">No comments yet.</p>
      ) : (
        <DataTable testId="comments-table" headers={["Body", "Author id", "Created at"]}>
          {q.data.map((c, i) => (
            <Row key={c.id} testId={`comments-row-${c.id}`} index={i}>
              <Td>
                <Link href={ui(`/comments/${c.id}`)} className="whitespace-pre-wrap text-primary hover:underline">
                  {c.body}
                </Link>
              </Td>
              <Td>{c.authorId}</Td>
              <Td className="whitespace-nowrap font-mono text-xs">{c.createdAt}</Td>
            </Row>
          ))}
        </DataTable>
      )}
      {open ? (
        <form
          className="mt-3 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setErr(null);
            const t = body;
            if (!t.trim()) return setErr("Write something first");
            if (t.length > 2000) return setErr("A comment is at most 2000 characters");
            add.mutate(t);
          }}
        >
          <label htmlFor="wo-new-comment" className="text-xs font-medium text-muted-foreground">
            Add a comment
          </label>
          <Textarea id="wo-new-comment" className="min-h-16" value={body} maxLength={2000} onChange={(e) => setBody(e.target.value)} />
          {err ? <p className="text-xs text-destructive">{err}</p> : null}
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={add.isPending}>
              Comment
            </Button>
          </div>
        </form>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">This work order is closed; it takes no more comments.</p>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ form */

type Draft = { locationId: string; title: string; details: string; priority: string; photo: string };
const EMPTY_DRAFT: Draft = { locationId: "", title: "", details: "", priority: "", photo: "" };

const useDraft = create<{
  values: Draft;
  errors: Record<string, string>;
  formError: string | null;
  reset: (v: Draft) => void;
  set: (k: keyof Draft, v: string) => void;
  setErrors: (e: Record<string, string>, formError?: string | null) => void;
}>((set) => ({
  values: EMPTY_DRAFT,
  errors: {},
  formError: null,
  reset: (values) => set({ values, errors: {}, formError: null }),
  set: (k, v) => set((s) => ({ values: { ...s.values, [k]: v }, errors: { ...s.errors, [k]: "" } })),
  setErrors: (errors, formError = null) => set({ errors, formError }),
}));

export function WorkOrderForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const row = useWorkOrder(id ?? "");
  const locs = useLocations();
  const qc = useQueryClient();
  const { values, errors, formError, reset, set, setErrors } = useDraft();
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!editing) reset(EMPTY_DRAFT);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);
  useEffect(() => {
    if (editing && row.data && loadedFor !== row.data.id) {
      const w = row.data;
      reset({ locationId: w.locationId, title: w.title, details: w.details ?? "", priority: w.priority, photo: w.photo ?? "" });
      setLoadedFor(w.id);
    }
  }, [editing, row.data, loadedFor, reset]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing ? api<WorkOrder>("PATCH", `/${P}/${encodeURIComponent(id!)}`, body) : api<WorkOrder>("POST", `/${P}`, body),
    onSuccess: (wo) => {
      qc.setQueryData(keys.workOrder(wo.id), wo);
      qc.invalidateQueries({ queryKey: [P, "list"] });
      qc.invalidateQueries({ queryKey: keys.locations });
      navigate(ui(`/${P}/${wo.id}`));
    },
    onError: (e) => setErrors({}, errorMessage(e)),
  });

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.type && !file.type.startsWith("image/")) {
      setErrors({ ...errors, photo: "The photo must be an image" });
      return;
    }
    setUploading(true);
    try {
      const up = await uploadFile(file);
      set("photo", up.id);
    } catch (e) {
      setErrors({ ...errors, photo: errorMessage(e) });
    } finally {
      setUploading(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    let body: Record<string, unknown>;
    if (editing) {
      body = {
        locationId: values.locationId,
        title: values.title,
        details: values.details === "" ? null : values.details,
        photo: values.photo === "" ? null : values.photo,
      };
      if (values.priority && values.priority !== row.data?.priority) body.priority = values.priority;
    } else {
      body = { locationId: values.locationId, title: values.title };
      if (values.details !== "") body.details = values.details;
      if (values.priority !== "") body.priority = values.priority;
      if (values.photo !== "") body.photo = values.photo;
    }
    const r = check(editing ? workOrderUpdateSchema : workOrderCreateSchema, body);
    if (editing && !values.locationId) r.errors.locationId = "Location is required";
    if (Object.keys(r.errors).length) {
      setErrors(r.errors);
      return;
    }
    setErrors({});
    save.mutate(body);
  };

  if (editing && row.isPending) return <Skeleton rows={5} />;
  if (editing && row.isError) return <Alert testId={`${P}-alert`}>{errorMessage(row.error)}</Alert>;

  const fid = (f: string) => `${P}-field-${f}`;
  const inv = (f: string) => (errors[f] ? true : undefined);

  return (
    <Page>
      <PageHeader title={editing ? `Edit ${row.data?.number ?? "work order"}` : "Report something broken"} />
      <Card className="max-w-2xl p-4">
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          {formError ? <Alert testId={`${P}-form-error`}>{formError}</Alert> : null}
          <Field id={fid("locationId")} label="Location" error={errors.locationId}>
            <Select
              id={fid("locationId")}
              data-testid={fid("locationId")}
              value={values.locationId}
              aria-invalid={inv("locationId")}
              onChange={(e) => set("locationId", e.target.value)}
            >
              <option value=""></option>
              {(locs.data ?? []).map((l: Location) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id={fid("title")} label="Title" error={errors.title}>
            <Input
              id={fid("title")}
              data-testid={fid("title")}
              type="text"
              value={values.title}
              aria-invalid={inv("title")}
              onChange={(e) => set("title", e.target.value)}
            />
          </Field>
          <Field id={fid("details")} label="Details" error={errors.details}>
            <Textarea
              id={fid("details")}
              data-testid={fid("details")}
              value={values.details}
              aria-invalid={inv("details")}
              onChange={(e) => set("details", e.target.value)}
            />
          </Field>
          <Field id={fid("priority")} label="Priority" error={errors.priority}>
            <Select
              id={fid("priority")}
              data-testid={fid("priority")}
              value={values.priority}
              aria-invalid={inv("priority")}
              onChange={(e) => set("priority", e.target.value)}
            >
              <option value=""></option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
          </Field>
          <Field id={fid("photo")} label="Photo" error={errors.photo}>
            <Input
              id={fid("photo")}
              data-testid={fid("photo")}
              type="file"
              accept="image/*"
              className="h-auto py-1 file:mr-2 file:rounded file:border-0 file:bg-muted file:px-2 file:py-0.5 file:text-xs file:text-foreground"
              aria-invalid={inv("photo")}
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
            {uploading ? <p className="text-xs text-muted-foreground">Uploading…</p> : null}
            {values.photo ? (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-1 flex items-center gap-2"
                data-testid={`${fid("photo")}-current`}
              >
                <Photo id={values.photo} size="lg" />
                <Button variant="ghost" size="sm" onClick={() => set("photo", "")}>
                  Remove photo
                </Button>
              </motion.div>
            ) : null}
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => navigate(editing ? ui(`/${P}/${id}`) : ui(`/${P}`))}>
              Back
            </Button>
            <Button type="submit" data-testid={`${P}-submit`} disabled={save.isPending || uploading}>
              {editing ? "Save" : "Create"}
            </Button>
          </div>
        </form>
      </Card>
    </Page>
  );
}

export { WorkOrderTable };
