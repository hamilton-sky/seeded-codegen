import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Empty,
  Field,
  Input,
  Loading,
  Page,
  PageHeading,
  Select,
  buttonVariants,
  tdClass,
  thClass,
} from "../components/ui";
import { cn } from "../lib/cn";
import { enc, messageOf, request } from "../lib/api";
import { Link, navigate, useLocation } from "../lib/router";
import { useFeedbackItem, useFeedbackPage, useInvalidateAll, useTopics } from "../lib/hooks";
import {
  emptyFilters,
  useFeedbackFilterStore,
  useFeedbackFormStore,
  type FeedbackFormValues,
  type FilterDraft,
} from "../lib/stores";
import { AREAS, CHANNELS, type Feedback } from "../lib/types";

const PAGE_SIZE = 20;

function statusTone(status: Feedback["status"]): "info" | "warning" | "neutral" {
  if (status === "new") return "info";
  if (status === "triaged") return "warning";
  return "neutral";
}

function sentimentTone(sentiment: Feedback["sentiment"]): "danger" | "neutral" | "success" {
  if (sentiment === "detractor") return "danger";
  if (sentiment === "promoter") return "success";
  return "neutral";
}

/** The table of feedback rows, shared by the feedback list and a topic's page. */
export function FeedbackTable({
  items,
  topicNames,
  showTopic,
  emptyText,
}: {
  items: Feedback[];
  topicNames: Map<string, string>;
  showTopic: boolean;
  emptyText: string;
}) {
  if (items.length === 0) {
    return <Empty testId="feedback-empty">{emptyText}</Empty>;
  }
  return (
    <DataTable testId="feedback-table">
      <thead>
        <tr>
          <th className={thClass}>Id</th>
          <th className={thClass}>Score</th>
          <th className={thClass}>Comment</th>
          <th className={thClass}>Channel</th>
          <th className={thClass}>Areas</th>
          {showTopic ? <th className={thClass}>Topic</th> : null}
          <th className={thClass}>Customer email</th>
          <th className={thClass}>Received at</th>
          <th className={thClass}>Sentiment</th>
          <th className={thClass}>Status</th>
        </tr>
      </thead>
      <tbody>
        {items.map((fb) => (
          <tr key={fb.id} data-testid={`feedback-row-${fb.id}`} className="border-t border-border hover:bg-accent/40">
            <td className={tdClass}>
              <Link to={`/ui/feedback/${enc(fb.id)}`} className="text-primary underline-offset-4 hover:underline">
                {fb.id}
              </Link>
            </td>
            <td className={tdClass}>{fb.score}</td>
            <td className={cn(tdClass, "max-w-xs")}>{fb.comment}</td>
            <td className={tdClass}>{fb.channel}</td>
            <td className={tdClass}>{fb.areas.join(", ")}</td>
            {showTopic ? (
              <td className={tdClass}>
                <div className="flex flex-wrap gap-1">
                  {fb.topicIds.map((tid) => (
                    <span key={tid} className="rounded-full bg-accent px-2 py-0.5 text-xs">
                      {topicNames.get(tid) ?? tid}
                    </span>
                  ))}
                </div>
              </td>
            ) : null}
            <td className={tdClass}>{fb.customerEmail ?? ""}</td>
            <td className={tdClass}>{fb.receivedAt}</td>
            <td className={tdClass}>
              <Badge tone={sentimentTone(fb.sentiment)}>{fb.sentiment}</Badge>
            </td>
            <td className={tdClass}>
              <Badge tone={statusTone(fb.status)}>{fb.status}</Badge>
            </td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

function paramsToFilters(params: URLSearchParams): FilterDraft {
  return {
    q: params.get("q") ?? "",
    channel: params.get("channel") ?? "",
    areas: params.getAll("areas"),
    topicId: params.get("topicIds") ?? "",
    status: params.get("status") ?? "",
    sentiment: params.get("sentiment") ?? "",
    scoreMin: params.get("score.gte") ?? "",
    scoreMax: params.get("score.lte") ?? "",
    receivedMin: params.get("receivedAt.gte") ?? "",
    receivedMax: params.get("receivedAt.lt") ?? "",
  };
}

function filtersToParams(draft: FilterDraft): URLSearchParams {
  const params = new URLSearchParams();
  const put = (key: string, value: string) => {
    if (value.trim() !== "") params.set(key, value.trim());
  };
  put("q", draft.q);
  put("channel", draft.channel);
  put("status", draft.status);
  put("sentiment", draft.sentiment);
  put("topicIds", draft.topicId);
  put("score.gte", draft.scoreMin);
  put("score.lte", draft.scoreMax);
  put("receivedAt.gte", draft.receivedMin);
  put("receivedAt.lt", draft.receivedMax);
  for (const area of draft.areas) params.append("areas", area);
  return params;
}

export function FeedbackListPage() {
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const draft = useFeedbackFilterStore((s) => s.draft);
  const setDraft = useFeedbackFilterStore((s) => s.setDraft);
  const update = useFeedbackFilterStore((s) => s.update);

  // The applied filters live in the URL; the draft mirrors them until Apply is pressed.
  useEffect(() => {
    setDraft(paramsToFilters(new URLSearchParams(search)));
  }, [search, setDraft]);

  const apiParams = new URLSearchParams(search);
  apiParams.delete("page");
  apiParams.set("limit", String(PAGE_SIZE));
  apiParams.set("offset", String((page - 1) * PAGE_SIZE));
  const list = useFeedbackPage(apiParams.toString());
  const topics = useTopics();
  const topicNames = new Map((topics.data ?? []).map((t) => [t.id, t.name] as const));

  const total = list.data?.total ?? 0;
  const filtered = Array.from(params.keys()).some((key) => key !== "page");

  const applyFilters = (event: FormEvent) => {
    event.preventDefault();
    const query = filtersToParams(draft).toString();
    navigate(query === "" ? "/ui/feedback" : `/ui/feedback?${query}`);
  };
  const clearFilters = () => {
    setDraft(emptyFilters);
    navigate("/ui/feedback");
  };
  const goToPage = (next: number) => {
    const target = new URLSearchParams(search);
    target.set("page", String(next));
    navigate(`${pathname}?${target.toString()}`);
  };

  return (
    <Page>
      <PageHeading
        title="Feedback"
        actions={
          <Link to="/ui/feedback/new" data-testid="feedback-new" className={buttonVariants({ variant: "default" })}>
            New
          </Link>
        }
      />

      <form role="search" onSubmit={applyFilters} className="grid gap-4 rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="grid gap-4 md:grid-cols-3">
          <Field id="feedback-search" label="Search">
            <Input
              id="feedback-search"
              data-testid="feedback-search"
              type="search"
              placeholder="Words in the comment or email"
              value={draft.q}
              onChange={(event) => update({ q: event.target.value })}
            />
          </Field>
          <Field id="feedback-filter-channel" label="Channel">
            <Input
              id="feedback-filter-channel"
              data-testid="feedback-filter-channel"
              type="text"
              placeholder="email, app, phone or store"
              value={draft.channel}
              onChange={(event) => update({ channel: event.target.value })}
            />
          </Field>
          <Field id="feedback-filter-status" label="Status">
            <Input
              id="feedback-filter-status"
              data-testid="feedback-filter-status"
              type="text"
              placeholder="new, triaged or closed"
              value={draft.status}
              onChange={(event) => update({ status: event.target.value })}
            />
          </Field>
          <Field id="feedback-filter-areas" label="Areas">
            <Select
              id="feedback-filter-areas"
              data-testid="feedback-filter-areas"
              multiple
              className="h-auto min-h-24"
              value={draft.areas}
              onChange={(event) =>
                update({ areas: Array.from(event.target.selectedOptions, (option) => option.value) })
              }
            >
              {AREAS.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="feedback-filter-topicIds" label="Topic">
            <Select
              id="feedback-filter-topicIds"
              data-testid="feedback-filter-topicIds"
              value={draft.topicId}
              onChange={(event) => update({ topicId: event.target.value })}
            >
              <option value="">Any topic</option>
              {(topics.data ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="feedback-filter-sentiment" label="Sentiment">
            <Input
              id="feedback-filter-sentiment"
              data-testid="feedback-filter-sentiment"
              type="text"
              placeholder="detractor, passive or promoter"
              value={draft.sentiment}
              onChange={(event) => update({ sentiment: event.target.value })}
            />
          </Field>
          <Field id="feedback-filter-score-min" label="Score from">
            <Input
              id="feedback-filter-score-min"
              data-testid="feedback-filter-score-min"
              type="text"
              inputMode="numeric"
              value={draft.scoreMin}
              onChange={(event) => update({ scoreMin: event.target.value })}
            />
          </Field>
          <Field id="feedback-filter-score-max" label="Score to">
            <Input
              id="feedback-filter-score-max"
              data-testid="feedback-filter-score-max"
              type="text"
              inputMode="numeric"
              value={draft.scoreMax}
              onChange={(event) => update({ scoreMax: event.target.value })}
            />
          </Field>
          <Field id="feedback-filter-receivedAt-min" label="Received at from">
            <Input
              id="feedback-filter-receivedAt-min"
              data-testid="feedback-filter-receivedAt-min"
              type="text"
              placeholder="2026-11-01T00:00:00Z"
              value={draft.receivedMin}
              onChange={(event) => update({ receivedMin: event.target.value })}
            />
          </Field>
          <Field id="feedback-filter-receivedAt-max" label="Received at to">
            <Input
              id="feedback-filter-receivedAt-max"
              data-testid="feedback-filter-receivedAt-max"
              type="text"
              placeholder="2026-12-01T00:00:00Z"
              value={draft.receivedMax}
              onChange={(event) => update({ receivedMax: event.target.value })}
            />
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit">Apply</Button>
          <Button variant="outline" data-testid="feedback-clear-filters" onClick={clearFilters}>
            Clear
          </Button>
        </div>
      </form>

      {list.isPending ? (
        <Loading testId="feedback-loading" />
      ) : list.isError ? (
        <Alert testId="feedback-alert">{messageOf(list.error)}</Alert>
      ) : (
        <div className="grid gap-3">
          <FeedbackTable
            items={list.data.items}
            topicNames={topicNames}
            showTopic
            emptyText={
              filtered
                ? "No feedback matches these filters. Clear them to see everything."
                : "No feedback yet."
            }
          />
          {total > 0 || page > 1 ? (
            <nav data-testid="feedback-pagination" aria-label="Pages" className="flex items-center justify-between gap-3 text-sm">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
                Previous
              </Button>
              <span className="pf-pagination-status text-muted-foreground">Page {page}</span>
              <Button
                variant="outline"
                size="sm"
                disabled={page * PAGE_SIZE >= total}
                onClick={() => goToPage(page + 1)}
              >
                Next
              </Button>
            </nav>
          ) : null}
        </div>
      )}
    </Page>
  );
}

type FieldErrors = Partial<Record<"score" | "comment" | "channel" | "customerEmail", string>>;

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const EMPTY_FORM: FeedbackFormValues = {
  score: "",
  comment: "",
  channel: "",
  areas: [],
  topicIds: [],
  customerEmail: "",
  receivedAt: "",
};

function formFrom(fb: Feedback): FeedbackFormValues {
  return {
    score: String(fb.score),
    comment: fb.comment,
    channel: fb.channel,
    areas: [...fb.areas],
    topicIds: [...fb.topicIds],
    customerEmail: fb.customerEmail ?? "",
    receivedAt: fb.receivedAt,
  };
}

function checkForm(values: FeedbackFormValues): FieldErrors {
  const errors: FieldErrors = {};
  const score = values.score.trim();
  if (!/^\d+$/.test(score) || Number(score) > 10) {
    errors.score = "Score must be a whole number from 0 to 10";
  }
  if (values.comment.length < 1 || values.comment.length > 5000) {
    errors.comment = "Comment must be 1 to 5000 characters";
  }
  if (values.channel === "") {
    errors.channel = "Choose a channel";
  }
  const email = values.customerEmail.trim();
  if (email !== "" && !EMAIL_PATTERN.test(email)) {
    errors.customerEmail = "Enter an email address";
  }
  return errors;
}

/** A blank receivedAt is left out: on create the server uses now, on edit nothing changes. */
function toPayload(values: FeedbackFormValues): Record<string, unknown> {
  const email = values.customerEmail.trim();
  const body: Record<string, unknown> = {
    score: Number(values.score.trim()),
    comment: values.comment,
    channel: values.channel,
    areas: values.areas,
    topicIds: values.topicIds,
    customerEmail: email === "" ? null : email,
  };
  const received = values.receivedAt.trim();
  if (received !== "") {
    body.receivedAt = received;
  }
  return body;
}

export function FeedbackFormPage({ id }: { id?: string }) {
  const editing = id !== undefined;
  const formKey = editing ? `edit:${id}` : "new";
  const existing = useFeedbackItem(id ?? "", editing);
  const topics = useTopics();
  const storeKey = useFeedbackFormStore((s) => s.key);
  const values = useFeedbackFormStore((s) => (s.key === formKey ? s.values : null));
  const openForm = useFeedbackFormStore((s) => s.open);
  const updateForm = useFeedbackFormStore((s) => s.update);
  const clearForm = useFeedbackFormStore((s) => s.clear);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const invalidate = useInvalidateAll();

  useEffect(() => {
    if (storeKey === formKey) return;
    if (!editing) {
      openForm(formKey, EMPTY_FORM);
    } else if (existing.data) {
      openForm(formKey, formFrom(existing.data));
    }
  }, [storeKey, formKey, editing, existing.data, openForm]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? request<Feedback>("PATCH", `/feedback/${enc(id ?? "")}`, body)
        : request<Feedback>("POST", "/feedback", body),
    onSuccess: async (fb) => {
      clearForm();
      await invalidate();
      navigate(`/ui/feedback/${enc(fb.id)}`);
    },
    onError: (error) => setFormError(messageOf(error)),
  });

  if (!values) {
    if (editing && existing.isError) {
      return <Alert testId="feedback-alert">{messageOf(existing.error)}</Alert>;
    }
    return <Loading testId="feedback-form-loading" />;
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const found = checkForm(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    save.mutate(toPayload(values));
  };

  return (
    <Page>
      <PageHeading title={editing ? "Edit feedback" : "New feedback"} />
      <form onSubmit={onSubmit} noValidate className="grid max-w-2xl gap-4 rounded-xl border border-border bg-card p-6 shadow-sm">
        {formError ? <Alert testId="feedback-form-error">{formError}</Alert> : null}

        <Field id="feedback-field-score" label="Score" error={errors.score}>
          <Input
            id="feedback-field-score"
            data-testid="feedback-field-score"
            type="text"
            inputMode="numeric"
            value={values.score}
            aria-invalid={errors.score ? true : undefined}
            aria-describedby={errors.score ? "feedback-field-score-error" : undefined}
            onChange={(event) => updateForm({ score: event.target.value })}
          />
        </Field>

        <Field id="feedback-field-comment" label="Comment" error={errors.comment}>
          <Input
            id="feedback-field-comment"
            data-testid="feedback-field-comment"
            type="text"
            value={values.comment}
            aria-invalid={errors.comment ? true : undefined}
            aria-describedby={errors.comment ? "feedback-field-comment-error" : undefined}
            onChange={(event) => updateForm({ comment: event.target.value })}
          />
        </Field>

        <Field id="feedback-field-channel" label="Channel" error={errors.channel}>
          <Select
            id="feedback-field-channel"
            data-testid="feedback-field-channel"
            value={values.channel}
            aria-invalid={errors.channel ? true : undefined}
            aria-describedby={errors.channel ? "feedback-field-channel-error" : undefined}
            onChange={(event) => updateForm({ channel: event.target.value })}
          >
            <option value="" />
            {CHANNELS.map((channel) => (
              <option key={channel} value={channel}>
                {channel}
              </option>
            ))}
          </Select>
        </Field>

        <Field id="feedback-field-areas" label="Areas">
          <Select
            id="feedback-field-areas"
            data-testid="feedback-field-areas"
            multiple
            className="h-auto min-h-24"
            value={values.areas}
            onChange={(event) => updateForm({ areas: Array.from(event.target.selectedOptions, (o) => o.value) })}
          >
            {AREAS.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
          </Select>
        </Field>

        <Field id="feedback-field-topicIds" label="Topic">
          <Select
            id="feedback-field-topicIds"
            data-testid="feedback-field-topicIds"
            multiple
            className="h-auto min-h-24"
            value={values.topicIds}
            onChange={(event) =>
              updateForm({ topicIds: Array.from(event.target.selectedOptions, (o) => o.value) })
            }
          >
            {(topics.data ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field id="feedback-field-customerEmail" label="Customer email" error={errors.customerEmail}>
          <Input
            id="feedback-field-customerEmail"
            data-testid="feedback-field-customerEmail"
            type="email"
            value={values.customerEmail}
            aria-invalid={errors.customerEmail ? true : undefined}
            aria-describedby={errors.customerEmail ? "feedback-field-customerEmail-error" : undefined}
            onChange={(event) => updateForm({ customerEmail: event.target.value })}
          />
        </Field>

        <Field id="feedback-field-receivedAt" label="Received at">
          <Input
            id="feedback-field-receivedAt"
            data-testid="feedback-field-receivedAt"
            type="text"
            placeholder="2026-11-28T18:20:00Z (blank means now)"
            value={values.receivedAt}
            onChange={(event) => updateForm({ receivedAt: event.target.value })}
          />
        </Field>

        <div className="flex gap-2">
          <Button type="submit" data-testid="feedback-submit" disabled={save.isPending}>
            {editing ? "Save" : "Create"}
          </Button>
          <Link
            to={editing ? `/ui/feedback/${enc(id ?? "")}` : "/ui/feedback"}
            className={buttonVariants({ variant: "outline" })}
          >
            Cancel
          </Link>
        </div>
      </form>
    </Page>
  );
}

export function FeedbackDetailPage({ id }: { id: string }) {
  const item = useFeedbackItem(id);
  const topics = useTopics();
  const queryClient = useQueryClient();
  const invalidate = useInvalidateAll();
  const [confirming, setConfirming] = useState(false);
  const [pickTopic, setPickTopic] = useState("");

  const applyChange = (fb: Feedback) => {
    queryClient.setQueryData(["feedback", "item", id], fb);
    void invalidate();
  };

  const move = useMutation({
    mutationFn: (action: string) => request<Feedback>("POST", `/feedback/${enc(id)}/${action}`),
    onSuccess: applyChange,
  });
  const addTopic = useMutation({
    mutationFn: (topicId: string) => request<Feedback>("PUT", `/feedback/${enc(id)}/topics/${enc(topicId)}`),
    onSuccess: (fb) => {
      setPickTopic("");
      applyChange(fb);
    },
  });
  const removeTopic = useMutation({
    mutationFn: (topicId: string) => request<Feedback>("DELETE", `/feedback/${enc(id)}/topics/${enc(topicId)}`),
    onSuccess: applyChange,
  });
  const remove = useMutation({
    mutationFn: () => request<void>("DELETE", `/feedback/${enc(id)}`),
    onSuccess: async () => {
      await invalidate();
      navigate("/ui/feedback");
    },
    onSettled: () => setConfirming(false),
  });

  if (item.isPending) {
    return <Loading testId="feedback-loading" />;
  }
  if (!item.data) {
    return <Alert testId="feedback-alert">{messageOf(item.error)}</Alert>;
  }
  const fb = item.data;

  const failure: unknown = move.error ?? addTopic.error ?? removeTopic.error ?? remove.error;
  const busy = move.isPending || addTopic.isPending || removeTopic.isPending || remove.isPending;
  const topicNames = new Map((topics.data ?? []).map((t) => [t.id, t.name] as const));
  const chosen = fb.topicIds.map((tid) => ({ id: tid, name: topicNames.get(tid) ?? tid }));
  const available = (topics.data ?? []).filter((t) => !fb.topicIds.includes(t.id));

  return (
    <Page>
      <PageHeading
        title="Feedback"
        actions={
          <>
            <Link to={`/ui/feedback/${enc(id)}/edit`} data-testid="feedback-edit" className={buttonVariants({ variant: "outline" })}>
              Edit
            </Link>
            <Button variant="danger" data-testid="feedback-delete" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        }
      />

      {failure ? <Alert testId="feedback-alert">{messageOf(failure)}</Alert> : null}

      <Card className="p-6">
        <dl data-testid="feedback-detail" className="grid gap-3 sm:grid-cols-[10rem_1fr]">
          <dt className="text-sm text-muted-foreground">Id</dt>
          <dd className="text-sm break-all">{fb.id}</dd>
          <dt className="text-sm text-muted-foreground">Score</dt>
          <dd className="text-sm">{fb.score}</dd>
          <dt className="text-sm text-muted-foreground">Comment</dt>
          <dd className="text-sm whitespace-pre-wrap">{fb.comment}</dd>
          <dt className="text-sm text-muted-foreground">Channel</dt>
          <dd className="text-sm">{fb.channel}</dd>
          <dt className="text-sm text-muted-foreground">Areas</dt>
          <dd className="text-sm">{fb.areas.join(", ")}</dd>
          <dt className="text-sm text-muted-foreground">Topic</dt>
          <dd className="flex flex-wrap gap-1 text-sm">
            {chosen.map((t) => (
              <span key={t.id} className="rounded-full bg-accent px-2 py-0.5 text-xs">
                {t.name}
              </span>
            ))}
          </dd>
          <dt className="text-sm text-muted-foreground">Customer email</dt>
          <dd className="text-sm">{fb.customerEmail ?? ""}</dd>
          <dt className="text-sm text-muted-foreground">Received at</dt>
          <dd className="text-sm">{fb.receivedAt}</dd>
          <dt className="text-sm text-muted-foreground">Sentiment</dt>
          <dd className="text-sm">
            <Badge tone={sentimentTone(fb.sentiment)}>{fb.sentiment}</Badge>
          </dd>
          <dt className="text-sm text-muted-foreground">Status</dt>
          <dd className="text-sm">
            <Badge tone={statusTone(fb.status)}>{fb.status}</Badge>
          </dd>
        </dl>
      </Card>

      <Card className="grid gap-4 p-6">
        <h2 className="text-sm font-medium">Workflow</h2>
        <div className="flex flex-wrap gap-2">
          <Button data-testid="feedback-action-triage" disabled={busy} onClick={() => move.mutate("triage")}>
            Triage
          </Button>
          <Button variant="outline" data-testid="feedback-action-close" disabled={busy} onClick={() => move.mutate("close")}>
            Close
          </Button>
          <Button variant="outline" data-testid="feedback-action-reopen" disabled={busy} onClick={() => move.mutate("reopen")}>
            Reopen
          </Button>
        </div>

        <h2 className="pt-2 text-sm font-medium">Topics</h2>
        <div className="flex flex-wrap gap-2">
          {chosen.length === 0 ? <span className="text-sm text-muted-foreground">No topics yet.</span> : null}
          {chosen.map((t) => (
            <span key={t.id} className="inline-flex items-center gap-2 rounded-full bg-accent px-3 py-1 text-xs">
              {t.name}
              <button
                type="button"
                data-testid={`feedback-remove-topic-${t.id}`}
                aria-label={`Remove ${t.name}`}
                disabled={busy}
                onClick={() => removeTopic.mutate(t.id)}
                className="cursor-pointer text-muted-foreground hover:text-danger"
              >
                Remove
              </button>
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Field id="feedback-add-topic-select" label="Add a topic">
            <Select
              id="feedback-add-topic-select"
              data-testid="feedback-add-topic-select"
              className="w-56"
              value={pickTopic}
              onChange={(event) => setPickTopic(event.target.value)}
            >
              <option value="">Choose a topic</option>
              {available.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
          <Button
            variant="outline"
            data-testid="feedback-add-topic"
            disabled={pickTopic === "" || busy}
            onClick={() => addTopic.mutate(pickTopic)}
          >
            Add topic
          </Button>
        </div>
      </Card>

      <ConfirmDialog
        open={confirming}
        title="Delete this feedback?"
        message="Only new feedback can be deleted. This cannot be undone."
        confirmLabel="Delete"
        confirmTestId="feedback-confirm-delete"
        pending={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => remove.mutate()}
      />
    </Page>
  );
}
