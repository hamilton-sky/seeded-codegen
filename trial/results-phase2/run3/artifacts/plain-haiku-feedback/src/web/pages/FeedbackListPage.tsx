import { useQuery } from "@tanstack/react-query";
import { useEffect, type FormEvent, type ReactNode } from "react";

import { Alert, Button, Label, PageHeader, Select, Skeleton, Input, buttonVariants } from "../components/ui";
import { api, type FeedbackPage } from "../lib/api";
import { EMPTY_FILTERS, draftFromParams, paramsFromDraft, type FilterDraft } from "../lib/feedbackFilters";
import { Link, navigate, uiPath, useRoute } from "../lib/router";
import { AREAS, CHANNELS, SENTIMENTS, STATUSES, type Topic } from "../lib/types";
import { useFeedbackFilterStore } from "../stores";

const PAGE_SIZE = 20;
const COLUMNS = ["Comment", "Score", "Channel", "Areas", "Topic", "Received at", "Status", "Sentiment"];

function FilterField({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

export function FeedbackListPage() {
  const route = useRoute();
  const draft = useFeedbackFilterStore((state) => state.draft);
  const setDraft = useFeedbackFilterStore((state) => state.setDraft);
  const patch = useFeedbackFilterStore((state) => state.patch);
  const searchKey = route.search.toString();

  // The filter form follows the address, so Next, Previous and Clear all show what the list shows.
  useEffect(() => {
    setDraft(draftFromParams(new URLSearchParams(searchKey)));
  }, [searchKey, setDraft]);

  const page = Math.max(1, Number.parseInt(route.search.get("page") ?? "1", 10) || 1);

  const listParams = new URLSearchParams(route.search);
  listParams.delete("page");
  listParams.set("limit", String(PAGE_SIZE));
  listParams.set("offset", String((page - 1) * PAGE_SIZE));
  const listQuery = listParams.toString();

  const feedbackQuery = useQuery({
    queryKey: ["feedback", "list", listQuery],
    queryFn: () => api<FeedbackPage>(`/feedback?${listQuery}`),
  });
  const topicsQuery = useQuery({ queryKey: ["topics"], queryFn: () => api<Topic[]>("/topics") });

  const topicNames = new Map((topicsQuery.data ?? []).map((topic) => [topic.id, topic.name]));
  const items = feedbackQuery.data?.items ?? [];
  const total = feedbackQuery.data?.total ?? 0;
  const hasNext = page * PAGE_SIZE < total;

  function applyFilters(next: FilterDraft): void {
    const qs = paramsFromDraft(next).toString();
    navigate(`${uiPath("/feedback")}${qs ? `?${qs}` : ""}`);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    applyFilters(draft);
  }

  function goToPage(target: number): void {
    const params = new URLSearchParams(route.search);
    params.set("page", String(target));
    navigate(`${uiPath("/feedback")}?${params.toString()}`);
  }

  return (
    <>
      <PageHeader title="Feedback">
        <Link to={uiPath("/feedback/new")} data-testid="feedback-new" className={buttonVariants()}>
          New
        </Link>
      </PageHeader>

      <form role="search" onSubmit={onSubmit} className="mb-6 grid gap-4 rounded-xl border border-border bg-card p-4 md:grid-cols-4">
        <FilterField id="feedback-search" label="Search">
          <Input
            id="feedback-search"
            data-testid="feedback-search"
            type="search"
            value={draft.q}
            placeholder="Words from the comment or email"
            onChange={(event) => patch({ q: event.target.value })}
          />
        </FilterField>
        <FilterField id="feedback-filter-channel" label="Channel">
          <Select
            id="feedback-filter-channel"
            data-testid="feedback-filter-channel"
            value={draft.channel}
            onChange={(event) => patch({ channel: event.target.value })}
          >
            <option value="">Any</option>
            {CHANNELS.map((channel) => (
              <option key={channel} value={channel}>
                {channel}
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField id="feedback-filter-areas" label="Areas">
          <Select
            id="feedback-filter-areas"
            data-testid="feedback-filter-areas"
            multiple
            value={draft.areas}
            onChange={(event) =>
              patch({ areas: Array.from(event.currentTarget.selectedOptions, (option) => option.value) })
            }
          >
            {AREAS.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField id="feedback-filter-topicIds" label="Topic">
          <Select
            id="feedback-filter-topicIds"
            data-testid="feedback-filter-topicIds"
            value={draft.topicId}
            onChange={(event) => patch({ topicId: event.target.value })}
          >
            <option value="">Any</option>
            {(topicsQuery.data ?? []).map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.name}
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField id="feedback-filter-status" label="Status">
          <Select
            id="feedback-filter-status"
            data-testid="feedback-filter-status"
            value={draft.status}
            onChange={(event) => patch({ status: event.target.value })}
          >
            <option value="">Any</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField id="feedback-filter-sentiment" label="Sentiment">
          <Select
            id="feedback-filter-sentiment"
            data-testid="feedback-filter-sentiment"
            value={draft.sentiment}
            onChange={(event) => patch({ sentiment: event.target.value })}
          >
            <option value="">Any</option>
            {SENTIMENTS.map((sentiment) => (
              <option key={sentiment} value={sentiment}>
                {sentiment}
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField id="feedback-filter-score-min" label="Score from">
          <Input
            id="feedback-filter-score-min"
            data-testid="feedback-filter-score-min"
            inputMode="numeric"
            value={draft.scoreMin}
            onChange={(event) => patch({ scoreMin: event.target.value })}
          />
        </FilterField>
        <FilterField id="feedback-filter-score-max" label="Score to">
          <Input
            id="feedback-filter-score-max"
            data-testid="feedback-filter-score-max"
            inputMode="numeric"
            value={draft.scoreMax}
            onChange={(event) => patch({ scoreMax: event.target.value })}
          />
        </FilterField>
        <FilterField id="feedback-filter-receivedAt-min" label="Received at from">
          <Input
            id="feedback-filter-receivedAt-min"
            data-testid="feedback-filter-receivedAt-min"
            placeholder="2026-11-28T00:00:00Z"
            value={draft.receivedFrom}
            onChange={(event) => patch({ receivedFrom: event.target.value })}
          />
        </FilterField>
        <FilterField id="feedback-filter-receivedAt-max" label="Received at to">
          <Input
            id="feedback-filter-receivedAt-max"
            data-testid="feedback-filter-receivedAt-max"
            placeholder="2026-11-29T00:00:00Z"
            value={draft.receivedTo}
            onChange={(event) => patch({ receivedTo: event.target.value })}
          />
        </FilterField>
        <div className="flex items-end gap-2 md:col-span-2">
          <Button type="submit" data-testid="feedback-apply">
            Apply
          </Button>
          <Button
            variant="outline"
            data-testid="feedback-clear-filters"
            onClick={() => {
              setDraft(EMPTY_FILTERS);
              navigate(uiPath("/feedback"));
            }}
          >
            Clear
          </Button>
        </div>
      </form>

      <div aria-busy={feedbackQuery.isPending || undefined}>
        {feedbackQuery.isError ? (
          <Alert data-testid="feedback-alert">{feedbackQuery.error.message}</Alert>
        ) : feedbackQuery.isPending ? (
          <Skeleton />
        ) : items.length === 0 ? (
          <p data-testid="feedback-empty" className="rounded-xl border border-border bg-card p-6 text-center text-muted-foreground">
            No feedback matches. Clear the filters to see everything.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table data-testid="feedback-table" className="w-full text-left text-sm">
                <thead className="bg-muted text-muted-foreground">
                  <tr>
                    {COLUMNS.map((column) => (
                      <th key={column} className="px-3 py-2 font-medium">
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id} data-testid={`feedback-row-${item.id}`} className="border-t border-border hover:bg-accent/50">
                      <td className="max-w-md px-3 py-2">
                        <Link to={uiPath(`/feedback/${item.id}`)} className="line-clamp-2 text-primary hover:underline">
                          {item.comment}
                        </Link>
                      </td>
                      <td className="px-3 py-2">{item.score}</td>
                      <td className="px-3 py-2">{item.channel}</td>
                      <td className="px-3 py-2">{item.areas.join(", ")}</td>
                      <td className="px-3 py-2">{item.topicIds.map((id) => topicNames.get(id) ?? id).join(", ")}</td>
                      <td className="whitespace-nowrap px-3 py-2">{item.receivedAt}</td>
                      <td className="px-3 py-2">{item.status}</td>
                      <td className="px-3 py-2">{item.sentiment}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav data-testid="feedback-pagination" className="flex items-center justify-between gap-3 pt-4">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
                Previous
              </Button>
              <span className="pf-pagination-status text-sm text-muted-foreground">Page {page}</span>
              <Button variant="outline" size="sm" disabled={!hasNext} onClick={() => goToPage(page + 1)}>
                Next
              </Button>
            </nav>
          </>
        )}
      </div>
    </>
  );
}
