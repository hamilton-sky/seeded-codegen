import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { AREAS, api, CHANNELS, errorText, navigate, show, useLocation, type Feedback, type Page } from "../lib";
import { Chips, DeleteDialog, DetailList, FeedbackTable, SentimentBadge, StatusBadge, useTopicNames, useTopics } from "../common";
import { Alert, Badge, Button, Card, FadeIn, Field, Input, Label, PageHeader, Select, Skeleton } from "../ui";

const PAGE_SIZE = 20;

/* ---------------- list ---------------- */

interface Filters {
  q: string;
  channel: string;
  status: string;
  sentiment: string;
  areas: string[];
  topicIds: string[];
  scoreMin: string;
  scoreMax: string;
  receivedMin: string;
  receivedMax: string;
}

const EMPTY_FILTERS: Filters = {
  q: "",
  channel: "",
  status: "",
  sentiment: "",
  areas: [],
  topicIds: [],
  scoreMin: "",
  scoreMax: "",
  receivedMin: "",
  receivedMax: "",
};

const useFilterDraft = create<{ draft: Filters; set: (patch: Partial<Filters>) => void; reset: (f: Filters) => void }>((set) => ({
  draft: EMPTY_FILTERS,
  set: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),
  reset: (f) => set({ draft: f }),
}));

function filtersFromUrl(sp: URLSearchParams): Filters {
  return {
    q: sp.get("q") ?? "",
    channel: sp.get("channel") ?? "",
    status: sp.get("status") ?? "",
    sentiment: sp.get("sentiment") ?? "",
    areas: sp.getAll("areas"),
    topicIds: sp.getAll("topicIds"),
    scoreMin: sp.get("score.gte") ?? "",
    scoreMax: sp.get("score.lte") ?? "",
    receivedMin: sp.get("receivedAt.gte") ?? "",
    receivedMax: sp.get("receivedAt.lt") ?? "",
  };
}

function filtersToParams(f: Filters): URLSearchParams {
  const sp = new URLSearchParams();
  const put = (k: string, v: string) => v.trim() && sp.set(k, v.trim());
  put("q", f.q);
  put("channel", f.channel);
  put("status", f.status);
  put("sentiment", f.sentiment);
  f.areas.forEach((a) => sp.append("areas", a));
  f.topicIds.forEach((t) => sp.append("topicIds", t));
  put("score.gte", f.scoreMin);
  put("score.lte", f.scoreMax);
  put("receivedAt.gte", f.receivedMin);
  put("receivedAt.lt", f.receivedMax);
  return sp;
}

function selected(e: React.ChangeEvent<HTMLSelectElement>) {
  return Array.from(e.target.selectedOptions, (o) => o.value);
}

export function FeedbackList() {
  const { search } = useLocation();
  const applied = React.useMemo(() => filtersFromUrl(search), [search]);
  const filterKey = filtersToParams(applied).toString();
  const page = Math.max(1, parseInt(search.get("page") ?? "1", 10) || 1);
  const { draft, set, reset } = useFilterDraft();
  const topics = useTopics();

  React.useEffect(() => reset(applied), [filterKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const apiParams = new URLSearchParams(filterKey);
  apiParams.set("limit", String(PAGE_SIZE));
  apiParams.set("offset", String((page - 1) * PAGE_SIZE));
  const q = useQuery({
    queryKey: ["feedback", "list", apiParams.toString()],
    queryFn: () => api<Page<Feedback>>(`/feedback?${apiParams}`),
  });

  const go = (params: URLSearchParams, p: number) => {
    if (p > 1) params.set("page", String(p));
    const s = params.toString();
    navigate(`/ui/feedback${s ? `?${s}` : ""}`);
  };
  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    go(filtersToParams(draft), 1);
  };
  const clear = () => {
    reset(EMPTY_FILTERS);
    navigate("/ui/feedback");
  };
  const filtered = filterKey !== "";
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;

  const text = (id: string, label: string, key: keyof Filters, placeholder?: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} data-testid={id} type="text" placeholder={placeholder} value={draft[key] as string} onChange={(e) => set({ [key]: e.target.value })} />
    </div>
  );

  return (
    <FadeIn>
      <PageHeader title="Feedback">
        <Button data-testid="feedback-new" onClick={() => navigate("/ui/feedback/new")}>
          New
        </Button>
      </PageHeader>

      <Card className="mb-6 p-4">
        <form role="search" onSubmit={apply} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="feedback-search">Search</Label>
            <Input
              id="feedback-search"
              data-testid="feedback-search"
              type="search"
              placeholder="Words in the comment or the customer's email"
              value={draft.q}
              onChange={(e) => set({ q: e.target.value })}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {text("feedback-filter-channel", "Channel", "channel", CHANNELS.join(", "))}
            {text("feedback-filter-status", "Status", "status", "new, triaged, closed")}
            {text("feedback-filter-sentiment", "Sentiment", "sentiment", "detractor, passive, promoter")}
            <div className="grid grid-cols-2 gap-2">
              {text("feedback-filter-score-min", "Score from", "scoreMin", "0")}
              {text("feedback-filter-score-max", "Score to", "scoreMax", "10")}
            </div>
            {text("feedback-filter-receivedAt-min", "Received at from", "receivedMin", "2026-11-01T00:00:00Z")}
            {text("feedback-filter-receivedAt-max", "Received at to", "receivedMax", "2026-12-01T00:00:00Z")}
            <div className="space-y-1.5">
              <Label htmlFor="feedback-filter-areas">Areas</Label>
              <Select id="feedback-filter-areas" data-testid="feedback-filter-areas" multiple value={draft.areas} onChange={(e) => set({ areas: selected(e) })}>
                {AREAS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="feedback-filter-topicIds">Topics</Label>
              <Select id="feedback-filter-topicIds" data-testid="feedback-filter-topicIds" multiple value={draft.topicIds} onChange={(e) => set({ topicIds: selected(e) })}>
                {(topics.data ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="flex gap-2">
            <Button type="submit">Apply</Button>
            <Button variant="outline" data-testid="feedback-clear-filters" onClick={clear}>
              Clear
            </Button>
          </div>
        </form>
      </Card>

      {q.isPending ? (
        <Skeleton rows={6} />
      ) : q.error ? (
        <Alert data-testid="feedback-alert">{errorText(q.error)}</Alert>
      ) : q.data.items.length === 0 ? (
        <Card data-testid="feedback-empty" className="p-10 text-center text-muted-foreground">
          {filtered ? (
            <div className="space-y-3">
              <p>No feedback matches these filters.</p>
              <Button variant="outline" onClick={clear}>
                Clear filters
              </Button>
            </div>
          ) : page > 1 ? (
            <p>There is nothing on this page.</p>
          ) : (
            <p>No feedback yet.</p>
          )}
        </Card>
      ) : (
        <>
          <FeedbackTable rows={q.data.items} />
          <div data-testid="feedback-pagination" className="mt-4 flex items-center justify-between gap-3 text-sm">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => go(new URLSearchParams(filterKey), page - 1)}>
              Previous
            </Button>
            <span className="pf-pagination-status text-muted-foreground">
              Page {page} of {pages} · {q.data.total} total
            </span>
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => go(new URLSearchParams(filterKey), page + 1)}>
              Next
            </Button>
          </div>
        </>
      )}
    </FadeIn>
  );
}

/* ---------------- form ---------------- */

interface Draft {
  score: string;
  comment: string;
  channel: string;
  areas: string[];
  topicIds: string[];
  customerEmail: string;
  receivedAt: string;
}

const EMPTY_DRAFT: Draft = { score: "", comment: "", channel: "", areas: [], topicIds: [], customerEmail: "", receivedAt: "" };

const useFormDrafts = create<{ drafts: Record<string, Draft>; set: (key: string, d: Draft) => void; drop: (key: string) => void }>((set) => ({
  drafts: {},
  set: (key, d) => set((s) => ({ drafts: { ...s.drafts, [key]: d } })),
  drop: (key) =>
    set((s) => {
      const next = { ...s.drafts };
      delete next[key];
      return { drafts: next };
    }),
}));

type Errors = Partial<Record<keyof Draft, string>>;

function validate(d: Draft): Errors {
  const e: Errors = {};
  const s = d.score.trim();
  if (!/^\d+$/.test(s) || Number(s) > 10) e.score = "Score must be a whole number from 0 to 10.";
  if (!d.comment.trim()) e.comment = "Comment is required.";
  else if (d.comment.length > 5000) e.comment = "Comment must be at most 5000 characters.";
  if (!d.channel) e.channel = "Channel is required.";
  if (d.areas.length > 5) e.areas = "Pick at most five areas.";
  if (d.topicIds.length > 5) e.topicIds = "Pick at most five topics.";
  if (d.customerEmail.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.customerEmail.trim())) e.customerEmail = "Customer email must be an email address.";
  const r = d.receivedAt.trim();
  if (r) {
    if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.test(r) || Number.isNaN(Date.parse(r)))
      e.receivedAt = "Received at must be a date and time with a time zone, like 2026-11-28T18:20:00Z.";
    else if (Date.parse(r) > Date.now() + 5000) e.receivedAt = "Received at must not be in the future.";
  }
  return e;
}

export function FeedbackForm({ id }: { id?: string }) {
  const qc = useQueryClient();
  const key = id ?? "new";
  const existing = useQuery({ queryKey: ["feedback", id], queryFn: () => api<Feedback>(`/feedback/${id}`), enabled: !!id });
  const topics = useTopics();
  const drafts = useFormDrafts();
  const [ready, setReady] = React.useState(!id);
  const [errors, setErrors] = React.useState<Errors>({});
  const [formError, setFormError] = React.useState<string>();
  const d = drafts.drafts[key] ?? EMPTY_DRAFT;
  const update = (patch: Partial<Draft>) => drafts.set(key, { ...d, ...patch });

  React.useEffect(() => {
    if (id && existing.data && !ready) {
      const f = existing.data;
      drafts.set(key, {
        score: String(f.score),
        comment: f.comment,
        channel: f.channel,
        areas: f.areas,
        topicIds: f.topicIds,
        customerEmail: f.customerEmail ?? "",
        receivedAt: f.receivedAt,
      });
      setReady(true);
    }
  }, [id, existing.data, ready, drafts, key]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<Feedback>(id ? `/feedback/${id}` : "/feedback", { method: id ? "PATCH" : "POST", body: JSON.stringify(body) }),
    onSuccess: (f) => {
      qc.setQueryData(["feedback", f.id], f);
      qc.invalidateQueries({ queryKey: ["feedback", "list"] });
      qc.invalidateQueries({ queryKey: ["topics"] });
      drafts.drop(key);
      navigate(`/ui/feedback/${f.id}`);
    },
    onError: (e) => setFormError(errorText(e)),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(undefined);
    const errs = validate(d);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const body: Record<string, unknown> = {
      score: Number(d.score.trim()),
      comment: d.comment,
      channel: d.channel,
      areas: d.areas,
      topicIds: d.topicIds,
      customerEmail: d.customerEmail.trim() || null,
    };
    if (d.receivedAt.trim()) body.receivedAt = d.receivedAt.trim();
    save.mutate(body);
  };

  if (id && existing.error) return <Alert data-testid="feedback-alert">{errorText(existing.error)}</Alert>;
  if (!ready) return <Skeleton rows={6} />;

  const ctl = (f: keyof Draft) => ({
    id: `feedback-field-${f}`,
    "data-testid": `feedback-field-${f}`,
    "aria-invalid": errors[f] ? true : undefined,
    "aria-describedby": errors[f] ? `feedback-field-${f}-error` : undefined,
  });

  return (
    <FadeIn className="max-w-2xl">
      <PageHeader title={id ? "Edit feedback" : "New feedback"} />
      <Card className="p-6">
        <form onSubmit={submit} noValidate className="space-y-5">
          {formError && <Alert data-testid="feedback-form-error">{formError}</Alert>}
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="feedback-field-score" label="Score" error={errors.score} hint="0 to 10">
              <Input type="text" inputMode="numeric" {...ctl("score")} value={d.score} onChange={(e) => update({ score: e.target.value })} />
            </Field>
            <Field id="feedback-field-channel" label="Channel" error={errors.channel}>
              <Select {...ctl("channel")} value={d.channel} onChange={(e) => update({ channel: e.target.value })}>
                <option value=""></option>
                {CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field id="feedback-field-comment" label="Comment" error={errors.comment}>
            <Input type="text" {...ctl("comment")} value={d.comment} onChange={(e) => update({ comment: e.target.value })} />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="feedback-field-areas" label="Areas" error={errors.areas} hint="Ctrl/⌘-click to pick several.">
              <Select multiple {...ctl("areas")} value={d.areas} onChange={(e) => update({ areas: selected(e) })}>
                {AREAS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="feedback-field-topicIds" label="Topics" error={errors.topicIds} hint="Up to five.">
              <Select multiple {...ctl("topicIds")} value={d.topicIds} onChange={(e) => update({ topicIds: selected(e) })}>
                {(topics.data ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="feedback-field-customerEmail" label="Customer email" error={errors.customerEmail}>
              <Input type="email" {...ctl("customerEmail")} value={d.customerEmail} onChange={(e) => update({ customerEmail: e.target.value })} />
            </Field>
            <Field id="feedback-field-receivedAt" label="Received at" error={errors.receivedAt} hint="With a time zone, like 2026-11-28T18:20:00Z. Empty means now.">
              <Input type="text" {...ctl("receivedAt")} value={d.receivedAt} onChange={(e) => update({ receivedAt: e.target.value })} />
            </Field>
          </div>
          <div className="flex gap-2">
            <Button type="submit" data-testid="feedback-submit" disabled={save.isPending}>
              {id ? "Save" : "Create"}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                drafts.drop(key);
                navigate(id ? `/ui/feedback/${id}` : "/ui/feedback");
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      </Card>
    </FadeIn>
  );
}

/* ---------------- detail ---------------- */

const MOVES = [
  { action: "triage", label: "Triage" },
  { action: "close", label: "Close" },
  { action: "reopen", label: "Reopen" },
] as const;

export function FeedbackDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["feedback", id], queryFn: () => api<Feedback>(`/feedback/${id}`) });
  const topics = useTopics();
  const names = useTopicNames();
  const [alert, setAlert] = React.useState<string>();
  const [pick, setPick] = React.useState("");

  const afterChange = (f: Feedback) => {
    qc.setQueryData(["feedback", id], f);
    qc.invalidateQueries({ queryKey: ["feedback", "list"] });
    qc.invalidateQueries({ queryKey: ["topics"] });
    setAlert(undefined);
  };

  const move = useMutation({
    mutationFn: (action: string) => api<Feedback>(`/feedback/${id}/${action}`, { method: "POST" }),
    onSuccess: afterChange,
    onError: (e) => setAlert(errorText(e)),
  });

  const link = useMutation({
    mutationFn: ({ topicId, add }: { topicId: string; add: boolean }) =>
      api<Feedback>(`/feedback/${id}/topics/${topicId}`, { method: add ? "PUT" : "DELETE" }),
    onMutate: async ({ topicId, add }) => {
      await qc.cancelQueries({ queryKey: ["feedback", id] });
      const prev = qc.getQueryData<Feedback>(["feedback", id]);
      if (prev && prev.status !== "closed" && (!add || prev.topicIds.length < 5))
        qc.setQueryData<Feedback>(["feedback", id], {
          ...prev,
          topicIds: add ? [...prev.topicIds.filter((t) => t !== topicId), topicId] : prev.topicIds.filter((t) => t !== topicId),
        });
      return { prev };
    },
    onSuccess: (f) => {
      afterChange(f);
      setPick("");
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(["feedback", id], ctx.prev);
      setAlert(errorText(e));
    },
  });

  const del = useMutation({
    mutationFn: () => api<void>(`/feedback/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.removeQueries({ queryKey: ["feedback", id] });
      qc.invalidateQueries({ queryKey: ["feedback", "list"] });
      qc.invalidateQueries({ queryKey: ["topics"] });
      navigate("/ui/feedback");
    },
    onError: (e) => setAlert(errorText(e)),
  });

  if (q.isPending) return <Skeleton rows={6} />;
  if (q.error) return <Alert data-testid="feedback-alert">{errorText(q.error)}</Alert>;
  const f = q.data;
  const closed = f.status === "closed";
  const available = (topics.data ?? []).filter((t) => !f.topicIds.includes(t.id));

  return (
    <FadeIn className="space-y-6">
      <PageHeader title="Feedback">
        {MOVES.map((m) => (
          <Button
            key={m.action}
            variant="secondary"
            data-testid={`feedback-action-${m.action}`}
            disabled={move.isPending}
            onClick={() => move.mutate(m.action)}
          >
            {m.label}
          </Button>
        ))}
        <Button variant="outline" data-testid="feedback-edit" onClick={() => navigate(`/ui/feedback/${id}/edit`)}>
          Edit
        </Button>
        <DeleteDialog path="feedback" what="this feedback" pending={del.isPending} onConfirm={() => del.mutate()} />
      </PageHeader>
      {alert && <Alert data-testid="feedback-alert">{alert}</Alert>}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card className="p-6">
          <DetailList
            path="feedback"
            items={[
              ["Id", f.id],
              ["Score", show(f.score)],
              ["Comment", <span className="whitespace-pre-wrap">{f.comment}</span>],
              ["Channel", f.channel],
              ["Areas", <Chips values={f.areas} />],
              ["Topics", <Chips values={f.topicIds.map((t) => names.get(t) ?? t)} />],
              ["Customer email", show(f.customerEmail)],
              ["Received at", f.receivedAt],
              ["Sentiment", <SentimentBadge value={f.sentiment} />],
              ["Status", <StatusBadge value={f.status} />],
            ]}
          />
        </Card>
        <Card className="space-y-4 p-5">
          <h2 className="font-semibold">Tag with topics</h2>
          {closed && <p className="text-sm text-muted-foreground">Closed feedback is kept as it is. Reopen it to change its topics.</p>}
          <ul className="flex flex-wrap gap-2" aria-label="Topics on this feedback">
            {f.topicIds.length === 0 && <li className="text-sm text-muted-foreground">No topics yet.</li>}
            {f.topicIds.map((t) => (
              <li key={t}>
                <Badge tone="info" className="py-1 pl-3 pr-1">
                  {names.get(t) ?? t}
                  <button
                    type="button"
                    aria-label={`Remove topic ${names.get(t) ?? t}`}
                    disabled={closed || link.isPending}
                    onClick={() => link.mutate({ topicId: t, add: false })}
                    className="ml-1 grid h-5 w-5 cursor-pointer place-items-center rounded-full hover:bg-primary/15 disabled:opacity-40"
                  >
                    ×
                  </button>
                </Badge>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Select aria-label="Topic to add" value={pick} disabled={closed} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose a topic…</option>
              {available.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
            <Button variant="outline" disabled={!pick || closed || link.isPending} onClick={() => link.mutate({ topicId: pick, add: true })}>
              Add
            </Button>
          </div>
        </Card>
      </div>
    </FadeIn>
  );
}
