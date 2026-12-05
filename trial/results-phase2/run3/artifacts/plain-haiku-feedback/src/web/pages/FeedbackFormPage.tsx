import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { Alert, Button, FieldError, Input, Label, PageHeader, Select, Skeleton, Textarea, buttonVariants } from "../components/ui";
import { api } from "../lib/api";
import { Link, navigate, uiPath } from "../lib/router";
import { AREAS, CHANNELS, type Channel, type Feedback, type Topic } from "../lib/types";

interface Draft {
  score: string;
  comment: string;
  channel: string;
  areas: string[];
  topicIds: string[];
  customerEmail: string;
  receivedAt: string;
}

type Errors = Partial<Record<keyof Draft, string>>;

const EMPTY_DRAFT: Draft = {
  score: "",
  comment: "",
  channel: "",
  areas: [],
  topicIds: [],
  customerEmail: "",
  receivedAt: "",
};

function draftOf(item: Feedback | null): Draft {
  if (!item) return EMPTY_DRAFT;
  return {
    score: String(item.score),
    comment: item.comment,
    channel: item.channel,
    areas: item.areas,
    topicIds: item.topicIds,
    customerEmail: item.customerEmail ?? "",
    receivedAt: item.receivedAt,
  };
}

function validate(draft: Draft): Errors {
  const errors: Errors = {};
  const score = draft.score.trim();
  if (!/^\d+$/.test(score) || Number(score) > 10) {
    errors.score = "Score must be a whole number from 0 to 10";
  }
  if (draft.comment.trim().length === 0 || draft.comment.length > 5000) {
    errors.comment = "Comment must be 1 to 5000 characters";
  }
  if (!CHANNELS.includes(draft.channel as Channel)) {
    errors.channel = "Choose where the feedback came from";
  }
  if (draft.topicIds.length > 5) {
    errors.topicIds = "A feedback has at most five topics";
  }
  const email = draft.customerEmail.trim();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    errors.customerEmail = "Enter an email address like name@example.com";
  }
  const received = draft.receivedAt.trim();
  if (received && !/(Z|[+-]\d{2}:?\d{2})$/i.test(received)) {
    errors.receivedAt = "Use a time with a zone, like 2026-11-28T18:20:00Z";
  }
  return errors;
}

function bodyOf(draft: Draft, mode: "create" | "edit"): Record<string, unknown> {
  const body: Record<string, unknown> = {
    score: Number(draft.score.trim()),
    comment: draft.comment,
    channel: draft.channel,
    areas: draft.areas,
    topicIds: draft.topicIds,
  };
  const email = draft.customerEmail.trim();
  if (mode === "edit") {
    body.customerEmail = email || null;
  } else if (email) {
    body.customerEmail = email;
  }
  const received = draft.receivedAt.trim();
  if (received) body.receivedAt = received;
  return body;
}

interface Props {
  mode: "create" | "edit";
  id?: string;
}

export function FeedbackFormPage({ mode, id }: Props) {
  const itemQuery = useQuery({
    queryKey: ["feedback", "item", id],
    queryFn: () => api<Feedback>(`/feedback/${id}`),
    enabled: mode === "edit" && Boolean(id),
  });

  if (mode === "edit") {
    if (itemQuery.isError) return <Alert data-testid="feedback-alert">{itemQuery.error.message}</Alert>;
    if (!itemQuery.data) return <Skeleton />;
  }

  return <FeedbackForm key={itemQuery.data?.id ?? "new"} mode={mode} item={itemQuery.data ?? null} />;
}

function FeedbackForm({ mode, item }: { mode: "create" | "edit"; item: Feedback | null }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() => draftOf(item));
  const [errors, setErrors] = useState<Errors>({});
  const topicsQuery = useQuery({ queryKey: ["topics"], queryFn: () => api<Topic[]>("/topics") });

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      mode === "create"
        ? api<Feedback>("/feedback", { method: "POST", body: JSON.stringify(body) })
        : api<Feedback>(`/feedback/${item?.id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["feedback"] });
      navigate(uiPath(`/feedback/${saved.id}`));
    },
  });

  function update(change: Partial<Draft>): void {
    setDraft((current) => ({ ...current, ...change }));
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const found = validate(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    save.mutate(bodyOf(draft, mode));
  }

  const idOf = (field: keyof Draft): string => `feedback-field-${field}`;
  const errorOf = (field: keyof Draft): string | undefined => errors[field];

  return (
    <>
      <PageHeader title={mode === "create" ? "New feedback" : "Edit feedback"}>
        <Link to={mode === "create" ? uiPath("/feedback") : uiPath(`/feedback/${item?.id}`)} className={buttonVariants({ variant: "outline" })}>
          Cancel
        </Link>
      </PageHeader>

      <form noValidate onSubmit={onSubmit} className="grid max-w-2xl gap-5 rounded-xl border border-border bg-card p-6">
        {save.isError ? <Alert data-testid="feedback-form-error">{save.error.message}</Alert> : null}

        <div className="space-y-1.5">
          <Label htmlFor={idOf("score")}>Score</Label>
          <Input
            id={idOf("score")}
            data-testid={idOf("score")}
            inputMode="numeric"
            aria-invalid={errorOf("score") ? true : undefined}
            value={draft.score}
            onChange={(event) => update({ score: event.target.value })}
          />
          <FieldError id={`${idOf("score")}-error`}>{errorOf("score")}</FieldError>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={idOf("comment")}>Comment</Label>
          <Textarea
            id={idOf("comment")}
            data-testid={idOf("comment")}
            aria-invalid={errorOf("comment") ? true : undefined}
            value={draft.comment}
            onChange={(event) => update({ comment: event.target.value })}
          />
          <FieldError id={`${idOf("comment")}-error`}>{errorOf("comment")}</FieldError>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={idOf("channel")}>Channel</Label>
          <Select
            id={idOf("channel")}
            data-testid={idOf("channel")}
            aria-invalid={errorOf("channel") ? true : undefined}
            value={draft.channel}
            onChange={(event) => update({ channel: event.target.value })}
          >
            <option value="" />
            {CHANNELS.map((channel) => (
              <option key={channel} value={channel}>
                {channel}
              </option>
            ))}
          </Select>
          <FieldError id={`${idOf("channel")}-error`}>{errorOf("channel")}</FieldError>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={idOf("areas")}>Areas</Label>
          <Select
            id={idOf("areas")}
            data-testid={idOf("areas")}
            multiple
            value={draft.areas}
            onChange={(event) => update({ areas: Array.from(event.currentTarget.selectedOptions, (option) => option.value) })}
          >
            {AREAS.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={idOf("topicIds")}>Topic</Label>
          <Select
            id={idOf("topicIds")}
            data-testid={idOf("topicIds")}
            multiple
            aria-invalid={errorOf("topicIds") ? true : undefined}
            value={draft.topicIds}
            onChange={(event) =>
              update({ topicIds: Array.from(event.currentTarget.selectedOptions, (option) => option.value) })
            }
          >
            {(topicsQuery.data ?? []).map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.name}
              </option>
            ))}
          </Select>
          <FieldError id={`${idOf("topicIds")}-error`}>{errorOf("topicIds")}</FieldError>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={idOf("customerEmail")}>Customer email</Label>
          <Input
            id={idOf("customerEmail")}
            data-testid={idOf("customerEmail")}
            type="email"
            aria-invalid={errorOf("customerEmail") ? true : undefined}
            value={draft.customerEmail}
            onChange={(event) => update({ customerEmail: event.target.value })}
          />
          <FieldError id={`${idOf("customerEmail")}-error`}>{errorOf("customerEmail")}</FieldError>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={idOf("receivedAt")}>Received at</Label>
          <Input
            id={idOf("receivedAt")}
            data-testid={idOf("receivedAt")}
            placeholder="2026-11-28T18:20:00Z (blank means now)"
            aria-invalid={errorOf("receivedAt") ? true : undefined}
            value={draft.receivedAt}
            onChange={(event) => update({ receivedAt: event.target.value })}
          />
          <FieldError id={`${idOf("receivedAt")}-error`}>{errorOf("receivedAt")}</FieldError>
        </div>

        <div className="flex justify-end">
          <Button type="submit" data-testid="feedback-submit" disabled={save.isPending}>
            {mode === "create" ? "Create" : "Save"}
          </Button>
        </div>
      </form>
    </>
  );
}
