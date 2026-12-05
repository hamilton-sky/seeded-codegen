import { useEffect, useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import {
  api,
  AREAS,
  CHANNELS,
  errorText,
  Link,
  navigate,
  SENTIMENTS,
  STATUSES,
  useLocation,
  withQuery,
  type Feedback,
  type Page,
  type Topic,
} from "./lib";
import { Alert, Badge, Button, Card, ConfirmDialog, FadeIn, Field, Input, Loading, PageHeader, Pagination, Select } from "./ui";
import { useTopics } from "./topics";

const PAGE_SIZE = 20;
const th = "px-4 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap";
const td = "px-4 py-2.5 align-top";

export function SentimentBadge({ value }: { value: string }) {
  const tone = value === "promoter" ? "success" : value === "passive" ? "warning" : "danger";
  return <Badge tone={tone}>{value}</Badge>;
}

export function StatusBadge({ value }: { value: string }) {
  const tone = value === "new" ? "primary" : value === "triaged" ? "warning" : "neutral";
  return <Badge tone={tone}>{value}</Badge>;
}

function Chips({ items }: { items: string[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {items.map((i) => (
        <Badge key={i}>{i}</Badge>
      ))}
    </span>
  );
}

function topicNames(ids: string[], topics: Topic[] | undefined): string[] {
  const byId = new Map((topics ?? []).map((t) => [t.id, t.name]));
  return ids.map((id) => byId.get(id) ?? id);
}

export function FeedbackTable({ rows, hideTopics }: { rows: Feedback[]; hideTopics?: boolean }) {
  const topics = useTopics();
  return (
    <Card className="overflow-x-auto" data-testid="feedback-table">
      <table className="w-full text-sm">
        <thead className="border-b border-border bg-muted/50">
          <tr>
            <th className={th}>Comment</th>
            <th className={th}>Score</th>
            <th className={th}>Channel</th>
            <th className={th}>Areas</th>
            {hideTopics ? null : <th className={th}>Topics</th>}
            <th className={th}>Customer email</th>
            <th className={th}>Received at</th>
            <th className={th}>Sentiment</th>
            <th className={th}>Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((f) => (
            <tr key={f.id} data-testid={`feedback-row-${f.id}`} className="transition-colors hover:bg-muted/40">
              <td className={td + " max-w-xs"}>
                <Link href={`/ui/feedback/${f.id}`} className="line-clamp-2 font-medium text-primary hover:underline">
                  {f.comment}
                </Link>
              </td>
              <td className={td + " tabular-nums"}>{f.score}</td>
              <td className={td}>{f.channel}</td>
              <td className={td}>
                <Chips items={f.areas} />
              </td>
              {hideTopics ? null : (
                <td className={td}>
                  <Chips items={topicNames(f.topicIds, topics.data)} />
                </td>
              )}
              <td className={td}>{f.customerEmail ?? ""}</td>
              <td className={td + " whitespace-nowrap tabular-nums"}>
                <time dateTime={f.receivedAt}>{f.receivedAt}</time>
              </td>
              <td className={td}>
                <SentimentBadge value={f.sentiment} />
              </td>
              <td className={td}>
                <StatusBadge value={f.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/* ---------------- List ---------------- */

interface Filters {
  q: string;
  channel: string;
  areas: string[];
  topicIds: string;
  status: string;
  sentiment: string;
  scoreMin: string;
  scoreMax: string;
  receivedMin: string;
  receivedMax: string;
}

const emptyFilters: Filters = {
  q: "",
  channel: "",
  areas: [],
  topicIds: "",
  status: "",
  sentiment: "",
  scoreMin: "",
  scoreMax: "",
  receivedMin: "",
  receivedMax: "",
};

function filtersFrom(sp: URLSearchParams): Filters {
  return {
    q: sp.get("q") ?? "",
    channel: sp.get("channel") ?? "",
    areas: sp.getAll("areas"),
    topicIds: sp.get("topicIds") ?? "",
    status: sp.get("status") ?? "",
    sentiment: sp.get("sentiment") ?? "",
    scoreMin: sp.get("score.gte") ?? "",
    scoreMax: sp.get("score.lte") ?? "",
    receivedMin: sp.get("receivedAt.gte") ?? "",
    receivedMax: sp.get("receivedAt.lt") ?? "",
  };
}

function filterParams(f: Filters): Record<string, string | string[]> {
  return {
    q: f.q.trim(),
    channel: f.channel.trim(),
    areas: f.areas,
    topicIds: f.topicIds.trim(),
    status: f.status.trim(),
    sentiment: f.sentiment.trim(),
    "score.gte": f.scoreMin.trim(),
    "score.lte": f.scoreMax.trim(),
    "receivedAt.gte": f.receivedMin.trim(),
    "receivedAt.lt": f.receivedMax.trim(),
  };
}

const useFilterDraft = create<{ draft: Filters; set: (patch: Partial<Filters>) => void; reset: (f: Filters) => void }>(
  (set) => ({
    draft: emptyFilters,
    set: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),
    reset: (draft) => set({ draft }),
  }),
);

function TextFilter({
  field,
  labelText,
  value,
  onChange,
  list,
  placeholder,
  testId,
}: {
  field: string;
  labelText: string;
  value: string;
  onChange: (v: string) => void;
  list?: string;
  placeholder?: string;
  testId?: string;
}) {
  const id = testId ?? `feedback-filter-${field}`;
  return (
    <Field id={id} label={labelText}>
      <Input
        id={id}
        data-testid={id}
        type="text"
        list={list}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

export function FeedbackList() {
  const { search } = useLocation();
  const searchKey = search.toString();
  const applied = filtersFrom(search);
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const { draft, set, reset } = useFilterDraft();
  const topics = useTopics();

  useEffect(() => {
    reset(filtersFrom(new URLSearchParams(searchKey)));
  }, [searchKey, reset]);

  const params = filterParams(applied);
  const q = useQuery({
    queryKey: ["feedback-list", params, page],
    queryFn: () =>
      api<Page<Feedback>>(
        "GET",
        withQuery("/feedback", { ...params, limit: String(PAGE_SIZE), offset: String((page - 1) * PAGE_SIZE) }),
      ),
    placeholderData: keepPreviousData,
  });

  const hasFilters = Object.values(params).some((v) => (Array.isArray(v) ? v.length > 0 : v !== ""));
  const go = (f: Filters, p = 1) =>
    navigate(withQuery("/ui/feedback", { ...filterParams(f), page: p > 1 ? String(p) : undefined }));
  const apply = (e: FormEvent) => {
    e.preventDefault();
    go(draft);
  };
  const clear = () => {
    reset(emptyFilters);
    navigate("/ui/feedback");
  };
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;

  return (
    <>
      <PageHeader title="Feedback">
        <Link href="/ui/feedback/new" tabIndex={-1}>
          <Button data-testid="feedback-new">New</Button>
        </Link>
      </PageHeader>

      <Card className="mb-6 p-5">
        <form role="search" onSubmit={apply} className="space-y-4">
          <Field id="feedback-search" label="Search">
            <Input
              id="feedback-search"
              data-testid="feedback-search"
              type="search"
              placeholder="Words in what customers said, or their email"
              value={draft.q}
              onChange={(e) => set({ q: e.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <TextFilter field="channel" labelText="Channel" list="dl-channels" value={draft.channel} onChange={(v) => set({ channel: v })} />
            <TextFilter field="status" labelText="Status" list="dl-statuses" value={draft.status} onChange={(v) => set({ status: v })} />
            <TextFilter
              field="sentiment"
              labelText="Sentiment"
              list="dl-sentiments"
              value={draft.sentiment}
              onChange={(v) => set({ sentiment: v })}
            />
            <TextFilter
              field="topicIds"
              labelText="Topics"
              list="dl-topics"
              placeholder="Topic id"
              value={draft.topicIds}
              onChange={(v) => set({ topicIds: v })}
            />
            <TextFilter field="score" testId="feedback-filter-score-min" labelText="Score from" value={draft.scoreMin} onChange={(v) => set({ scoreMin: v })} />
            <TextFilter field="score" testId="feedback-filter-score-max" labelText="Score to" value={draft.scoreMax} onChange={(v) => set({ scoreMax: v })} />
            <TextFilter
              field="receivedAt"
              testId="feedback-filter-receivedAt-min"
              labelText="Received at from"
              placeholder="2026-11-01T00:00:00Z"
              value={draft.receivedMin}
              onChange={(v) => set({ receivedMin: v })}
            />
            <TextFilter
              field="receivedAt"
              testId="feedback-filter-receivedAt-max"
              labelText="Received at to"
              placeholder="2026-12-01T00:00:00Z"
              value={draft.receivedMax}
              onChange={(v) => set({ receivedMax: v })}
            />
            <div className="sm:col-span-2">
              <Field id="feedback-filter-areas" label="Areas" hint="Feedback that touches every area picked">
                <Select
                  id="feedback-filter-areas"
                  data-testid="feedback-filter-areas"
                  multiple
                  size={5}
                  value={draft.areas}
                  onChange={(e) => set({ areas: Array.from(e.target.selectedOptions, (o) => o.value) })}
                >
                  {AREAS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </div>
          <datalist id="dl-channels">{CHANNELS.map((c) => <option key={c} value={c} />)}</datalist>
          <datalist id="dl-statuses">{STATUSES.map((c) => <option key={c} value={c} />)}</datalist>
          <datalist id="dl-sentiments">{SENTIMENTS.map((c) => <option key={c} value={c} />)}</datalist>
          <datalist id="dl-topics">
            {(topics.data ?? []).map((t) => (
              <option key={t.id} value={t.id} label={t.name} />
            ))}
          </datalist>
          <div className="flex gap-2">
            <Button type="submit">Apply</Button>
            <Button variant="outline" data-testid="feedback-clear-filters" onClick={clear}>
              Clear
            </Button>
          </div>
        </form>
      </Card>

      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <Alert data-testid="feedback-alert">{errorText(q.error)}</Alert>
      ) : q.data.items.length === 0 ? (
        <Card data-testid="feedback-empty" className="p-10 text-center text-muted-foreground">
          {hasFilters || page > 1 ? (
            <div className="space-y-3">
              <p>No feedback matches these filters.</p>
              <Button variant="outline" onClick={clear}>
                Clear filters
              </Button>
            </div>
          ) : (
            <p>No feedback yet.</p>
          )}
        </Card>
      ) : (
        <FadeIn>
          <p className="mb-2 text-sm text-muted-foreground">{q.data.total} pieces of feedback, newest first</p>
          <FeedbackTable rows={q.data.items} />
          <Pagination testId="feedback-pagination" page={page} pages={pages} onPage={(p) => go(applied, p)} />
        </FadeIn>
      )}
    </>
  );
}

/* ---------------- Detail ---------------- */

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

export function FeedbackDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const key = ["feedback", id];
  const q = useQuery({ queryKey: key, queryFn: () => api<Feedback>("GET", `/feedback/${id}`) });
  const topics = useTopics();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string>();
  const [pick, setPick] = useState("");

  const refreshOthers = () =>
    qc.invalidateQueries({ predicate: (qq) => !(qq.queryKey[0] === "feedback" && qq.queryKey[1] === id) });

  const move = useMutation({
    mutationFn: (m: string) => api<Feedback>("POST", `/feedback/${id}/${m}`),
    onMutate: () => setError(undefined),
    onSuccess: async (row) => {
      qc.setQueryData(key, row);
      await refreshOthers();
    },
    onError: (e) => setError(errorText(e)),
  });

  const link = useMutation({
    mutationFn: ({ topicId, add }: { topicId: string; add: boolean }) =>
      api<Feedback>(add ? "PUT" : "DELETE", `/feedback/${id}/topics/${topicId}`),
    onMutate: async ({ topicId, add }) => {
      setError(undefined);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Feedback>(key);
      if (prev) {
        const ids = add
          ? prev.topicIds.includes(topicId) || prev.topicIds.length >= 5
            ? prev.topicIds
            : [...prev.topicIds, topicId]
          : prev.topicIds.filter((t) => t !== topicId);
        qc.setQueryData<Feedback>(key, { ...prev, topicIds: ids });
      }
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev);
      setError(errorText(e));
    },
    onSuccess: async (row) => {
      qc.setQueryData(key, row);
      setPick("");
      await refreshOthers();
    },
  });

  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/feedback/${id}`),
    onMutate: () => setError(undefined),
    onSuccess: async () => {
      setConfirm(false);
      qc.removeQueries({ queryKey: key });
      await qc.invalidateQueries();
      navigate("/ui/feedback");
    },
    onError: (e) => {
      setConfirm(false);
      setError(errorText(e));
    },
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <Alert data-testid="feedback-alert">{errorText(q.error)}</Alert>;
  const f = q.data;
  const closed = f.status === "closed";
  const available = (topics.data ?? []).filter((t) => !f.topicIds.includes(t.id));

  return (
    <FadeIn>
      <PageHeader title="Feedback">
        <Button
          variant="secondary"
          data-testid="feedback-action-triage"
          disabled={move.isPending}
          onClick={() => move.mutate("triage")}
        >
          Triage
        </Button>
        <Button
          variant="secondary"
          data-testid="feedback-action-close"
          disabled={move.isPending}
          onClick={() => move.mutate("close")}
        >
          Close
        </Button>
        <Button
          variant="secondary"
          data-testid="feedback-action-reopen"
          disabled={move.isPending}
          onClick={() => move.mutate("reopen")}
        >
          Reopen
        </Button>
        <Link href={`/ui/feedback/${id}/edit`} tabIndex={-1}>
          <Button variant="outline" data-testid="feedback-edit">
            Edit
          </Button>
        </Link>
        <Button variant="destructive" data-testid="feedback-delete" onClick={() => setConfirm(true)}>
          Delete
        </Button>
      </PageHeader>

      {error ? (
        <Alert data-testid="feedback-alert" className="mb-4">
          {error}
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card className="p-5">
          <dl data-testid="feedback-detail" className="grid grid-cols-[9rem_1fr] gap-x-4 gap-y-3 text-sm">
            <Row label="Id">
              <span className="font-mono text-xs">{f.id}</span>
            </Row>
            <Row label="Score">{f.score}</Row>
            <Row label="Comment">{f.comment}</Row>
            <Row label="Channel">{f.channel}</Row>
            <Row label="Areas">
              <Chips items={f.areas} />
            </Row>
            <Row label="Topics">
              <Chips items={topicNames(f.topicIds, topics.data)} />
            </Row>
            <Row label="Customer email">{f.customerEmail ?? ""}</Row>
            <Row label="Received at">
              <time dateTime={f.receivedAt}>{f.receivedAt}</time>
            </Row>
            <Row label="Sentiment">
              <SentimentBadge value={f.sentiment} />
            </Row>
            <Row label="Status">
              <StatusBadge value={f.status} />
            </Row>
          </dl>
        </Card>

        <Card className="h-fit space-y-4 p-5">
          <h2 className="font-semibold">Topics</h2>
          {f.topicIds.length === 0 ? (
            <p className="text-sm text-muted-foreground">No topics yet. Give it one before triaging.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {f.topicIds.map((tid) => (
                <li key={tid}>
                  <Badge tone="primary" className="py-1 pr-1">
                    {topicNames([tid], topics.data)[0]}
                    {closed ? null : (
                      <button
                        type="button"
                        aria-label={`Remove topic ${topicNames([tid], topics.data)[0]}`}
                        className="ml-1 rounded-full px-1.5 hover:bg-background/60"
                        onClick={() => link.mutate({ topicId: tid, add: false })}
                      >
                        ×
                      </button>
                    )}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
          {closed ? (
            <p className="text-xs text-muted-foreground">Closed feedback is kept as it is. Reopen it to change it.</p>
          ) : (
            <div className="flex gap-2">
              <Select
                aria-label="Topic to add"
                value={pick}
                onChange={(e) => setPick(e.target.value)}
                disabled={f.topicIds.length >= 5}
              >
                <option value="">{f.topicIds.length >= 5 ? "Five topics at most" : "Pick a topic…"}</option>
                {available.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
              <Button
                variant="outline"
                disabled={!pick || link.isPending}
                onClick={() => link.mutate({ topicId: pick, add: true })}
              >
                Add
              </Button>
            </div>
          )}
          <Link href="/ui/topics/new" className="block text-xs text-primary hover:underline">
            Make up a new topic
          </Link>
        </Card>
      </div>

      <ConfirmDialog
        open={confirm}
        title="Delete this feedback?"
        message="Only new feedback can be deleted. This cannot be undone."
        confirmTestId="feedback-confirm-delete"
        busy={del.isPending}
        onConfirm={() => del.mutate()}
        onCancel={() => setConfirm(false)}
      />
    </FadeIn>
  );
}

/* ---------------- Form ---------------- */

interface Draft {
  score: string;
  comment: string;
  channel: string;
  areas: string[];
  topicIds: string[];
  customerEmail: string;
  receivedAt: string;
}

const blankDraft: Draft = {
  score: "",
  comment: "",
  channel: "",
  areas: [],
  topicIds: [],
  customerEmail: "",
  receivedAt: "",
};

const useNewDraft = create<{ draft: Draft; set: (p: Partial<Draft>) => void; clear: () => void }>((set) => ({
  draft: blankDraft,
  set: (p) => set((s) => ({ draft: { ...s.draft, ...p } })),
  clear: () => set({ draft: blankDraft }),
}));

type Errors = Partial<Record<keyof Draft, string>>;

function validate(d: Draft): Errors {
  const e: Errors = {};
  const s = d.score.trim();
  if (!/^\d+$/.test(s) || Number(s) > 10) e.score = "Score must be a whole number from 0 to 10";
  if (!d.comment.trim()) e.comment = "Say what the customer said";
  else if (d.comment.length > 5000) e.comment = "Comment must be at most 5000 characters";
  if (!d.channel) e.channel = "Pick where it came from";
  if (d.topicIds.length > 5) e.topicIds = "At most five topics";
  const em = d.customerEmail.trim();
  if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) e.customerEmail = "Enter an email address";
  const r = d.receivedAt.trim();
  if (r) {
    const t = Date.parse(r);
    if (!/T\d{2}:\d{2}/.test(r) || !/(Z|[+-]\d{2}:?\d{2})$/i.test(r) || Number.isNaN(t))
      e.receivedAt = "Use a date and time with a zone, like 2026-11-28T18:20:00Z";
    else if (t > Date.now() + 5000) e.receivedAt = "Received at cannot be in the future";
  }
  return e;
}

export function FeedbackForm({ id }: { id?: string }) {
  const q = useQuery({
    queryKey: ["feedback", id],
    queryFn: () => api<Feedback>("GET", `/feedback/${id}`),
    enabled: id !== undefined,
  });
  if (id !== undefined) {
    if (q.isPending) return <Loading />;
    if (q.isError) return <Alert data-testid="feedback-alert">{errorText(q.error)}</Alert>;
  }
  return <FeedbackFormInner key={id ?? "new"} id={id} row={q.data} />;
}

function FeedbackFormInner({ id, row }: { id?: string; row?: Feedback }) {
  const qc = useQueryClient();
  const topics = useTopics();
  const store = useNewDraft();
  const [local, setLocal] = useState<Draft>(() =>
    row
      ? {
          score: String(row.score),
          comment: row.comment,
          channel: row.channel,
          areas: row.areas,
          topicIds: row.topicIds,
          customerEmail: row.customerEmail ?? "",
          receivedAt: row.receivedAt,
        }
      : blankDraft,
  );
  const d = id ? local : store.draft;
  const set = (p: Partial<Draft>) => (id ? setLocal((s) => ({ ...s, ...p })) : store.set(p));
  const [errors, setErrors] = useState<Errors>({});

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      id ? api<Feedback>("PATCH", `/feedback/${id}`, body) : api<Feedback>("POST", "/feedback", body),
    onSuccess: async (saved) => {
      if (!id) store.clear();
      qc.setQueryData(["feedback", saved.id], saved);
      await qc.invalidateQueries({
        predicate: (qq) => !(qq.queryKey[0] === "feedback" && qq.queryKey[1] === saved.id),
      });
      navigate(`/ui/feedback/${saved.id}`);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errs = validate(d);
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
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

  const ctl = (field: keyof Draft) => ({
    id: `feedback-field-${field}`,
    "data-testid": `feedback-field-${field}`,
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby": errors[field] ? `feedback-field-${field}-error` : undefined,
  });

  return (
    <FadeIn>
      <PageHeader title={id ? "Edit feedback" : "New feedback"} />
      <Card className="max-w-2xl p-6">
        <form onSubmit={submit} noValidate className="space-y-5">
          {save.isError ? <Alert data-testid="feedback-form-error">{errorText(save.error)}</Alert> : null}
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="feedback-field-score" label="Score" error={errors.score} hint="0 to 10">
              <Input type="text" inputMode="numeric" value={d.score} onChange={(e) => set({ score: e.target.value })} {...ctl("score")} />
            </Field>
            <Field id="feedback-field-channel" label="Channel" error={errors.channel}>
              <Select value={d.channel} onChange={(e) => set({ channel: e.target.value })} {...ctl("channel")}>
                <option value=""></option>
                {CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field id="feedback-field-comment" label="Comment" error={errors.comment} hint="What the customer said">
            <Input type="text" value={d.comment} maxLength={5000} onChange={(e) => set({ comment: e.target.value })} {...ctl("comment")} />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="feedback-field-areas" label="Areas" error={errors.areas} hint="Ctrl/⌘-click to pick several">
              <Select
                multiple
                size={5}
                value={d.areas}
                onChange={(e) => set({ areas: Array.from(e.target.selectedOptions, (o) => o.value) })}
                {...ctl("areas")}
              >
                {AREAS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="feedback-field-topicIds" label="Topics" error={errors.topicIds} hint="Up to five">
              <Select
                multiple
                size={5}
                value={d.topicIds}
                onChange={(e) => set({ topicIds: Array.from(e.target.selectedOptions, (o) => o.value) })}
                {...ctl("topicIds")}
              >
                {(topics.data ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="feedback-field-customerEmail" label="Customer email" error={errors.customerEmail}>
              <Input type="email" value={d.customerEmail} onChange={(e) => set({ customerEmail: e.target.value })} {...ctl("customerEmail")} />
            </Field>
            <Field
              id="feedback-field-receivedAt"
              label="Received at"
              error={errors.receivedAt}
              hint="Like 2026-11-28T18:20:00Z; empty means now"
            >
              <Input type="text" value={d.receivedAt} onChange={(e) => set({ receivedAt: e.target.value })} {...ctl("receivedAt")} />
            </Field>
          </div>
          <div className="flex gap-2">
            <Button type="submit" data-testid="feedback-submit" disabled={save.isPending}>
              {id ? "Save" : "Create"}
            </Button>
            <Link href={id ? `/ui/feedback/${id}` : "/ui/feedback"} tabIndex={-1}>
              <Button variant="ghost">Cancel</Button>
            </Link>
          </div>
        </form>
      </Card>
    </FadeIn>
  );
}
