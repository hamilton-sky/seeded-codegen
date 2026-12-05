import { useEffect, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import { AnimatePresence, motion } from "motion/react";
import { api, labelOf, queryClient } from "../lib/api.ts";
import { Link, navigate, useLocation } from "../lib/router.tsx";
import { useSession } from "../lib/session.ts";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DetailList,
  EmptyState,
  Field,
  Input,
  Label,
  LoadingBlock,
  PageHeader,
  Pagination,
  Select,
  TableShell,
  Textarea,
  Time,
  cn,
} from "../components/ui.tsx";
import { useLocations } from "./locations.tsx";
import { CommentsPanel } from "./comments.tsx";
import {
  MOVES,
  MOVE_TARGET,
  PRIORITIES,
  STATUSES,
  TRANSITIONS,
  isClosed,
  workOrderCreateSchema,
  workOrderUpdateSchema,
  type Move,
  type WorkOrder,
  type WorkOrderPage,
} from "../../shared/workOrders.ts";
import { fieldErrors } from "../../shared/errors.ts";

const PAGE_SIZE = 25;

const FILTER_KEYS = {
  q: "q",
  status: "status",
  priority: "priority",
  locationId: "locationId",
  assigneeId: "assigneeId",
  dueMin: "dueBy.gte",
  dueMax: "dueBy.lt",
} as const;
type FilterName = keyof typeof FILTER_KEYS;
type Filters = Record<FilterName, string>;
const NO_FILTERS: Filters = { q: "", status: "", priority: "", locationId: "", assigneeId: "", dueMin: "", dueMax: "" };

function filtersFrom(search: URLSearchParams): Filters {
  const f = { ...NO_FILTERS };
  for (const k of Object.keys(FILTER_KEYS) as FilterName[]) f[k] = search.get(FILTER_KEYS[k]) ?? "";
  return f;
}

function filterParams(f: Filters): URLSearchParams {
  const p = new URLSearchParams();
  for (const k of Object.keys(FILTER_KEYS) as FilterName[]) {
    const v = f[k].trim();
    if (v) p.set(FILTER_KEYS[k], v);
  }
  return p;
}

/** Filter drafts: what is typed but not applied yet. */
const useFilterDraft = create<{ draft: Filters; set: (k: FilterName, v: string) => void; load: (f: Filters) => void }>()(
  (set) => ({
    draft: NO_FILTERS,
    set: (k, v) => set((s) => ({ draft: { ...s.draft, [k]: v } })),
    load: (f) => set({ draft: f }),
  }),
);

function woUrl(view: string, params: URLSearchParams, page?: number) {
  const p = new URLSearchParams(params);
  if (view === "board") p.set("view", "board");
  if (page && page > 1) p.set("page", String(page));
  const s = p.toString();
  return `/ui/work-orders${s ? `?${s}` : ""}`;
}

function useLocationNames() {
  const q = useLocations();
  const names = new Map<string, string>();
  for (const l of q.data ?? []) names.set(l.id, l.name);
  return { names, pending: q.isPending };
}

function isOverdue(w: WorkOrder) {
  return !isClosed(w.status) && Date.parse(w.dueBy) < Date.now();
}

function Photo({ id, size = "sm" }: { id: string | null; size?: "sm" | "lg" }) {
  if (!id) return null;
  return (
    <a href={`/files/${id}`} target="_blank" rel="noreferrer" className="inline-block">
      <img
        src={`/files/${id}`}
        alt="Photo"
        className={cn("rounded border border-border object-cover", size === "sm" ? "size-7" : "max-h-56 max-w-full")}
      />
    </a>
  );
}

export function WorkOrdersList() {
  const { search, searchString } = useLocation();
  const view = search.get("view") === "board" ? "board" : "table";
  const page = Math.max(1, Number(search.get("page")) || 1);
  const applied = filtersFrom(search);
  const appliedParams = filterParams(applied);
  const hasFilters = appliedParams.toString() !== "";
  const { draft, set, load } = useFilterDraft();
  const role = useSession((s) => s.role);
  const [moveError, setMoveError] = useState<string | null>(null);

  useEffect(() => {
    load(filtersFrom(new URLSearchParams(searchString)));
  }, [searchString, load]);

  const apply = (e: FormEvent) => {
    e.preventDefault();
    navigate(woUrl(view, filterParams(draft)));
  };
  const clear = () => {
    load(NO_FILTERS);
    navigate(woUrl(view, new URLSearchParams()));
  };
  const mine = () => {
    const f = { ...draft, assigneeId: "me" };
    load(f);
    navigate(woUrl(view, filterParams(f)));
  };

  const locs = useLocations();

  const field = (name: FilterName, label: string, placeholder?: string) => (
    <div className="grid gap-1">
      <Label htmlFor={`work-orders-filter-${name === "dueMin" ? "dueBy-min" : name === "dueMax" ? "dueBy-max" : name}`}>{label}</Label>
      <Input
        id={`work-orders-filter-${name === "dueMin" ? "dueBy-min" : name === "dueMax" ? "dueBy-max" : name}`}
        data-testid={`work-orders-filter-${name === "dueMin" ? "dueBy-min" : name === "dueMax" ? "dueBy-max" : name}`}
        value={draft[name]}
        placeholder={placeholder}
        list={name === "locationId" ? "wo-location-options" : undefined}
        onChange={(e) => set(name, e.target.value)}
        className="h-7"
      />
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Work orders"
        subtitle="Soonest due first"
        actions={
          <>
            <div className="flex rounded-md border border-border bg-card p-0.5">
              {(["table", "board"] as const).map((v) => (
                <Link
                  key={v}
                  href={woUrl(v, appliedParams)}
                  className={cn(
                    "relative rounded px-2.5 py-1 text-xs capitalize text-muted-foreground",
                    view === v && "text-foreground",
                  )}
                >
                  {view === v ? <motion.span layoutId="view-pill" className="absolute inset-0 -z-10 rounded bg-muted" /> : null}
                  {v}
                </Link>
              ))}
            </div>
            {role === "technician" ? (
              <Button variant="secondary" onClick={mine}>
                My work orders
              </Button>
            ) : null}
            <Button data-testid="work-orders-new" onClick={() => navigate("/ui/work-orders/new")}>
              New
            </Button>
          </>
        }
      />

      <Card className="mb-4 p-3">
        <form role="search" onSubmit={apply} className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-8">
          <div className="col-span-2 grid gap-1">
            <Label htmlFor="work-orders-search">Search</Label>
            <Input
              type="search"
              id="work-orders-search"
              data-testid="work-orders-search"
              placeholder="Words in title or details"
              value={draft.q}
              onChange={(e) => set("q", e.target.value)}
              className="h-7"
            />
          </div>
          {field("status", labelOf("status"), "reported…")}
          {field("priority", labelOf("priority"), "urgent…")}
          {field("locationId", "Location", "Location id")}
          {field("assigneeId", labelOf("assigneeId"), "me")}
          {field("dueMin", `${labelOf("dueBy")} from`, "2031-04-10")}
          {field("dueMax", `${labelOf("dueBy")} to`, "2031-04-17")}
          <datalist id="wo-location-options">
            {(locs.data ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </datalist>
          <div className="col-span-2 flex items-end gap-2 md:col-span-4 lg:col-span-8">
            <Button type="submit" size="sm">
              Apply
            </Button>
            <Button variant="ghost" size="sm" data-testid="work-orders-clear-filters" onClick={clear}>
              Clear
            </Button>
          </div>
        </form>
      </Card>

      {moveError ? (
        <Alert data-testid="work-orders-alert" className="mb-3">
          {moveError}
        </Alert>
      ) : null}

      {view === "board" ? (
        <WoBoard params={appliedParams} onError={setMoveError} />
      ) : (
        <WoTable params={appliedParams} page={page} hasFilters={hasFilters} onClear={clear} />
      )}
    </div>
  );
}

function WoTable({ params, page, hasFilters, onClear }: { params: URLSearchParams; page: number; hasFilters: boolean; onClear: () => void }) {
  const qs = new URLSearchParams(params);
  qs.set("limit", String(PAGE_SIZE));
  qs.set("offset", String((page - 1) * PAGE_SIZE));
  const q = useQuery({
    queryKey: ["work-orders", "list", qs.toString()],
    queryFn: () => api<WorkOrderPage>("GET", `/work-orders?${qs}`),
  });
  const { names, pending } = useLocationNames();

  if (q.isPending || pending) return <LoadingBlock rows={8} />;
  if (q.isError) return <Alert data-testid="work-orders-alert">{q.error.message}</Alert>;
  const { items, total } = q.data;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (items.length === 0 && page === 1) {
    return (
      <EmptyState data-testid="work-orders-empty" title={hasFilters ? "No work orders match these filters" : "No work orders yet"}>
        {hasFilters ? (
          <Button variant="outline" size="sm" onClick={onClear}>
            Clear filters
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">Report a broken thing with New.</p>
        )}
      </EmptyState>
    );
  }
  const headers = ["number", "title", "locationId", "priority", "status", "dueBy", "assigneeId", "reportedBy", "createdAt", "closedAt", "commentCount", "photo", "details"];
  return (
    <div>
      <TableShell data-testid="work-orders-table">
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h === "locationId" ? "Location" : labelOf(h)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((w, i) => (
            <motion.tr
              key={w.id}
              data-testid={`work-orders-row-${w.id}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(i * 0.015, 0.3) }}
            >
              <td className="whitespace-nowrap font-mono">
                <Link href={`/ui/work-orders/${w.id}`} className="text-primary hover:underline">
                  {w.number}
                </Link>
              </td>
              <td className="max-w-64 truncate">
                <Link href={`/ui/work-orders/${w.id}`} className="font-medium hover:underline">
                  {w.title}
                </Link>
              </td>
              <td className="whitespace-nowrap">{names.get(w.locationId) ?? w.locationId}</td>
              <td><Badge value={w.priority} /></td>
              <td><Badge value={w.status} /></td>
              <td className={cn("whitespace-nowrap", isOverdue(w) && "text-destructive")}><Time iso={w.dueBy} /></td>
              <td>{w.assigneeId ?? ""}</td>
              <td>{w.reportedBy}</td>
              <td className="whitespace-nowrap"><Time iso={w.createdAt} /></td>
              <td className="whitespace-nowrap"><Time iso={w.closedAt} /></td>
              <td className="tabular-nums">{w.commentCount}</td>
              <td><Photo id={w.photo} /></td>
              <td className="max-w-48 truncate text-muted-foreground">{w.details ?? ""}</td>
            </motion.tr>
          ))}
        </tbody>
      </TableShell>
      <Pagination
        data-testid="work-orders-pagination"
        page={page}
        pageCount={pageCount}
        onPage={(p) => {
          const s = new URLSearchParams(window.location.search);
          if (p > 1) s.set("page", String(p));
          else s.delete("page");
          navigate(`/ui/work-orders${s.toString() ? `?${s}` : ""}`);
        }}
      />
    </div>
  );
}

const MOVE_LABEL: Record<Move, string> = {
  take: "Take",
  release: "Release",
  start: "Start",
  hold: "Hold",
  resume: "Resume",
  finish: "Finish",
  cancel: "Cancel",
};

function afterChange(saved: WorkOrder) {
  queryClient.setQueryData(["work-orders", "detail", saved.id], saved);
  void queryClient.invalidateQueries({ queryKey: ["work-orders", "list"] });
  void queryClient.invalidateQueries({ queryKey: ["work-orders", "board"] });
  void queryClient.invalidateQueries({ queryKey: ["work-orders", "all"] });
  void queryClient.invalidateQueries({ queryKey: ["locations"] });
}

function WoBoard({ params, onError }: { params: URLSearchParams; onError: (m: string | null) => void }) {
  const qs = new URLSearchParams(params);
  qs.set("limit", "1000");
  const key = ["work-orders", "board", qs.toString()];
  const q = useQuery({ queryKey: key, queryFn: () => api<WorkOrderPage>("GET", `/work-orders?${qs}`) });
  const { names, pending } = useLocationNames();

  const move = useMutation({
    mutationFn: ({ id, move }: { id: string; move: Move }) => api<WorkOrder>("POST", `/work-orders/${id}/${move}`),
    onMutate: async ({ id, move }) => {
      onError(null);
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<WorkOrderPage>(key);
      if (before) {
        queryClient.setQueryData<WorkOrderPage>(key, {
          ...before,
          items: before.items.map((w) => (w.id === id ? { ...w, status: MOVE_TARGET[move] } : w)),
        });
      }
      return { before };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.before) queryClient.setQueryData(key, ctx.before);
      onError(e.message);
    },
    onSuccess: (saved) => afterChange(saved),
  });

  if (q.isPending || pending) return <LoadingBlock rows={6} />;
  if (q.isError) return <Alert data-testid="work-orders-alert">{q.error.message}</Alert>;
  const items = q.data.items;

  return (
    <div data-testid="work-orders-board" className="grid auto-cols-[minmax(14rem,1fr)] grid-flow-col gap-3 overflow-x-auto pb-2">
      {STATUSES.map((status) => {
        const cards = items.filter((w) => w.status === status);
        return (
          <section key={status} aria-label={status} data-status={status} className="flex min-h-40 flex-col gap-2 rounded-lg border border-border bg-muted/30 p-2">
            <header className="flex items-center justify-between px-1">
              <Badge value={status} />
              <span className="text-[11px] tabular-nums text-muted-foreground">{cards.length}</span>
            </header>
            <AnimatePresence initial={false}>
              {cards.map((w) => (
                <motion.article
                  key={w.id}
                  layout
                  layoutId={`card-${w.id}`}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ type: "spring", stiffness: 500, damping: 38 }}
                  data-testid={`work-orders-card-${w.id}`}
                  className="grid gap-1.5 rounded-md border border-border bg-card p-2 shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Link href={`/ui/work-orders/${w.id}`} className="font-mono text-[11px] text-primary hover:underline">
                      {w.number}
                    </Link>
                    <Badge value={w.priority} />
                  </div>
                  <Link href={`/ui/work-orders/${w.id}`} className="text-xs font-medium leading-snug hover:underline">
                    {w.title}
                  </Link>
                  <div className="flex flex-wrap gap-x-2 text-[11px] text-muted-foreground">
                    <span>{names.get(w.locationId) ?? w.locationId}</span>
                    {w.assigneeId ? <span>· {w.assigneeId}</span> : null}
                  </div>
                  <div className={cn("text-[11px]", isOverdue(w) ? "text-destructive" : "text-muted-foreground")}>
                    Due {new Date(w.dueBy).toLocaleString()}
                  </div>
                  {TRANSITIONS[w.status].length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {TRANSITIONS[w.status].map((m) => (
                        <Button
                          key={m}
                          size="xs"
                          variant={m === "cancel" ? "ghost" : "outline"}
                          data-testid={`work-orders-move-${w.id}-${m}`}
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
            </AnimatePresence>
          </section>
        );
      })}
    </div>
  );
}

type Draft = { locationId: string; title: string; details: string; priority: string; photo: string };
const BLANK: Draft = { locationId: "", title: "", details: "", priority: "", photo: "" };

const useNewWoDraft = create<{ draft: Draft; set: (d: Partial<Draft>) => void; reset: () => void }>()((set) => ({
  draft: BLANK,
  set: (d) => set((s) => ({ draft: { ...s.draft, ...d } })),
  reset: () => set({ draft: BLANK }),
}));

export function WorkOrderForm({ id }: { id?: string }) {
  const q = useQuery({
    queryKey: ["work-orders", "detail", id],
    queryFn: () => api<WorkOrder>("GET", `/work-orders/${id}`),
    enabled: !!id,
  });
  if (!id) return <WoFormBody />;
  if (q.isPending) return <LoadingBlock rows={5} />;
  if (q.isError) return <Alert data-testid="work-orders-alert">{q.error.message}</Alert>;
  return <WoFormBody row={q.data} />;
}

function WoFormBody({ row }: { row?: WorkOrder }) {
  const store = useNewWoDraft();
  const [editDraft, setEditDraft] = useState<Draft>(
    row
      ? { locationId: row.locationId, title: row.title, details: row.details ?? "", priority: row.priority, photo: row.photo ?? "" }
      : BLANK,
  );
  const draft = row ? editDraft : store.draft;
  const setDraft = (d: Partial<Draft>) => (row ? setEditDraft((s) => ({ ...s, ...d })) : store.set(d));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const locs = useLocations();

  const save = useMutation({
    mutationFn: (body: unknown) =>
      row ? api<WorkOrder>("PATCH", `/work-orders/${row.id}`, body) : api<WorkOrder>("POST", "/work-orders", body),
    onSuccess: (saved) => {
      afterChange(saved);
      if (!row) store.reset();
      navigate(`/ui/work-orders/${saved.id}`);
    },
    onError: (e) => setFormError(e.message),
  });

  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrors((s) => ({ ...s, photo: "" }));
    if (!file.type.startsWith("image/")) {
      setErrors((s) => ({ ...s, photo: "The photo must be an image" }));
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await api<{ id: string }>("POST", "/files", form);
      setDraft({ photo: res.id });
    } catch (err) {
      setErrors((s) => ({ ...s, photo: err instanceof Error ? err.message : "Upload failed" }));
    } finally {
      setUploading(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (row) {
      const body: Record<string, unknown> = {};
      if (draft.title !== row.title) body.title = draft.title;
      if (draft.details !== (row.details ?? "")) body.details = draft.details === "" ? null : draft.details;
      if (draft.locationId !== row.locationId) body.locationId = draft.locationId;
      if (draft.priority !== row.priority) body.priority = draft.priority === "" ? undefined : draft.priority;
      if (draft.photo !== (row.photo ?? "")) body.photo = draft.photo === "" ? null : draft.photo;
      const check = workOrderUpdateSchema.safeParse({
        ...body,
        title: draft.title,
        locationId: draft.locationId === "" ? undefined : draft.locationId,
      });
      if (!check.success) {
        setErrors(fieldErrors(check.error));
        return;
      }
      if (!draft.locationId) {
        setErrors({ locationId: "Location is required" });
        return;
      }
      setErrors({});
      save.mutate(body);
      return;
    }
    const raw = {
      locationId: draft.locationId,
      title: draft.title,
      details: draft.details === "" ? undefined : draft.details,
      priority: draft.priority === "" ? undefined : draft.priority,
      photo: draft.photo === "" ? undefined : draft.photo,
    };
    const result = workOrderCreateSchema.safeParse(raw);
    if (!result.success) {
      setErrors(fieldErrors(result.error));
      return;
    }
    setErrors({});
    save.mutate(result.data);
  };

  const inv = (k: string) => (errors[k] ? true : undefined);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={row ? `Edit ${row.number}` : "Report a broken thing"} subtitle={row ? row.title : "Urgent: due in 4 hours · normal: 3 days · low: 10 days"} />
      <Card className="p-4">
        <form onSubmit={submit} noValidate className="grid gap-4">
          {formError ? <Alert data-testid="work-orders-form-error">{formError}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="work-orders-field-locationId" label="Location" error={errors.locationId}>
              <Select
                id="work-orders-field-locationId"
                data-testid="work-orders-field-locationId"
                value={draft.locationId}
                aria-invalid={inv("locationId")}
                onChange={(e) => setDraft({ locationId: e.target.value })}
              >
                <option value=""></option>
                {(locs.data ?? []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="work-orders-field-priority" label={labelOf("priority")} error={errors.priority}>
              <Select
                id="work-orders-field-priority"
                data-testid="work-orders-field-priority"
                value={draft.priority}
                aria-invalid={inv("priority")}
                onChange={(e) => setDraft({ priority: e.target.value })}
              >
                <option value=""></option>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field id="work-orders-field-title" label={labelOf("title")} error={errors.title}>
            <Input
              id="work-orders-field-title"
              data-testid="work-orders-field-title"
              value={draft.title}
              maxLength={200}
              aria-invalid={inv("title")}
              onChange={(e) => setDraft({ title: e.target.value })}
            />
          </Field>
          <Field id="work-orders-field-details" label={labelOf("details")} error={errors.details}>
            <Textarea
              id="work-orders-field-details"
              data-testid="work-orders-field-details"
              value={draft.details}
              aria-invalid={inv("details")}
              onChange={(e) => setDraft({ details: e.target.value })}
            />
          </Field>
          <Field id="work-orders-field-photo" label={labelOf("photo")} error={errors.photo || undefined}>
            <input
              type="file"
              accept="image/*"
              id="work-orders-field-photo"
              data-testid="work-orders-field-photo"
              aria-invalid={inv("photo")}
              onChange={upload}
              className="text-xs file:mr-3 file:h-7 file:cursor-pointer file:rounded-md file:border file:border-border file:bg-secondary file:px-2.5 file:text-xs file:text-secondary-foreground"
            />
            {uploading ? <span className="text-xs text-muted-foreground">Uploading…</span> : null}
            {draft.photo ? (
              <div className="flex items-center gap-3">
                <span data-testid="work-orders-field-photo-current">
                  <Photo id={draft.photo} size="lg" />
                </span>
                <Button variant="ghost" size="xs" onClick={() => setDraft({ photo: "" })}>
                  Remove photo
                </Button>
              </div>
            ) : null}
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => window.history.back()}>
              Back
            </Button>
            <Button type="submit" data-testid="work-orders-submit" disabled={save.isPending || uploading}>
              {row ? "Save" : "Create"}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

export function WorkOrderDetail({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["work-orders", "detail", id], queryFn: () => api<WorkOrder>("GET", `/work-orders/${id}`) });
  const { names } = useLocationNames();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = useMutation({
    mutationFn: (move: Move) => api<WorkOrder>("POST", `/work-orders/${id}/${move}`),
    onMutate: () => setError(null),
    onSuccess: (saved) => afterChange(saved),
    onError: (e) => setError(e.message),
  });
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/work-orders/${id}`),
    onSuccess: () => {
      setConfirm(false);
      queryClient.removeQueries({ queryKey: ["work-orders", "detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["work-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["locations"] });
      void queryClient.invalidateQueries({ queryKey: ["comments"] });
      navigate("/ui/work-orders");
    },
    onError: (e) => {
      setConfirm(false);
      setError(e.message);
    },
  });

  if (q.isPending) return <LoadingBlock rows={8} />;
  if (q.isError) return <Alert data-testid="work-orders-alert">{q.error.message}</Alert>;
  const w = q.data;
  const allowed = new Set<Move>(TRANSITIONS[w.status]);

  const items: [string, ReactNode][] = [
    ["Id", <span className="font-mono text-[11px]">{w.id}</span>],
    [labelOf("number"), <span className="font-mono">{w.number}</span>],
    ["Location", <Link href={`/ui/locations/${w.locationId}`} className="text-primary hover:underline">{names.get(w.locationId) ?? w.locationId}</Link>],
    [labelOf("title"), w.title],
    [labelOf("details"), <span className="whitespace-pre-wrap">{w.details ?? ""}</span>],
    [labelOf("priority"), <Badge value={w.priority} />],
    [labelOf("photo"), <Photo id={w.photo} size="lg" />],
    [labelOf("status"), <Badge value={w.status} />],
    [labelOf("reportedBy"), w.reportedBy],
    [labelOf("assigneeId"), w.assigneeId ?? ""],
    [labelOf("createdAt"), <Time iso={w.createdAt} />],
    [labelOf("dueBy"), <span className={cn(isOverdue(w) && "text-destructive")}><Time iso={w.dueBy} /></span>],
    [labelOf("closedAt"), <Time iso={w.closedAt} />],
    [labelOf("commentCount"), String(w.commentCount)],
  ];

  return (
    <div className="grid gap-4">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-muted-foreground">{w.number}</span>
            {w.title}
          </span>
        }
        subtitle={<Link href="/ui/work-orders" className="hover:underline">← All work orders</Link>}
        actions={
          <>
            <Button variant="outline" data-testid="work-orders-edit" onClick={() => navigate(`/ui/work-orders/${w.id}/edit`)}>
              Edit
            </Button>
            <Button variant="destructive" data-testid="work-orders-delete" onClick={() => setConfirm(true)}>
              Delete
            </Button>
          </>
        }
      />
      {error ? <Alert data-testid="work-orders-alert">{error}</Alert> : null}
      <Card className="flex flex-wrap items-center gap-1.5 p-2">
        <span className="px-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Move</span>
        {MOVES.map((m) => (
          <Button
            key={m}
            size="sm"
            variant={allowed.has(m) ? (m === "cancel" ? "destructive" : "default") : "outline"}
            className={cn(!allowed.has(m) && "opacity-60")}
            data-testid={`work-orders-action-${m}`}
            disabled={act.isPending}
            onClick={() => act.mutate(m)}
          >
            {MOVE_LABEL[m]}
          </Button>
        ))}
      </Card>
      <DetailList data-testid="work-orders-detail" items={items} />
      <CommentsPanel workOrder={w} />
      <ConfirmDialog
        open={confirm}
        title={`Delete ${w.number}?`}
        description="The work order and all its comments will be deleted. This cannot be undone."
        confirmTestId="work-orders-confirm-delete"
        pending={del.isPending}
        onConfirm={() => del.mutate()}
        onClose={() => setConfirm(false)}
      />
    </div>
  );
}
