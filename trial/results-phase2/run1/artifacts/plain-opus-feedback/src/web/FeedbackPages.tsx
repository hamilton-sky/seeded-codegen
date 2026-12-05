import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { create } from "zustand";
import { Chips, SentimentBadge, StatusBadge } from "./bits";
import {
  api,
  AREAS,
  CHANNELS,
  checkZonedTime,
  errorMessage,
  filterTime,
  PAGE_SIZE,
  SENTIMENTS,
  STATUSES,
  type Feedback,
  type Page,
  type Topic,
} from "./lib";
import { Link, navigate, ui, useLocation } from "./router";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DescriptionList,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  Pagination,
  rowClass,
  Select,
  Table,
  Td,
  Th,
} from "./ui";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function useTopics() {
  return useQuery({ queryKey: ["topics"], queryFn: () => api<Topic[]>("/topics") });
}

function useTopicNames(): Map<string, string> {
  const topics = useTopics();
  return new Map((topics.data ?? []).map((topic) => [topic.id, topic.name]));
}

/* ======================= Filters (a page-local Zustand store) ======================= */

interface FilterDraft {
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

const EMPTY_FILTERS: FilterDraft = {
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

interface FilterStore {
  draft: FilterDraft;
  setField: <K extends keyof FilterDraft>(key: K, value: FilterDraft[K]) => void;
  load: (draft: FilterDraft) => void;
}

const useFilterStore = create<FilterStore>()((set) => ({
  draft: EMPTY_FILTERS,
  setField: (key, value) => set((state) => ({ draft: { ...state.draft, [key]: value } })),
  load: (draft) => set({ draft }),
}));

const PARAM_OF: Record<Exclude<keyof FilterDraft, "areas">, string> = {
  q: "q",
  channel: "channel",
  topicIds: "topicIds",
  status: "status",
  sentiment: "sentiment",
  scoreMin: "score.gte",
  scoreMax: "score.lte",
  receivedMin: "receivedAt.gte",
  receivedMax: "receivedAt.lt",
};

function draftFromParams(params: URLSearchParams): FilterDraft {
  const draft: FilterDraft = { ...EMPTY_FILTERS, areas: params.getAll("areas").filter(Boolean) };
  for (const [key, param] of Object.entries(PARAM_OF) as [Exclude<keyof FilterDraft, "areas">, string][]) {
    draft[key] = params.get(param) ?? "";
  }
  return draft;
}

function paramsFromDraft(draft: FilterDraft): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, param] of Object.entries(PARAM_OF) as [Exclude<keyof FilterDraft, "areas">, string][]) {
    const value = draft[key].trim();
    if (value) params.set(param, value);
  }
  for (const area of draft.areas) params.append("areas", area);
  return params;
}

function apiQuery(params: URLSearchParams, page: number, topics: Topic[]): string {
  const query = new URLSearchParams();
  params.forEach((value, key) => {
    if (key === "page" || !value) return;
    if (key === "receivedAt.gte") query.append(key, filterTime(value, false));
    else if (key === "receivedAt.lt") query.append(key, filterTime(value, true));
    else if (key === "topicIds") {
      const named = topics.find((topic) => topic.name === value.trim().toLowerCase());
      query.append(key, named ? named.id : value.trim());
    } else query.append(key, value);
  });
  query.set("limit", String(PAGE_SIZE));
  query.set("offset", String((page - 1) * PAGE_SIZE));
  return query.toString();
}

/* ======================= Table ======================= */

export function FeedbackTable({ items }: { items: Feedback[] }) {
  const names = useTopicNames();
  return (
    <div className="overflow-x-auto">
      <Table data-testid="feedback-table">
        <thead className="bg-muted/50">
          <tr>
            <Th>Comment</Th>
            <Th>Score</Th>
            <Th>Channel</Th>
            <Th>Areas</Th>
            <Th>Topics</Th>
            <Th>Customer email</Th>
            <Th>Received at</Th>
            <Th>Sentiment</Th>
            <Th>Status</Th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} data-testid={`feedback-row-${item.id}`} className={rowClass}>
              <Td className="max-w-xs">
                <Link
                  to={ui(`/feedback/${item.id}`)}
                  title={item.comment}
                  className="line-clamp-2 font-medium text-primary hover:underline"
                >
                  {item.comment}
                </Link>
              </Td>
              <Td className="tabular-nums">{item.score}</Td>
              <Td>{item.channel}</Td>
              <Td>
                <Chips values={item.areas} />
              </Td>
              <Td>
                <Chips values={item.topicIds.map((tid) => names.get(tid) ?? tid)} />
              </Td>
              <Td className="text-muted-foreground">{item.customerEmail ?? ""}</Td>
              <Td className="whitespace-nowrap text-muted-foreground tabular-nums">
                <time dateTime={item.receivedAt}>{item.receivedAt}</time>
              </Td>
              <Td>
                <SentimentBadge sentiment={item.sentiment} />
              </Td>
              <Td>
                <StatusBadge status={item.status} />
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

/* ======================= List ======================= */

export function FeedbackList() {
  const { search, searchText } = useLocation();
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const { draft, setField, load } = useFilterStore();
  const topics = useTopics();

  useEffect(() => {
    load(draftFromParams(new URLSearchParams(searchText)));
  }, [searchText, load]);

  const filtered = paramsFromDraft(draftFromParams(search)).toString() !== "";
  const query = apiQuery(search, page, topics.data ?? []);
  const list = useQuery({
    queryKey: ["feedback", "list", query],
    queryFn: () => api<Page<Feedback>>(`/feedback?${query}`),
    enabled: !search.get("topicIds") || topics.isFetched,
  });
  const pageCount = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE_SIZE));

  function apply(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const params = paramsFromDraft(draft);
    const text = params.toString();
    navigate(ui(`/feedback${text ? `?${text}` : ""}`));
  }

  function clear(): void {
    load(EMPTY_FILTERS);
    navigate(ui("/feedback"));
  }

  function goTo(next: number): void {
    const params = new URLSearchParams(searchText);
    if (next <= 1) params.delete("page");
    else params.set("page", String(next));
    const text = params.toString();
    navigate(ui(`/feedback${text ? `?${text}` : ""}`));
  }

  return (
    <div>
      <PageHeader
        title="Feedback"
        description="Every answer customers gave, newest first."
        actions={
          <Button data-testid="feedback-new" onClick={() => navigate(ui("/feedback/new"))}>
            New
          </Button>
        }
      />
      <Card className="mb-6 p-5">
        <form role="search" aria-label="Filter feedback" onSubmit={apply} className="flex flex-col gap-4">
          <Field id="feedback-search" label="Search">
            <Input
              id="feedback-search"
              data-testid="feedback-search"
              type="search"
              placeholder="Words in the comment or the customer's email"
              value={draft.q}
              onChange={(event) => setField("q", event.target.value)}
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field id="feedback-filter-channel" label="Channel">
              <Input
                id="feedback-filter-channel"
                data-testid="feedback-filter-channel"
                type="text"
                list="feedback-channels"
                value={draft.channel}
                onChange={(event) => setField("channel", event.target.value)}
              />
            </Field>
            <Field id="feedback-filter-status" label="Status">
              <Input
                id="feedback-filter-status"
                data-testid="feedback-filter-status"
                type="text"
                list="feedback-statuses"
                value={draft.status}
                onChange={(event) => setField("status", event.target.value)}
              />
            </Field>
            <Field id="feedback-filter-sentiment" label="Sentiment">
              <Input
                id="feedback-filter-sentiment"
                data-testid="feedback-filter-sentiment"
                type="text"
                list="feedback-sentiments"
                value={draft.sentiment}
                onChange={(event) => setField("sentiment", event.target.value)}
              />
            </Field>
            <Field id="feedback-filter-topicIds" label="Topics">
              <Input
                id="feedback-filter-topicIds"
                data-testid="feedback-filter-topicIds"
                type="text"
                list="feedback-topic-names"
                value={draft.topicIds}
                onChange={(event) => setField("topicIds", event.target.value)}
              />
            </Field>
            <Field id="feedback-filter-score-min" label="Score from">
              <Input
                id="feedback-filter-score-min"
                data-testid="feedback-filter-score-min"
                type="text"
                inputMode="numeric"
                value={draft.scoreMin}
                onChange={(event) => setField("scoreMin", event.target.value)}
              />
            </Field>
            <Field id="feedback-filter-score-max" label="Score to">
              <Input
                id="feedback-filter-score-max"
                data-testid="feedback-filter-score-max"
                type="text"
                inputMode="numeric"
                value={draft.scoreMax}
                onChange={(event) => setField("scoreMax", event.target.value)}
              />
            </Field>
            <Field id="feedback-filter-receivedAt-min" label="Received at from">
              <Input
                id="feedback-filter-receivedAt-min"
                data-testid="feedback-filter-receivedAt-min"
                type="text"
                placeholder="2026-11-01"
                value={draft.receivedMin}
                onChange={(event) => setField("receivedMin", event.target.value)}
              />
            </Field>
            <Field id="feedback-filter-receivedAt-max" label="Received at to">
              <Input
                id="feedback-filter-receivedAt-max"
                data-testid="feedback-filter-receivedAt-max"
                type="text"
                placeholder="2026-11-30"
                value={draft.receivedMax}
                onChange={(event) => setField("receivedMax", event.target.value)}
              />
            </Field>
            <Field id="feedback-filter-areas" label="Areas" hint="Feedback that has every area picked.">
              <Select
                id="feedback-filter-areas"
                data-testid="feedback-filter-areas"
                multiple
                value={draft.areas}
                onChange={(event) =>
                  setField(
                    "areas",
                    Array.from(event.target.selectedOptions, (option) => option.value),
                  )
                }
              >
                {AREAS.map((area) => (
                  <option key={area} value={area}>
                    {area}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <datalist id="feedback-channels">
            {CHANNELS.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
          <datalist id="feedback-statuses">
            {STATUSES.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
          <datalist id="feedback-sentiments">
            {SENTIMENTS.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
          <datalist id="feedback-topic-names">
            {(topics.data ?? []).map((topic) => (
              <option key={topic.id} value={topic.name} />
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

      <Card className="overflow-hidden">
        {list.isPending ? (
          <div className="p-4">
            <LoadingBlock rows={5} />
          </div>
        ) : list.isError ? (
          <div className="p-4">
            <Alert data-testid="feedback-alert">{errorMessage(list.error)}</Alert>
          </div>
        ) : list.data.items.length === 0 ? (
          <div data-testid="feedback-empty" className="flex flex-col items-center gap-3 p-10 text-center">
            {filtered ? (
              <>
                <p className="text-sm text-muted-foreground">No feedback matches these filters.</p>
                <Button variant="outline" size="sm" onClick={clear}>
                  Clear filters
                </Button>
              </>
            ) : page > 1 ? (
              <>
                <p className="text-sm text-muted-foreground">There is nothing on this page.</p>
                <Button variant="outline" size="sm" onClick={() => goTo(1)}>
                  First page
                </Button>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No feedback yet. Answers will show up here.</p>
            )}
          </div>
        ) : (
          <>
            <FeedbackTable items={list.data.items} />
            <Pagination testId="feedback-pagination" page={page} pageCount={pageCount} onPage={goTo} />
          </>
        )}
      </Card>
    </div>
  );
}

/* ======================= Form ======================= */

interface FormValues {
  score: string;
  comment: string;
  channel: string;
  areas: string[];
  topicIds: string[];
  customerEmail: string;
  receivedAt: string;
}

type FormErrors = Partial<Record<keyof FormValues, string>>;

const EMPTY_FORM: FormValues = {
  score: "",
  comment: "",
  channel: "",
  areas: [],
  topicIds: [],
  customerEmail: "",
  receivedAt: "",
};

/** The new-feedback form left half done survives leaving the page. */
interface DraftStore {
  values: FormValues;
  setValues: (values: FormValues) => void;
  reset: () => void;
}

const useNewFeedbackDraft = create<DraftStore>()((set) => ({
  values: EMPTY_FORM,
  setValues: (values) => set({ values }),
  reset: () => set({ values: EMPTY_FORM }),
}));

function validate(values: FormValues): FormErrors {
  const errors: FormErrors = {};
  const score = values.score.trim();
  if (!score) errors.score = "Score is required";
  else if (!/^\d+$/.test(score) || Number(score) > 10) errors.score = "Score must be a whole number from 0 to 10";
  if (!values.comment.trim()) errors.comment = "Comment is required";
  else if (values.comment.length > 5000) errors.comment = "Comment must be at most 5000 characters";
  if (!values.channel) errors.channel = "Channel is required";
  if (values.areas.length > 5) errors.areas = "Pick at most 5 areas";
  if (values.topicIds.length > 5) errors.topicIds = "Pick at most 5 topics";
  const email = values.customerEmail.trim();
  if (email && !EMAIL.test(email)) errors.customerEmail = "Customer email must be an email address";
  const received = values.receivedAt.trim();
  if (received) {
    const problem = checkZonedTime(received);
    if (problem) errors.receivedAt = problem;
  }
  return errors;
}

function toBody(values: FormValues, editing: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    score: Number(values.score.trim()),
    comment: values.comment,
    channel: values.channel,
    areas: values.areas,
    topicIds: values.topicIds,
  };
  const email = values.customerEmail.trim();
  if (email) body.customerEmail = email;
  else if (editing) body.customerEmail = null;
  const received = values.receivedAt.trim();
  if (received) body.receivedAt = received;
  return body;
}

function FeedbackForm({
  values,
  onChange,
  editing,
  onSaved,
  onCancel,
  feedbackId,
}: {
  values: FormValues;
  onChange: (values: FormValues) => void;
  editing: boolean;
  onSaved: (row: Feedback) => void;
  onCancel: () => void;
  feedbackId?: string;
}) {
  const client = useQueryClient();
  const topics = useTopics();
  const [errors, setErrors] = useState<FormErrors>({});
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing && feedbackId
        ? api<Feedback>(`/feedback/${feedbackId}`, { method: "PATCH", body: JSON.stringify(body) })
        : api<Feedback>("/feedback", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: (row) => {
      client.setQueryData(["feedback", "item", row.id], row);
      void client.invalidateQueries({ queryKey: ["feedback"] });
      void client.invalidateQueries({ queryKey: ["topics"] });
      onSaved(row);
    },
  });

  function set<K extends keyof FormValues>(key: K, value: FormValues[K]): void {
    onChange({ ...values, [key]: value });
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const found = validate(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    save.mutate(toBody(values, editing));
  }

  const invalid = (key: keyof FormValues) =>
    errors[key]
      ? { "aria-invalid": true as const, "aria-describedby": `feedback-field-${key}-error` }
      : {};

  return (
    <Card className="max-w-3xl p-6">
      <form noValidate onSubmit={submit} className="flex flex-col gap-5">
        {save.isError ? <Alert data-testid="feedback-form-error">{errorMessage(save.error)}</Alert> : null}
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field id="feedback-field-score" label="Score" error={errors.score} hint="0 to 10">
            <Input
              id="feedback-field-score"
              data-testid="feedback-field-score"
              type="text"
              inputMode="numeric"
              value={values.score}
              onChange={(event) => set("score", event.target.value)}
              {...invalid("score")}
            />
          </Field>
          <Field id="feedback-field-channel" label="Channel" error={errors.channel}>
            <Select
              id="feedback-field-channel"
              data-testid="feedback-field-channel"
              value={values.channel}
              onChange={(event) => set("channel", event.target.value)}
              {...invalid("channel")}
            >
              <option value=""></option>
              {CHANNELS.map((channel) => (
                <option key={channel} value={channel}>
                  {channel}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field id="feedback-field-comment" label="Comment" error={errors.comment} hint="What the customer said.">
          <Input
            id="feedback-field-comment"
            data-testid="feedback-field-comment"
            type="text"
            value={values.comment}
            onChange={(event) => set("comment", event.target.value)}
            {...invalid("comment")}
          />
        </Field>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field id="feedback-field-areas" label="Areas" error={errors.areas} hint="Ctrl or ⌘ to pick several.">
            <Select
              id="feedback-field-areas"
              data-testid="feedback-field-areas"
              multiple
              value={values.areas}
              onChange={(event) => set("areas", Array.from(event.target.selectedOptions, (option) => option.value))}
              {...invalid("areas")}
            >
              {AREAS.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="feedback-field-topicIds" label="Topics" error={errors.topicIds} hint="Up to five.">
            <Select
              id="feedback-field-topicIds"
              data-testid="feedback-field-topicIds"
              multiple
              value={values.topicIds}
              onChange={(event) =>
                set("topicIds", Array.from(event.target.selectedOptions, (option) => option.value))
              }
              {...invalid("topicIds")}
            >
              {(topics.data ?? []).map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.name}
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
              onChange={(event) => set("customerEmail", event.target.value)}
              {...invalid("customerEmail")}
            />
          </Field>
          <Field
            id="feedback-field-receivedAt"
            label="Received at"
            error={errors.receivedAt}
            hint="With its zone, like 2026-11-28T18:20:00Z. Empty means now."
          >
            <Input
              id="feedback-field-receivedAt"
              data-testid="feedback-field-receivedAt"
              type="text"
              value={values.receivedAt}
              onChange={(event) => set("receivedAt", event.target.value)}
              {...invalid("receivedAt")}
            />
          </Field>
        </div>
        <div className="flex gap-2">
          <Button type="submit" data-testid="feedback-submit" disabled={save.isPending}>
            {editing ? "Save" : "Create"}
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function FeedbackNew() {
  const { values, setValues, reset } = useNewFeedbackDraft();
  return (
    <div>
      <PageHeader title="New feedback" description="An answer that came in by email, phone or in a shop." />
      <FeedbackForm
        values={values}
        onChange={setValues}
        editing={false}
        onSaved={(row) => {
          reset();
          navigate(ui(`/feedback/${row.id}`));
        }}
        onCancel={() => navigate(ui("/feedback"))}
      />
    </div>
  );
}

function useFeedback(id: string) {
  return useQuery({
    queryKey: ["feedback", "item", id],
    queryFn: () => api<Feedback>(`/feedback/${encodeURIComponent(id)}`),
  });
}

function EditForm({ row }: { row: Feedback }) {
  const [values, setValues] = useState<FormValues>({
    score: String(row.score),
    comment: row.comment,
    channel: row.channel,
    areas: row.areas,
    topicIds: row.topicIds,
    customerEmail: row.customerEmail ?? "",
    receivedAt: row.receivedAt,
  });
  return (
    <FeedbackForm
      values={values}
      onChange={setValues}
      editing
      feedbackId={row.id}
      onSaved={(saved) => navigate(ui(`/feedback/${saved.id}`))}
      onCancel={() => navigate(ui(`/feedback/${row.id}`))}
    />
  );
}

export function FeedbackEdit({ id }: { id: string }) {
  const item = useFeedback(id);
  return (
    <div>
      <PageHeader title="Edit feedback" />
      {item.isPending ? (
        <LoadingBlock rows={4} />
      ) : item.isError ? (
        <Alert data-testid="feedback-alert">{errorMessage(item.error)}</Alert>
      ) : (
        <EditForm key={item.data.id} row={item.data} />
      )}
    </div>
  );
}

/* ======================= Detail ======================= */

type Move = "triage" | "close" | "reopen";
const MOVES: { action: Move; label: string }[] = [
  { action: "triage", label: "Triage" },
  { action: "close", label: "Close" },
  { action: "reopen", label: "Reopen" },
];

export function FeedbackDetail({ id }: { id: string }) {
  const client = useQueryClient();
  const key = ["feedback", "item", id];
  const item = useFeedback(id);
  const topics = useTopics();
  const names = useTopicNames();
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [picked, setPicked] = useState("");

  const refresh = (): void => {
    void client.invalidateQueries({ queryKey: ["feedback"] });
    void client.invalidateQueries({ queryKey: ["topics"] });
  };

  const move = useMutation({
    mutationFn: (action: Move) => api<Feedback>(`/feedback/${encodeURIComponent(id)}/${action}`, { method: "POST" }),
    onMutate: () => setProblem(null),
    onSuccess: (row) => {
      client.setQueryData(key, row);
      refresh();
    },
    onError: (error) => setProblem(errorMessage(error)),
  });

  const link = useMutation({
    mutationFn: ({ topicId, add }: { topicId: string; add: boolean }) =>
      api<Feedback>(`/feedback/${encodeURIComponent(id)}/topics/${encodeURIComponent(topicId)}`, {
        method: add ? "PUT" : "DELETE",
      }),
    onMutate: async ({ topicId, add }) => {
      setProblem(null);
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<Feedback>(key);
      if (previous) {
        client.setQueryData<Feedback>(key, {
          ...previous,
          topicIds: add
            ? [...previous.topicIds.filter((tid) => tid !== topicId), topicId]
            : previous.topicIds.filter((tid) => tid !== topicId),
        });
      }
      return { previous };
    },
    onError: (error, _variables, context) => {
      if (context?.previous) client.setQueryData(key, context.previous);
      setProblem(errorMessage(error));
    },
    onSuccess: (row) => {
      client.setQueryData(key, row);
      setPicked("");
      refresh();
    },
  });

  const remove = useMutation({
    mutationFn: () => api<void>(`/feedback/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onMutate: () => setProblem(null),
    onSuccess: () => {
      setConfirming(false);
      client.removeQueries({ queryKey: key });
      refresh();
      navigate(ui("/feedback"));
    },
    onError: (error) => {
      setConfirming(false);
      setProblem(errorMessage(error));
    },
  });

  if (item.isPending) return <LoadingBlock rows={6} />;
  if (item.isError)
    return (
      <div>
        <PageHeader title="Feedback" />
        <Alert data-testid="feedback-alert">{errorMessage(item.error)}</Alert>
      </div>
    );

  const row = item.data;
  const closed = row.status === "closed";
  const available = (topics.data ?? []).filter((topic) => !row.topicIds.includes(topic.id));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            Feedback <SentimentBadge sentiment={row.sentiment} score={row.score} /> <StatusBadge status={row.status} />
          </span>
        }
        description={<Link to={ui("/feedback")} className="hover:text-primary">← Back to the inbox</Link>}
        actions={
          <>
            {MOVES.map(({ action, label }) => (
              <Button
                key={action}
                variant={
                  (action === "triage" && row.status === "new") ||
                  (action === "close" && row.status === "triaged") ||
                  (action === "reopen" && closed)
                    ? "default"
                    : "outline"
                }
                data-testid={`feedback-action-${action}`}
                disabled={move.isPending}
                onClick={() => move.mutate(action)}
              >
                {label}
              </Button>
            ))}
            <Button variant="outline" data-testid="feedback-edit" onClick={() => navigate(ui(`/feedback/${row.id}/edit`))}>
              Edit
            </Button>
            <Button variant="destructive" data-testid="feedback-delete" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        }
      />
      {problem ? <Alert data-testid="feedback-alert">{problem}</Alert> : null}
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Card className="p-6">
          <DescriptionList
            testId="feedback-detail"
            items={[
              { label: "Id", value: row.id },
              { label: "Score", value: row.score },
              { label: "Comment", value: <span className="whitespace-pre-wrap">{row.comment}</span> },
              { label: "Channel", value: row.channel },
              { label: "Areas", value: <Chips values={row.areas} /> },
              { label: "Topics", value: <Chips values={row.topicIds.map((tid) => names.get(tid) ?? tid)} /> },
              { label: "Customer email", value: row.customerEmail ?? "" },
              { label: "Received at", value: <time dateTime={row.receivedAt}>{row.receivedAt}</time> },
              { label: "Sentiment", value: row.sentiment },
              { label: "Status", value: row.status },
            ]}
          />
        </Card>
        <Card className="flex flex-col gap-4 p-6">
          <div>
            <h2 className="text-base font-semibold">Topics</h2>
            <p className="text-xs text-muted-foreground">
              {closed ? "Closed feedback is kept as it is. Reopen it to change its topics." : "Up to five, added one at a time."}
            </p>
          </div>
          <ul className="flex flex-wrap gap-2" aria-label="Topics on this feedback">
            {row.topicIds.length === 0 ? <li className="text-sm text-muted-foreground">No topics yet.</li> : null}
            {row.topicIds.map((tid) => (
              <li
                key={tid}
                className="fade-in inline-flex items-center gap-1 rounded-full bg-accent py-0.5 pr-1 pl-3 text-sm text-accent-foreground"
              >
                {names.get(tid) ?? tid}
                <button
                  type="button"
                  aria-label={`Remove topic ${names.get(tid) ?? tid}`}
                  disabled={closed || link.isPending}
                  onClick={() => link.mutate({ topicId: tid, add: false })}
                  className="grid h-5 w-5 cursor-pointer place-items-center rounded-full text-xs hover:bg-background/60 disabled:cursor-default disabled:opacity-40"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (picked) link.mutate({ topicId: picked, add: true });
            }}
          >
            <label htmlFor="feedback-add-topic" className="sr-only">
              Topic to add
            </label>
            <Select
              id="feedback-add-topic"
              value={picked}
              disabled={closed}
              onChange={(event) => setPicked(event.target.value)}
            >
              <option value="">Pick a topic…</option>
              {available.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.name}
                </option>
              ))}
            </Select>
            <Button type="submit" variant="secondary" disabled={closed || !picked || link.isPending}>
              Add topic
            </Button>
          </form>
          <Link to={ui("/topics/new")} className="text-xs text-primary hover:underline">
            Make up a new topic
          </Link>
        </Card>
      </div>
      <ConfirmDialog
        open={confirming}
        title="Delete this feedback?"
        message="Only new feedback can be deleted, usually because it is spam. This cannot be undone."
        confirmTestId="feedback-confirm-delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
