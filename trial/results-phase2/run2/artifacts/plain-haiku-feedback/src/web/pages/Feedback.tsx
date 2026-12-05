import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Loading,
  PageHeader,
  Select,
  SentimentBadge,
  StatusBadge,
} from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { formatWhen } from "../lib/format";
import { Link, navigate, useLocation } from "../lib/router";
import { invalidateAll, useFeedbackList, useFeedbackOne, useTopics } from "../lib/queries";
import { EMPTY_DRAFT, useFeedbackDraft, type FeedbackDraft } from "../lib/stores";
import {
  AREAS,
  CHANNELS,
  SENTIMENTS,
  STATUSES,
  type Feedback,
  type Topic,
} from "../lib/types";

const PAGE_SIZE = 20;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ZONE = /(Z|[+-]\d{2}:?\d{2})$/i;

function pageOf(params: URLSearchParams): number {
  const n = Number(params.get("page") ?? "1");
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

function draftFromParams(params: URLSearchParams): FeedbackDraft {
  return {
    q: params.get("q") ?? "",
    channel: params.get("channel") ?? "",
    areas: params.getAll("areas"),
    topicId: params.get("topicId") ?? "",
    status: params.get("status") ?? "",
    sentiment: params.get("sentiment") ?? "",
    scoreMin: params.get("scoreMin") ?? "",
    scoreMax: params.get("scoreMax") ?? "",
    receivedMin: params.get("receivedMin") ?? "",
    receivedMax: params.get("receivedMax") ?? "",
  };
}

function paramsFromDraft(d: FeedbackDraft): URLSearchParams {
  const params = new URLSearchParams();
  const put = (key: string, value: string) => {
    if (value.trim() !== "") params.set(key, value.trim());
  };
  put("q", d.q);
  put("channel", d.channel);
  put("topicId", d.topicId);
  put("status", d.status);
  put("sentiment", d.sentiment);
  put("scoreMin", d.scoreMin);
  put("scoreMax", d.scoreMax);
  put("receivedMin", d.receivedMin);
  put("receivedMax", d.receivedMax);
  for (const area of d.areas) params.append("areas", area);
  return params;
}

/** Turns the page's URL filters into the API's query string. */
function apiQuery(params: URLSearchParams): string {
  const out = new URLSearchParams();
  const pairs: [string, string][] = [
    ["q", "q"],
    ["channel", "channel"],
    ["topicId", "topicIds"],
    ["status", "status"],
    ["sentiment", "sentiment"],
    ["scoreMin", "score.gte"],
    ["scoreMax", "score.lte"],
    ["receivedMin", "receivedAt.gte"],
    ["receivedMax", "receivedAt.lt"],
  ];
  for (const [from, to] of pairs) {
    const value = (params.get(from) ?? "").trim();
    if (value !== "") out.set(to, value);
  }
  for (const area of params.getAll("areas")) out.append("areas", area);
  out.set("limit", String(PAGE_SIZE));
  out.set("offset", String((pageOf(params) - 1) * PAGE_SIZE));
  return out.toString();
}

function topicNames(topics: Topic[] | undefined): Record<string, string> {
  return Object.fromEntries((topics ?? []).map((t) => [t.id, t.name]));
}

function TopicList({ ids, names }: { ids: string[]; names: Record<string, string> }) {
  return <>{ids.map((id) => names[id] ?? id).join(", ")}</>;
}

export function FeedbackPage() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const page = pageOf(params);
  const list = useFeedbackList(apiQuery(params));
  const topics = useTopics();
  const names = topicNames(topics.data);

  const draft = useFeedbackDraft((state) => state.draft);
  const setField = useFeedbackDraft((state) => state.setField);
  const reset = useFeedbackDraft((state) => state.reset);

  useEffect(() => {
    reset(draftFromParams(new URLSearchParams(search)));
  }, [search, reset]);

  const apply = (event: FormEvent) => {
    event.preventDefault();
    const next = paramsFromDraft(draft).toString();
    navigate(next === "" ? "/ui/feedback" : `/ui/feedback?${next}`);
  };

  const clear = () => {
    reset(EMPTY_DRAFT);
    navigate("/ui/feedback");
  };

  const goToPage = (n: number) => {
    const next = new URLSearchParams(search);
    next.set("page", String(n));
    navigate(`/ui/feedback?${next.toString()}`);
  };

  const total = list.data?.total ?? 0;
  const items = list.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Feedback"
        description="Every answer customers have given us, newest first."
        actions={
          <Button data-testid="feedback-new" onClick={() => navigate("/ui/feedback/new")}>
            New
          </Button>
        }
      />

      <form
        role="search"
        onSubmit={apply}
        className="grid gap-4 rounded-xl border border-line bg-surface p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="sm:col-span-2">
          <Field id="feedback-search" label="Search">
            <Input
              id="feedback-search"
              data-testid="feedback-search"
              type="search"
              name="q"
              placeholder="Words in the comment or email"
              value={draft.q}
              onChange={(e) => setField("q", e.target.value)}
            />
          </Field>
        </div>
        <Field id="feedback-filter-channel" label="Channel">
          <Select
            id="feedback-filter-channel"
            data-testid="feedback-filter-channel"
            value={draft.channel}
            onChange={(e) => setField("channel", e.target.value)}
          >
            <option value="">Any</option>
            {CHANNELS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="feedback-filter-status" label="Status">
          <Select
            id="feedback-filter-status"
            data-testid="feedback-filter-status"
            value={draft.status}
            onChange={(e) => setField("status", e.target.value)}
          >
            <option value="">Any</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="feedback-filter-sentiment" label="Sentiment">
          <Select
            id="feedback-filter-sentiment"
            data-testid="feedback-filter-sentiment"
            value={draft.sentiment}
            onChange={(e) => setField("sentiment", e.target.value)}
          >
            <option value="">Any</option>
            {SENTIMENTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="feedback-filter-topicIds" label="Topic">
          <Select
            id="feedback-filter-topicIds"
            data-testid="feedback-filter-topicIds"
            value={draft.topicId}
            onChange={(e) => setField("topicId", e.target.value)}
          >
            <option value="">Any</option>
            {(topics.data ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="feedback-filter-areas" label="Areas">
          <Select
            id="feedback-filter-areas"
            data-testid="feedback-filter-areas"
            multiple
            value={draft.areas}
            onChange={(e) => setField("areas", Array.from(e.target.selectedOptions, (o) => o.value))}
          >
            {AREAS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="feedback-filter-score-min" label="Score from">
          <Input
            id="feedback-filter-score-min"
            data-testid="feedback-filter-score-min"
            inputMode="numeric"
            value={draft.scoreMin}
            onChange={(e) => setField("scoreMin", e.target.value)}
          />
        </Field>
        <Field id="feedback-filter-score-max" label="Score to">
          <Input
            id="feedback-filter-score-max"
            data-testid="feedback-filter-score-max"
            inputMode="numeric"
            value={draft.scoreMax}
            onChange={(e) => setField("scoreMax", e.target.value)}
          />
        </Field>
        <Field id="feedback-filter-receivedAt-min" label="Received at from">
          <Input
            id="feedback-filter-receivedAt-min"
            data-testid="feedback-filter-receivedAt-min"
            placeholder="2026-11-01T00:00:00Z"
            value={draft.receivedMin}
            onChange={(e) => setField("receivedMin", e.target.value)}
          />
        </Field>
        <Field id="feedback-filter-receivedAt-max" label="Received at to">
          <Input
            id="feedback-filter-receivedAt-max"
            data-testid="feedback-filter-receivedAt-max"
            placeholder="2026-12-01T00:00:00Z"
            value={draft.receivedMax}
            onChange={(e) => setField("receivedMax", e.target.value)}
          />
        </Field>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="submit">Apply</Button>
          <Button variant="outline" data-testid="feedback-clear-filters" onClick={clear}>
            Clear
          </Button>
        </div>
      </form>

      <section aria-busy={list.isPending || list.isFetching} className="space-y-4">
        {list.isPending && <Loading />}
        {list.error && <Alert data-testid="feedback-alert">{errorMessage(list.error)}</Alert>}
        {list.data && items.length === 0 && (
          <EmptyState data-testid="feedback-empty">
            <p>No feedback matches these filters.</p>
            <Button variant="outline" size="sm" onClick={clear}>
              Clear filters
            </Button>
          </EmptyState>
        )}
        {list.data && items.length > 0 && (
          <>
            <p className="text-sm text-muted">{total} in total</p>
            <Card className="overflow-x-auto p-0">
              <table data-testid="feedback-table" className="w-full text-left text-sm">
                <thead className="border-b border-line text-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Received at</th>
                    <th className="px-4 py-3 font-medium">Score</th>
                    <th className="px-4 py-3 font-medium">Sentiment</th>
                    <th className="px-4 py-3 font-medium">Channel</th>
                    <th className="px-4 py-3 font-medium">Areas</th>
                    <th className="px-4 py-3 font-medium">Topic</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Customer email</th>
                    <th className="px-4 py-3 font-medium">Comment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {items.map((f) => (
                    <tr key={f.id} data-testid={`feedback-row-${f.id}`} className="hover:bg-accent/50">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Link to={`/ui/feedback/${f.id}`} className="font-medium text-primary hover:underline">
                          {formatWhen(f.receivedAt)}
                        </Link>
                      </td>
                      <td className="px-4 py-3 tabular-nums">{f.score}</td>
                      <td className="px-4 py-3">
                        <SentimentBadge value={f.sentiment} />
                      </td>
                      <td className="px-4 py-3">{f.channel}</td>
                      <td className="px-4 py-3">{f.areas.join(", ")}</td>
                      <td className="px-4 py-3">
                        <TopicList ids={f.topicIds} names={names} />
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge value={f.status} />
                      </td>
                      <td className="px-4 py-3">{f.customerEmail ?? ""}</td>
                      <td className="max-w-xs truncate px-4 py-3">{f.comment}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </>
        )}
        {list.data && (
          <div data-testid="feedback-pagination" className="flex items-center justify-between gap-3">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
              Previous
            </Button>
            <span className="pf-pagination-status text-sm text-muted">Page {page}</span>
            <Button
              variant="outline"
              size="sm"
              disabled={page * PAGE_SIZE >= total}
              onClick={() => goToPage(page + 1)}
            >
              Next
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}

export function FeedbackFormPage({ id }: { id?: string }) {
  const existing = useFeedbackOne(id);
  if (id === undefined) return <FeedbackForm />;
  if (existing.isPending) return <Loading />;
  if (existing.error) return <Alert data-testid="feedback-alert">{errorMessage(existing.error)}</Alert>;
  if (!existing.data) return null;
  return <FeedbackForm key={existing.data.id} feedback={existing.data} />;
}

interface Values {
  score: string;
  comment: string;
  channel: string;
  areas: string[];
  topicIds: string[];
  email: string;
  receivedAt: string;
}

function validate(v: Values): Record<string, string> {
  const errors: Record<string, string> = {};
  const score = v.score.trim();
  if (!/^\d+$/.test(score) || Number(score) > 10) {
    errors.score = "Score must be a whole number from 0 to 10.";
  }
  if (v.comment.trim().length < 1 || v.comment.length > 5000) {
    errors.comment = "Comment must be 1 to 5000 characters.";
  }
  if (!(CHANNELS as readonly string[]).includes(v.channel)) {
    errors.channel = "Choose how the feedback came in.";
  }
  if (v.topicIds.length > 5) errors.topicIds = "A piece of feedback has at most five topics.";
  if (v.email.trim() !== "" && !EMAIL.test(v.email.trim())) {
    errors.customerEmail = "Enter an email address, or leave it empty.";
  }
  const when = v.receivedAt.trim();
  if (when !== "" && !(ZONE.test(when) && !Number.isNaN(Date.parse(when)))) {
    errors.receivedAt = "Use a date and time with a zone, like 2026-11-28T18:20:00Z.";
  }
  return errors;
}

function FeedbackForm({ feedback }: { feedback?: Feedback }) {
  const qc = useQueryClient();
  const topics = useTopics();
  const [values, setValues] = useState<Values>({
    score: feedback ? String(feedback.score) : "",
    comment: feedback?.comment ?? "",
    channel: feedback?.channel ?? "",
    areas: feedback?.areas ?? [],
    topicIds: feedback?.topicIds ?? [],
    email: feedback?.customerEmail ?? "",
    receivedAt: feedback?.receivedAt ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | undefined>(undefined);

  const set = <K extends keyof Values>(key: K, value: Values[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }) as Values);

  const save = useMutation({
    mutationFn: (body: object) =>
      feedback
        ? api<Feedback>("PATCH", `/feedback/${feedback.id}`, body)
        : api<Feedback>("POST", "/feedback", body),
    onSuccess: (saved) => {
      qc.setQueryData(["feedback", "one", saved.id], saved);
      invalidateAll(qc);
      navigate(`/ui/feedback/${saved.id}`);
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = validate(values);
    setErrors(found);
    setFormError(undefined);
    if (Object.keys(found).length > 0) return;
    const when = values.receivedAt.trim();
    save.mutate({
      score: Number(values.score.trim()),
      comment: values.comment,
      channel: values.channel,
      areas: values.areas,
      topicIds: values.topicIds,
      customerEmail: values.email.trim() === "" ? null : values.email.trim(),
      receivedAt: when === "" ? null : when,
    });
  };

  const describe = (key: string) => (errors[key] ? { "aria-invalid": "true" as const, "aria-describedby": `feedback-field-${key}-error` } : {});

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title={feedback ? "Edit feedback" : "New feedback"} />
      <form onSubmit={submit} noValidate className="space-y-5">
        {formError && <Alert data-testid="feedback-form-error">{formError}</Alert>}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="feedback-field-score" label="Score" error={errors.score} hint="0 to 10">
            <Input
              id="feedback-field-score"
              data-testid="feedback-field-score"
              inputMode="numeric"
              value={values.score}
              onChange={(e) => set("score", e.target.value)}
              {...describe("score")}
            />
          </Field>
          <Field id="feedback-field-channel" label="Channel" error={errors.channel}>
            <Select
              id="feedback-field-channel"
              data-testid="feedback-field-channel"
              value={values.channel}
              onChange={(e) => set("channel", e.target.value)}
              {...describe("channel")}
            >
              <option value="" />
              {CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field id="feedback-field-comment" label="Comment" error={errors.comment}>
          <Input
            id="feedback-field-comment"
            data-testid="feedback-field-comment"
            type="text"
            value={values.comment}
            onChange={(e) => set("comment", e.target.value)}
            {...describe("comment")}
          />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="feedback-field-areas" label="Areas" error={errors.areas}>
            <Select
              id="feedback-field-areas"
              data-testid="feedback-field-areas"
              multiple
              value={values.areas}
              onChange={(e) => set("areas", Array.from(e.target.selectedOptions, (o) => o.value))}
            >
              {AREAS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="feedback-field-topicIds" label="Topic" error={errors.topicIds} hint="Hold Ctrl or Cmd to pick several.">
            <Select
              id="feedback-field-topicIds"
              data-testid="feedback-field-topicIds"
              multiple
              value={values.topicIds}
              onChange={(e) => set("topicIds", Array.from(e.target.selectedOptions, (o) => o.value))}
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
            <Input
              id="feedback-field-customerEmail"
              data-testid="feedback-field-customerEmail"
              type="email"
              value={values.email}
              onChange={(e) => set("email", e.target.value)}
              {...describe("customerEmail")}
            />
          </Field>
          <Field
            id="feedback-field-receivedAt"
            label="Received at"
            error={errors.receivedAt}
            hint="With a zone, like 2026-11-28T18:20:00Z. Empty means now."
          >
            <Input
              id="feedback-field-receivedAt"
              data-testid="feedback-field-receivedAt"
              placeholder="2026-11-28T18:20:00Z"
              value={values.receivedAt}
              onChange={(e) => set("receivedAt", e.target.value)}
              {...describe("receivedAt")}
            />
          </Field>
        </div>
        <Button type="submit" data-testid="feedback-submit" disabled={save.isPending}>
          {feedback ? "Save" : "Create"}
        </Button>
      </form>
    </div>
  );
}

const ACTIONS = [
  { name: "triage", label: "Triage" },
  { name: "close", label: "Close" },
  { name: "reopen", label: "Reopen" },
] as const;

export function FeedbackDetailPage({ id }: { id: string }) {
  const qc = useQueryClient();
  const fb = useFeedbackOne(id);
  const topics = useTopics();
  const names = topicNames(topics.data);
  const [confirming, setConfirming] = useState(false);
  const [alertMessage, setAlertMessage] = useState<string | undefined>(undefined);

  const onChanged = (saved: Feedback) => {
    setAlertMessage(undefined);
    qc.setQueryData(["feedback", "one", saved.id], saved);
    invalidateAll(qc);
  };
  const onRefused = (err: unknown) => setAlertMessage(errorMessage(err));

  const move = useMutation({
    mutationFn: (action: string) => api<Feedback>("POST", `/feedback/${id}/${action}`),
    onSuccess: onChanged,
    onError: onRefused,
  });
  const addTopic = useMutation({
    mutationFn: (topicId: string) => api<Feedback>("PUT", `/feedback/${id}/topics/${topicId}`),
    onSuccess: onChanged,
    onError: onRefused,
  });
  const removeTopic = useMutation({
    mutationFn: (topicId: string) => api<Feedback>("DELETE", `/feedback/${id}/topics/${topicId}`),
    onSuccess: onChanged,
    onError: onRefused,
  });
  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/feedback/${id}`),
    onSuccess: () => {
      invalidateAll(qc);
      navigate("/ui/feedback");
    },
    onError: (err) => {
      setConfirming(false);
      onRefused(err);
    },
  });

  if (fb.isPending) return <Loading />;
  if (fb.error) return <Alert data-testid="feedback-alert">{errorMessage(fb.error)}</Alert>;
  const f = fb.data;
  if (!f) return null;

  const addable = (topics.data ?? []).filter((t) => !f.topicIds.includes(t.id));

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Feedback from ${formatWhen(f.receivedAt)}`}
        actions={
          <>
            <Button variant="outline" data-testid="feedback-edit" onClick={() => navigate(`/ui/feedback/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="danger" data-testid="feedback-delete" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        }
      />
      {alertMessage && <Alert data-testid="feedback-alert">{alertMessage}</Alert>}

      <Card className="space-y-5">
        <div className="flex flex-wrap gap-2">
          <SentimentBadge value={f.sentiment} />
          <StatusBadge value={f.status} />
        </div>
        <dl data-testid="feedback-detail" className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
          <dt className="text-muted">Id</dt>
          <dd className="font-mono text-fg">{f.id}</dd>
          <dt className="text-muted">Score</dt>
          <dd className="text-fg tabular-nums">{f.score}</dd>
          <dt className="text-muted">Sentiment</dt>
          <dd className="text-fg">{f.sentiment}</dd>
          <dt className="text-muted">Status</dt>
          <dd className="text-fg">{f.status}</dd>
          <dt className="text-muted">Channel</dt>
          <dd className="text-fg">{f.channel}</dd>
          <dt className="text-muted">Areas</dt>
          <dd className="text-fg">{f.areas.join(", ")}</dd>
          <dt className="text-muted">Topic</dt>
          <dd className="text-fg">
            <TopicList ids={f.topicIds} names={names} />
          </dd>
          <dt className="text-muted">Comment</dt>
          <dd className="whitespace-pre-wrap text-fg">{f.comment}</dd>
          <dt className="text-muted">Customer email</dt>
          <dd className="text-fg">{f.customerEmail ?? ""}</dd>
          <dt className="text-muted">Received at</dt>
          <dd className="text-fg">{formatWhen(f.receivedAt)}</dd>
        </dl>
      </Card>

      <Card className="space-y-4">
        <h2 className="font-semibold">Actions</h2>
        <div className="flex flex-wrap gap-2">
          {ACTIONS.map((action) => (
            <Button
              key={action.name}
              variant="outline"
              data-testid={`feedback-action-${action.name}`}
              disabled={move.isPending}
              onClick={() => move.mutate(action.name)}
            >
              {action.label}
            </Button>
          ))}
        </div>
      </Card>

      <Card className="space-y-4">
        <h2 className="font-semibold">Topics</h2>
        <ul className="flex flex-wrap gap-2">
          {f.topicIds.length === 0 && <li className="text-sm text-muted">No topics yet.</li>}
          {f.topicIds.map((topicId) => {
            const name = names[topicId] ?? topicId;
            return (
              <li
                key={topicId}
                className="inline-flex items-center gap-2 rounded-full bg-accent py-1 pr-1 pl-3 text-sm text-fg"
              >
                {name}
                <button
                  type="button"
                  data-testid={`feedback-topic-remove-${topicId}`}
                  aria-label={`Remove ${name}`}
                  disabled={removeTopic.isPending}
                  onClick={() => removeTopic.mutate(topicId)}
                  className="flex size-6 cursor-pointer items-center justify-center rounded-full text-muted hover:bg-line hover:text-fg"
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
        <Field id="feedback-topic-add" label="Add topic">
          <Select
            id="feedback-topic-add"
            data-testid="feedback-topic-add"
            value=""
            disabled={addTopic.isPending || addable.length === 0}
            onChange={(e) => {
              if (e.target.value !== "") addTopic.mutate(e.target.value);
            }}
          >
            <option value="">{addable.length === 0 ? "No more topics to add" : "Choose a topic"}</option>
            {addable.map((t: Topic) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
      </Card>

      <ConfirmDialog
        open={confirming}
        title="Delete this feedback?"
        message="Only new feedback can be deleted. This cannot be undone."
        confirmTestId="feedback-confirm-delete"
        busy={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => remove.mutate()}
      />
    </div>
  );
}
