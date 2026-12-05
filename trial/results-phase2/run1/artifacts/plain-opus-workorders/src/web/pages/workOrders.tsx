import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { api, errorMessage, upload } from "../lib/api.ts";
import { Link, navigate, useLocation } from "../lib/router.tsx";
import { createDraftStore, keys, useLocations, useWorkOrder, useWorkOrderComments, useWorkOrderList, type Page } from "../lib/queries.ts";
import { useSession } from "../lib/session.ts";
import { cn, label, zodErrors, type FieldErrors } from "../lib/utils.ts";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DescriptionList,
  Field,
  Input,
  LinkButton,
  Loading,
  Mono,
  PageHeader,
  Pagination,
  PRIORITY_TONE,
  Row,
  Select,
  STATUS_TONE,
  Td,
  Textarea,
} from "../components/ui.tsx";
import {
  MOVES,
  MOVES_FROM,
  MOVE_TARGET,
  PRIORITIES,
  STATUSES,
  workOrderCreateSchema,
  workOrderUpdateSchema,
  type Move,
  type Status,
  type WorkOrder,
} from "../../shared/workOrders.ts";
import type { Comment } from "../../shared/comments.ts";
import { commentCreateSchema } from "../../shared/comments.ts";

const PAGE_SIZE = 25;

function useLocationNames() {
  const q = useLocations();
  return useMemo(() => new Map((q.data ?? []).map((l) => [l.id, l.name])), [q.data]);
}

export function StatusBadge({ status }: { status: Status }) {
  return <Badge tone={STATUS_TONE[status]}>{status}</Badge>;
}
export function PriorityBadge({ priority }: { priority: WorkOrder["priority"] }) {
  return <Badge tone={PRIORITY_TONE[priority]}>{priority}</Badge>;
}

function Photo({ id, size = "sm" }: { id: string | null; size?: "sm" | "lg" }) {
  if (!id) return null;
  return (
    <a href={`/files/${id}`} target="_blank" rel="noreferrer" className="inline-block">
      <img src={`/files/${id}`} alt="Photo" className={cn("rounded border border-border object-cover", size === "sm" ? "h-6 w-6" : "max-h-48 max-w-xs")} />
    </a>
  );
}

function isOverdue(w: WorkOrder) {
  return (w.status !== "done" && w.status !== "cancelled") && new Date(w.dueBy).getTime() < Date.now();
}

/* ---------------------------------------------------------------- list */

type Filters = { q: string; status: string; priority: string; locationId: string; assigneeId: string; dueMin: string; dueMax: string };
const FILTER_KEYS: (keyof Filters)[] = ["q", "status", "priority", "locationId", "assigneeId", "dueMin", "dueMax"];
const NO_FILTERS: Filters = { q: "", status: "", priority: "", locationId: "", assigneeId: "", dueMin: "", dueMax: "" };

const useFilterDraft = create<{ draft: Filters; set: (f: Partial<Filters>) => void; reset: (f: Filters) => void }>((set) => ({
  draft: NO_FILTERS,
  set: (f) => set((s) => ({ draft: { ...s.draft, ...f } })),
  reset: (draft) => set({ draft }),
}));

function filtersFromUrl(sp: URLSearchParams): Filters {
  const f = { ...NO_FILTERS };
  for (const k of FILTER_KEYS) f[k] = sp.get(k) ?? "";
  return f;
}

function apiQuery(f: Filters, locIdByName: Map<string, string>, extra: Record<string, string>): string {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.status.trim()) p.set("status", f.status.trim());
  if (f.priority.trim()) p.set("priority", f.priority.trim());
  if (f.locationId.trim()) {
    const v = f.locationId.trim();
    p.set("locationId", locIdByName.get(v.toLowerCase()) ?? v);
  }
  if (f.assigneeId.trim()) p.set("assigneeId", f.assigneeId.trim());
  if (f.dueMin.trim()) p.set("dueBy.gte", f.dueMin.trim());
  if (f.dueMax.trim()) p.set("dueBy.lt", f.dueMax.trim());
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  return p.toString();
}

export function WorkOrdersList() {
  const { search, href } = useLocation();
  const applied = filtersFromUrl(search);
  const view = search.get("view") === "board" ? "board" : "table";
  const page = Math.max(1, Number(search.get("page")) || 1);
  const locations = useLocations();
  const names = useLocationNames();
  const idByName = useMemo(() => new Map((locations.data ?? []).map((l) => [l.name.toLowerCase(), l.id])), [locations.data]);
  const { draft, set, reset } = useFilterDraft();
  const userId = useSession((s) => s.userId);

  useEffect(() => {
    reset(filtersFromUrl(new URLSearchParams(window.location.search)));
  }, [href, reset]);

  const hasFilters = FILTER_KEYS.some((k) => applied[k]);
  // When filtering by a location name, wait for locations so the name can become its id.
  const qs = view === "board" ? apiQuery(applied, idByName, { limit: "1000" }) : apiQuery(applied, idByName, { limit: String(PAGE_SIZE), offset: String((page - 1) * PAGE_SIZE) });
  const list = useWorkOrderList(qs);

  function go(next: Filters, extra: Record<string, string> = {}) {
    const p = new URLSearchParams();
    for (const k of FILTER_KEYS) if (next[k].trim()) p.set(k, next[k].trim());
    if (view === "board") p.set("view", "board");
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    const s = p.toString();
    navigate(`/work-orders${s ? "?" + s : ""}`);
  }
  function setView(v: "table" | "board") {
    const p = new URLSearchParams(search);
    p.set("view", v);
    p.delete("page");
    navigate(`/work-orders?${p.toString()}`);
  }

  const filterField = (k: keyof Filters, id: string, lbl: string, placeholder?: string) => (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-[11px] font-medium text-muted-foreground">
        {lbl}
      </label>
      <Input id={id} data-testid={id} type="text" value={draft[k]} placeholder={placeholder} onChange={(e) => set({ [k]: e.target.value })} className="h-7 text-xs" />
    </div>
  );

  return (
    <>
      <PageHeader
        title="Work orders"
        subtitle="Soonest due first"
        actions={
          <>
            <div role="group" aria-label="View" className="flex rounded-md border border-border p-0.5">
              {(["table", "board"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                  className={cn("relative rounded px-2 py-0.5 text-xs capitalize transition-colors", view === v ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
                >
                  {view === v ? <motion.span layoutId="view-pill" className="absolute inset-0 -z-10 rounded bg-muted" /> : null}
                  {v}
                </button>
              ))}
            </div>
            {userId ? (
              <Button variant="secondary" onClick={() => go({ ...NO_FILTERS, assigneeId: "me" })}>
                Mine
              </Button>
            ) : null}
            <LinkButton to="/work-orders/new" data-testid="work-orders-new">
              New
            </LinkButton>
          </>
        }
      />
      <Card className="mb-3 p-3">
        <form
          role="search"
          className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-8 items-end"
          onSubmit={(e) => {
            e.preventDefault();
            go(draft);
          }}
        >
          <div className="col-span-2 grid gap-1">
            <label htmlFor="work-orders-search" className="text-[11px] font-medium text-muted-foreground">
              Search
            </label>
            <Input id="work-orders-search" data-testid="work-orders-search" type="search" placeholder="Words in title or details" value={draft.q} onChange={(e) => set({ q: e.target.value })} className="h-7 text-xs" />
          </div>
          {filterField("status", "work-orders-filter-status", "Status", STATUSES.join(", "))}
          {filterField("priority", "work-orders-filter-priority", "Priority", "low, normal, urgent")}
          {filterField("locationId", "work-orders-filter-locationId", "Location", "Location id or name")}
          {filterField("assigneeId", "work-orders-filter-assigneeId", "Assignee id", "User name or me")}
          {filterField("dueMin", "work-orders-filter-dueBy-min", "Due by from", "2031-04-10")}
          {filterField("dueMax", "work-orders-filter-dueBy-max", "Due by to", "2031-04-17")}
          <div className="col-span-2 flex gap-1.5 md:col-span-4 lg:col-span-8 lg:justify-end">
            <Button type="submit" size="sm">
              Apply
            </Button>
            <Button
              size="sm"
              variant="ghost"
              data-testid="work-orders-clear-filters"
              onClick={() => {
                reset(NO_FILTERS);
                go(NO_FILTERS);
              }}
            >
              Clear
            </Button>
          </div>
        </form>
      </Card>

      {list.isPending ? (
        <Loading rows={8} />
      ) : list.isError ? (
        <Alert testId="work-orders-alert">{errorMessage(list.error)}</Alert>
      ) : view === "board" ? (
        <Board qs={qs} data={list.data} names={names} />
      ) : list.data.items.length === 0 ? (
        <Card data-testid="work-orders-empty" className="p-8 text-center text-muted-foreground">
          {hasFilters ? (
            <>
              No work orders match these filters.{" "}
              <button type="button" className="text-primary underline" onClick={() => go(NO_FILTERS)}>
                Clear the filters
              </button>
            </>
          ) : (
            "No work orders yet. Report something broken with New."
          )}
        </Card>
      ) : (
        <>
          <DataTable
            testId="work-orders-table"
            headers={["Number", "Location", "Title", "Details", "Priority", "Photo", "Status", "Reported by", "Assignee id", "Created at", "Due by", "Closed at", "Comment count"]}
          >
            {list.data.items.map((w, i) => (
              <Row key={w.id} testId={`work-orders-row-${w.id}`} index={i}>
                <Td className="whitespace-nowrap">
                  <Link to={`/work-orders/${w.id}`} className="font-mono text-xs font-medium text-primary hover:underline">
                    {w.number}
                  </Link>
                </Td>
                <Td className="whitespace-nowrap">{names.get(w.locationId) ?? w.locationId}</Td>
                <Td className="min-w-40">{w.title}</Td>
                <Td>
                  <span className="block max-w-48 truncate text-muted-foreground">{w.details ?? ""}</span>
                </Td>
                <Td>
                  <PriorityBadge priority={w.priority} />
                </Td>
                <Td>
                  <Photo id={w.photo} />
                </Td>
                <Td>
                  <StatusBadge status={w.status} />
                </Td>
                <Td>{w.reportedBy}</Td>
                <Td>{w.assigneeId ?? ""}</Td>
                <Td className="whitespace-nowrap">
                  <Mono>{w.createdAt}</Mono>
                </Td>
                <Td className={cn("whitespace-nowrap", isOverdue(w) && "text-destructive")}>
                  <Mono>{w.dueBy}</Mono>
                </Td>
                <Td className="whitespace-nowrap">
                  <Mono>{w.closedAt ?? ""}</Mono>
                </Td>
                <Td className="tabular-nums">{w.commentCount}</Td>
              </Row>
            ))}
          </DataTable>
          <Pagination
            testId="work-orders-pagination"
            page={page}
            pageCount={Math.ceil(list.data.total / PAGE_SIZE)}
            onPage={(p) => go(applied, p > 1 ? { page: String(p) } : {})}
          />
        </>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- board */

const MOVE_LABEL: Record<Move, string> = { take: "Take", release: "Release", start: "Start", hold: "Hold", resume: "Resume", finish: "Finish", cancel: "Cancel" };

function Board({ qs, data, names }: { qs: string; data: Page<WorkOrder>; names: Map<string, string> }) {
  const qc = useQueryClient();
  const userId = useSession((s) => s.userId);
  const listKey = keys.workOrderList(qs);
  const move = useMutation({
    mutationFn: ({ id, m }: { id: string; m: Move }) => api<WorkOrder>("POST", `/work-orders/${id}/${m}`),
    onMutate: async ({ id, m }) => {
      await qc.cancelQueries({ queryKey: listKey });
      const prev = qc.getQueryData<Page<WorkOrder>>(listKey);
      if (prev) {
        qc.setQueryData<Page<WorkOrder>>(listKey, {
          ...prev,
          items: prev.items.map((w) =>
            w.id === id ? { ...w, status: MOVE_TARGET[m], assigneeId: m === "take" ? userId : m === "release" ? null : w.assigneeId } : w,
          ),
        });
      }
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(listKey, ctx.prev);
    },
    onSuccess: (w) => qc.setQueryData(keys.workOrder(w.id), w),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: keys.workOrders });
      qc.invalidateQueries({ queryKey: keys.locations });
    },
  });

  return (
    <>
      {move.isError ? (
        <div className="mb-3">
          <Alert testId="work-orders-alert">{errorMessage(move.error)}</Alert>
        </div>
      ) : null}
      <LayoutGroup>
        <div data-testid="work-orders-board" className="grid gap-2 overflow-x-auto pb-2 [grid-template-columns:repeat(6,minmax(200px,1fr))]">
          {STATUSES.map((s) => {
            const cards = data.items.filter((w) => w.status === s);
            return (
              <section key={s} aria-label={label(s)} className="flex min-h-40 flex-col rounded-lg border border-border bg-muted/40">
                <header className="flex items-center justify-between border-b border-border px-2.5 py-1.5">
                  <h2 className="text-xs font-semibold">{label(s)}</h2>
                  <span className="rounded bg-background px-1.5 text-[11px] tabular-nums text-muted-foreground">{cards.length}</span>
                </header>
                <ul className="flex flex-1 flex-col gap-1.5 p-1.5">
                  <AnimatePresence initial={false}>
                    {cards.map((w) => (
                      <motion.li
                        key={w.id}
                        layout
                        layoutId={`card-${w.id}`}
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        data-testid={`work-orders-card-${w.id}`}
                        className={cn("rounded-md border border-border bg-card p-2 shadow-sm", w.priority === "urgent" && "border-l-2 border-l-destructive")}
                      >
                        <div className="mb-1 flex items-center justify-between gap-1">
                          <Link to={`/work-orders/${w.id}`} className="font-mono text-[11px] text-primary hover:underline">
                            {w.number}
                          </Link>
                          <PriorityBadge priority={w.priority} />
                        </div>
                        <p className="text-[13px] leading-snug">{w.title}</p>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          {names.get(w.locationId) ?? ""}
                          {w.assigneeId ? ` · ${w.assigneeId}` : ""}
                        </p>
                        <p className={cn("text-[11px] text-muted-foreground", isOverdue(w) && "text-destructive")}>Due {w.dueBy.slice(0, 16).replace("T", " ")}</p>
                        {MOVES_FROM[w.status].length ? (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {MOVES_FROM[w.status].map((m) => (
                              <Button
                                key={m}
                                size="xs"
                                variant={m === "cancel" ? "ghost" : "secondary"}
                                data-testid={`work-orders-move-${w.id}-${m}`}
                                disabled={move.isPending && move.variables?.id === w.id}
                                onClick={() => move.mutate({ id: w.id, m })}
                              >
                                {MOVE_LABEL[m]}
                              </Button>
                            ))}
                          </div>
                        ) : null}
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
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
  const [confirm, setConfirm] = useState(false);

  const act = useMutation({
    mutationFn: (m: Move) => api<WorkOrder>("POST", `/work-orders/${encodeURIComponent(id)}/${m}`),
    onSuccess: (w) => {
      qc.setQueryData(keys.workOrder(id), w);
      qc.invalidateQueries({ queryKey: ["work-orders", "list"] });
      qc.invalidateQueries({ queryKey: keys.locations });
    },
  });
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/work-orders/${encodeURIComponent(id)}`),
    onSuccess: () => {
      qc.removeQueries({ queryKey: keys.workOrder(id) });
      qc.invalidateQueries({ queryKey: keys.workOrders });
      qc.invalidateQueries({ queryKey: keys.comments });
      qc.invalidateQueries({ queryKey: keys.locations });
      navigate("/work-orders");
    },
    onSettled: () => setConfirm(false),
  });

  if (q.isPending) return <Loading rows={6} />;
  if (q.isError) return <Alert testId="work-orders-alert">{errorMessage(q.error)}</Alert>;
  const w = q.data;
  const error = act.error ?? del.error;

  const items: [string, ReactNode][] = [
    ["Id", <span className="font-mono text-xs">{w.id}</span>],
    ["Number", w.number],
    ["Location", names.get(w.locationId) ?? w.locationId],
    ["Title", w.title],
    ["Details", <span className="whitespace-pre-wrap">{w.details ?? ""}</span>],
    ["Priority", <PriorityBadge priority={w.priority} />],
    ["Photo", <Photo id={w.photo} size="lg" />],
    ["Status", <StatusBadge status={w.status} />],
    ["Reported by", w.reportedBy],
    ["Assignee id", w.assigneeId ?? ""],
    ["Created at", <Mono>{w.createdAt}</Mono>],
    ["Due by", <span className={cn(isOverdue(w) && "text-destructive")}><Mono>{w.dueBy}</Mono></span>],
    ["Closed at", <Mono>{w.closedAt ?? ""}</Mono>],
    ["Comment count", String(w.commentCount)],
  ];

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <span className="font-mono text-muted-foreground">{w.number}</span> {w.title}
          </span>
        }
        subtitle={<Link to="/work-orders" className="hover:underline">← Work orders</Link>}
        actions={
          <>
            <LinkButton variant="secondary" to={`/work-orders/${w.id}/edit`} data-testid="work-orders-edit">
              Edit
            </LinkButton>
            <Button variant="destructive" data-testid="work-orders-delete" onClick={() => setConfirm(true)}>
              Delete
            </Button>
          </>
        }
      />
      {error ? (
        <div className="mb-3">
          <Alert testId="work-orders-alert">{errorMessage(error)}</Alert>
        </div>
      ) : null}
      <div className="grid gap-3 lg:grid-cols-[1fr_340px]">
        <Card className="p-4">
          <DescriptionList testId="work-orders-detail" items={items} />
        </Card>
        <Card className="h-fit p-3">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Move</h2>
          <div className="flex flex-wrap gap-1.5">
            {MOVES.map((m) => {
              const possible = MOVES_FROM[w.status].includes(m);
              return (
                <Button
                  key={m}
                  size="sm"
                  variant={m === "cancel" ? "outline" : possible ? "default" : "secondary"}
                  className={cn(!possible && "opacity-60")}
                  data-testid={`work-orders-action-${m}`}
                  disabled={act.isPending}
                  onClick={() => act.mutate(m)}
                >
                  {MOVE_LABEL[m]}
                </Button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">Highlighted moves are the ones a {w.status} work order can make.</p>
        </Card>
      </div>
      <WorkOrderComments workOrderId={w.id} open={w.status !== "done" && w.status !== "cancelled"} />
      <ConfirmDialog
        open={confirm}
        busy={del.isPending}
        testId="work-orders-confirm-delete"
        title={`Delete ${w.number}?`}
        body="The work order and all its comments will be deleted."
        onCancel={() => setConfirm(false)}
        onConfirm={() => del.mutate()}
      />
    </>
  );
}

function WorkOrderComments({ workOrderId, open }: { workOrderId: string; open: boolean }) {
  const q = useWorkOrderComments(workOrderId);
  const qc = useQueryClient();
  const [body, setBody] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: (b: string) => api<Comment>("POST", "/comments", { workOrderId, body: b }),
    onSuccess: () => {
      setBody("");
      qc.invalidateQueries({ queryKey: keys.workOrderComments(workOrderId) });
      qc.invalidateQueries({ queryKey: keys.workOrder(workOrderId) });
      qc.invalidateQueries({ queryKey: keys.comments });
    },
    onError: (e) => setErr(errorMessage(e)),
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    const parsed = commentCreateSchema.safeParse({ workOrderId, body });
    if (!parsed.success) return setErr(parsed.error.issues[0]?.message ?? "Invalid comment");
    add.mutate(parsed.data.body);
  }
  return (
    <section className="mt-4">
      <h2 className="mb-2 text-sm font-semibold">Comments</h2>
      {q.isPending ? (
        <Loading rows={2} />
      ) : q.isError ? (
        <Alert testId="comments-alert">{errorMessage(q.error)}</Alert>
      ) : q.data.length === 0 ? (
        <p className="text-xs text-muted-foreground">No comments yet.</p>
      ) : (
        <DataTable testId="comments-table" headers={["Body", "Author id", "Created at"]}>
          {q.data.map((c, i) => (
            <Row key={c.id} testId={`comments-row-${c.id}`} index={i}>
              <Td>
                <Link to={`/comments/${c.id}`} className="text-primary hover:underline whitespace-pre-wrap">
                  {c.body}
                </Link>
              </Td>
              <Td>{c.authorId}</Td>
              <Td className="whitespace-nowrap">
                <Mono>{c.createdAt}</Mono>
              </Td>
            </Row>
          ))}
        </DataTable>
      )}
      {open ? (
        <form onSubmit={submit} className="mt-2 grid max-w-2xl gap-1.5">
          <label htmlFor="new-comment" className="text-xs text-muted-foreground">
            Add a comment
          </label>
          <Textarea id="new-comment" value={body} onChange={(e) => setBody(e.target.value)} className="min-h-16" maxLength={2000} />
          {err ? <Alert testId="comments-alert">{err}</Alert> : null}
          <div>
            <Button type="submit" size="sm" disabled={add.isPending}>
              Comment
            </Button>
          </div>
        </form>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">This work order is closed and takes no more comments.</p>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- form */

type Draft = { locationId: string; title: string; details: string; priority: string; photo: string };
const EMPTY: Draft = { locationId: "", title: "", details: "", priority: "", photo: "" };
const useDrafts = createDraftStore<Draft>();

export function WorkOrderForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const row = useWorkOrder(id ?? "");
  const locations = useLocations();
  const key = id ?? "new";
  const draft = useDrafts((s) => s.drafts[key]) ?? EMPTY;
  const put = useDrafts((s) => s.put);
  const clear = useDrafts((s) => s.clear);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const qc = useQueryClient();

  useEffect(() => {
    if (editing && row.data) {
      const w = row.data;
      put(key, { locationId: w.locationId, title: w.title, details: w.details ?? "", priority: w.priority, photo: w.photo ?? "" });
    }
  }, [editing, row.data, key, put]);

  const save = useMutation({
    mutationFn: (body: unknown) => (editing ? api<WorkOrder>("PATCH", `/work-orders/${encodeURIComponent(id)}`, body) : api<WorkOrder>("POST", "/work-orders", body)),
    onSuccess: (w) => {
      qc.setQueryData(keys.workOrder(w.id), w);
      qc.invalidateQueries({ queryKey: ["work-orders", "list"] });
      qc.invalidateQueries({ queryKey: keys.locations });
      clear(key);
      navigate(`/work-orders/${w.id}`);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  if (editing && row.isPending) return <Loading rows={5} />;
  if (editing && row.isError) return <Alert testId="work-orders-alert">{errorMessage(row.error)}</Alert>;

  const set = (patch: Partial<Draft>) => put(key, { ...useDrafts.getState().drafts[key] ?? EMPTY, ...patch });

  async function onFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setErrors((e) => ({ ...e, photo: "" }));
    try {
      const up = await upload(file);
      set({ photo: up.id });
    } catch (e) {
      setErrors((x) => ({ ...x, photo: errorMessage(e) }));
    } finally {
      setUploading(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    let parsed;
    if (editing) {
      const w = row.data!;
      const body: Record<string, unknown> = {};
      if (draft.locationId !== w.locationId) body.locationId = draft.locationId;
      if (draft.title !== w.title) body.title = draft.title;
      if (draft.details !== (w.details ?? "")) body.details = draft.details || null;
      if (draft.priority !== w.priority) body.priority = draft.priority || undefined;
      if (draft.photo !== (w.photo ?? "")) body.photo = draft.photo || null;
      parsed = workOrderUpdateSchema.safeParse(body);
    } else {
      parsed = workOrderCreateSchema.safeParse({
        locationId: draft.locationId,
        title: draft.title,
        details: draft.details || undefined,
        priority: draft.priority || undefined,
        photo: draft.photo || undefined,
      });
    }
    if (!parsed.success) {
      setErrors(zodErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  const inv = (f: keyof Draft) => (errors[f] ? { "aria-invalid": true as const, "aria-describedby": `work-orders-field-${f}-error` } : {});

  return (
    <>
      <PageHeader
        title={editing ? `Edit ${row.data?.number ?? "work order"}` : "Report a broken thing"}
        subtitle={<Link to="/work-orders" className="hover:underline">← Work orders</Link>}
      />
      <Card className="max-w-2xl p-4">
        <form noValidate onSubmit={submit} className="grid gap-3">
          {formError ? <Alert testId="work-orders-form-error">{formError}</Alert> : null}
          <Field id="work-orders-field-locationId" label="Location" error={errors.locationId}>
            <Select id="work-orders-field-locationId" data-testid="work-orders-field-locationId" value={draft.locationId} onChange={(e) => set({ locationId: e.target.value })} {...inv("locationId")}>
              <option value=""></option>
              {(locations.data ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="work-orders-field-title" label="Title" error={errors.title} hint="5 to 120 characters">
            <Input id="work-orders-field-title" data-testid="work-orders-field-title" type="text" value={draft.title} onChange={(e) => set({ title: e.target.value })} {...inv("title")} />
          </Field>
          <Field id="work-orders-field-details" label="Details" error={errors.details} hint={`${draft.details.length} / 4000`}>
            <Textarea id="work-orders-field-details" data-testid="work-orders-field-details" value={draft.details} onChange={(e) => set({ details: e.target.value })} {...inv("details")} />
          </Field>
          <Field id="work-orders-field-priority" label="Priority" error={errors.priority} hint="Urgent is due in 4 hours, normal in 3 days, low in 10 days">
            <Select id="work-orders-field-priority" data-testid="work-orders-field-priority" value={draft.priority} onChange={(e) => set({ priority: e.target.value })} {...inv("priority")}>
              <option value=""></option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="work-orders-field-photo" label="Photo" error={errors.photo}>
            <Input
              id="work-orders-field-photo"
              data-testid="work-orders-field-photo"
              type="file"
              accept="image/*"
              className="h-auto py-1 file:mr-2 file:rounded file:border-0 file:bg-muted file:px-2 file:py-0.5 file:text-xs file:text-foreground"
              onChange={(e) => onFile(e.target.files?.[0])}
              {...inv("photo")}
            />
            {uploading ? <span aria-busy="true" className="text-xs text-muted-foreground">Uploading…</span> : null}
            {draft.photo ? (
              <div data-testid="work-orders-field-photo-current" className="flex items-center gap-2 text-xs">
                <Photo id={draft.photo} size="lg" />
                <Button size="xs" variant="ghost" onClick={() => set({ photo: "" })}>
                  Remove photo
                </Button>
              </div>
            ) : null}
          </Field>
          <div className="flex gap-2">
            <Button type="submit" data-testid="work-orders-submit" disabled={save.isPending || uploading}>
              {editing ? "Save" : "Create"}
            </Button>
            <LinkButton variant="ghost" to={editing ? `/work-orders/${id}` : "/work-orders"}>
              Cancel
            </LinkButton>
          </div>
        </form>
      </Card>
    </>
  );
}
