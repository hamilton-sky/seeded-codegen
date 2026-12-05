import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { MOVE_LABELS, STATUSES, movesFor } from "../../shared/constants.ts";
import type { Move } from "../../shared/constants.ts";
import type { WorkOrderRecord } from "../../shared/models.ts";
import { api, errorMessage } from "../lib/api.ts";
import { Link, navigate, useHref } from "../lib/router.tsx";
import { invalidateWork, useLocations, useWorkOrderList } from "../lib/queries.ts";
import {
  EMPTY_FILTERS,
  filtersFromSearch,
  paramsFromFilters,
  useWorkOrderFilters,
} from "../stores/work-order-filters.ts";
import { Alert } from "../components/ui/alert.tsx";
import { Badge, type BadgeTone } from "../components/ui/badge.tsx";
import { Button, buttonVariants } from "../components/ui/button.tsx";
import { Field, Input, Select } from "../components/ui/form.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { Empty, PageFrame, TableWrap } from "../components/page.tsx";

const PAGE_SIZE = 25;

const PRIORITY_TONE: Record<string, BadgeTone> = { urgent: "danger", normal: "neutral", low: "info" };
const STATUS_TONE: Record<string, BadgeTone> = {
  reported: "neutral",
  assigned: "info",
  "in-progress": "info",
  "on-hold": "warning",
  done: "success",
  cancelled: "neutral",
};

export function WorkOrdersPage() {
  const href = useHref();
  const search = new URLSearchParams(href.split("?")[1] ?? "");
  const isBoard = search.get("view") === "board";
  const page = Math.max(1, Number(search.get("page")) || 1);
  const applied = filtersFromSearch(search);
  const draft = useWorkOrderFilters((s) => s.draft);
  const setDraft = useWorkOrderFilters((s) => s.setDraft);
  const resetDraft = useWorkOrderFilters((s) => s.reset);
  const queryClient = useQueryClient();

  // The applied filters come from the URL, so a fresh page load shows the same list.
  useEffect(() => {
    resetDraft(filtersFromSearch(new URLSearchParams(href.split("?")[1] ?? "")));
  }, [href, resetDraft]);

  const list = useWorkOrderList({
    q: applied.q || undefined,
    status: applied.status || undefined,
    priority: applied.priority || undefined,
    locationId: applied.locationId || undefined,
    assigneeId: applied.assigneeId || undefined,
    "dueBy.gte": applied.dueGte || undefined,
    "dueBy.lt": applied.dueLt || undefined,
    limit: isBoard ? 100 : PAGE_SIZE,
    offset: isBoard ? 0 : (page - 1) * PAGE_SIZE,
  });
  const locations = useLocations();
  const locationName = (id: string) => locations.data?.find((l) => l.id === id)?.name ?? id;

  const [moveError, setMoveError] = useState<string | null>(null);
  const move = useMutation({
    mutationFn: ({ id, action }: { id: string; action: Move }) =>
      api.post<WorkOrderRecord>(`/work-orders/${id}/${action}`),
    onSuccess: () => {
      setMoveError(null);
      void invalidateWork(queryClient);
    },
    onError: (err) => setMoveError(errorMessage(err)),
  });

  // Writes the given parameters into the URL; an empty or undefined value removes it.
  function go(patch: Record<string, string | undefined>) {
    const next = new URLSearchParams(search);
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || value === "") next.delete(key);
      else next.set(key, value);
    }
    const qs = next.toString();
    navigate(`/ui/work-orders${qs ? `?${qs}` : ""}`);
  }

  function apply(event: FormEvent) {
    event.preventDefault();
    go({ ...paramsFromFilters(draft), page: undefined });
  }

  const hasFilters = Object.values(applied).some(Boolean);
  const data = list.data;
  const viewLink = (view: "table" | "board") => {
    const next = new URLSearchParams(search);
    if (view === "board") next.set("view", "board");
    else next.delete("view");
    next.delete("page");
    const qs = next.toString();
    return `/ui/work-orders${qs ? `?${qs}` : ""}`;
  };

  return (
    <PageFrame
      title="Work orders"
      actions={
        <>
          <Link
            to={viewLink("table")}
            data-testid="work-orders-view-table"
            className={buttonVariants({ variant: isBoard ? "outline" : "default", size: "sm" })}
          >
            Table
          </Link>
          <Link
            to={viewLink("board")}
            data-testid="work-orders-view-board"
            className={buttonVariants({ variant: isBoard ? "default" : "outline", size: "sm" })}
          >
            Board
          </Link>
          <Button data-testid="work-orders-new" onClick={() => navigate("/ui/work-orders/new")}>
            New
          </Button>
        </>
      }
    >
      <form
        role="search"
        onSubmit={apply}
        className="grid gap-3 rounded-lg border border-border bg-card p-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Field id="work-orders-search" label="Search">
          <Input
            type="search"
            id="work-orders-search"
            data-testid="work-orders-search"
            placeholder="Words in the title or details"
            value={draft.q}
            onChange={(e) => setDraft({ q: e.target.value })}
          />
        </Field>
        <Field id="work-orders-filter-status" label="Status">
          <Select
            id="work-orders-filter-status"
            data-testid="work-orders-filter-status"
            value={draft.status}
            onChange={(e) => setDraft({ status: e.target.value })}
          >
            <option value="">Any</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="work-orders-filter-priority" label="Priority">
          <Select
            id="work-orders-filter-priority"
            data-testid="work-orders-filter-priority"
            value={draft.priority}
            onChange={(e) => setDraft({ priority: e.target.value })}
          >
            <option value="">Any</option>
            <option value="low">low</option>
            <option value="normal">normal</option>
            <option value="urgent">urgent</option>
          </Select>
        </Field>
        <Field id="work-orders-filter-locationId" label="Location">
          <Select
            id="work-orders-filter-locationId"
            data-testid="work-orders-filter-locationId"
            value={draft.locationId}
            onChange={(e) => setDraft({ locationId: e.target.value })}
          >
            <option value="">Any</option>
            {(locations.data ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="work-orders-filter-assigneeId" label="Assignee">
          <Input
            id="work-orders-filter-assigneeId"
            data-testid="work-orders-filter-assigneeId"
            placeholder="A user name, or me"
            value={draft.assigneeId}
            onChange={(e) => setDraft({ assigneeId: e.target.value })}
          />
        </Field>
        <Field id="work-orders-filter-dueBy-min" label="Due by from">
          <Input
            id="work-orders-filter-dueBy-min"
            data-testid="work-orders-filter-dueBy-min"
            placeholder="2031-04-10T00:00:00Z"
            value={draft.dueGte}
            onChange={(e) => setDraft({ dueGte: e.target.value })}
          />
        </Field>
        <Field id="work-orders-filter-dueBy-max" label="Due by to">
          <Input
            id="work-orders-filter-dueBy-max"
            data-testid="work-orders-filter-dueBy-max"
            placeholder="2031-04-11T00:00:00Z"
            value={draft.dueLt}
            onChange={(e) => setDraft({ dueLt: e.target.value })}
          />
        </Field>
        <div className="flex items-end gap-2">
          <Button type="submit">Apply</Button>
          <Button
            variant="ghost"
            data-testid="work-orders-clear-filters"
            onClick={() => go({ ...paramsFromFilters(EMPTY_FILTERS), page: undefined })}
          >
            Clear
          </Button>
        </div>
      </form>

      {moveError ? <Alert data-testid="work-orders-alert">{moveError}</Alert> : null}
      {list.isPending ? (
        <div aria-busy="true" className="space-y-2">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      ) : null}
      {list.isError ? <Alert data-testid="work-orders-alert">{errorMessage(list.error)}</Alert> : null}

      {data && !isBoard && data.total === 0 ? (
        <Empty
          testId="work-orders-empty"
          action={
            hasFilters ? (
              <Button variant="outline" size="sm" onClick={() => go({ ...paramsFromFilters(EMPTY_FILTERS), page: undefined })}>
                Clear filters
              </Button>
            ) : null
          }
        >
          {hasFilters ? "No work orders match these filters." : "No work orders yet."}
        </Empty>
      ) : null}

      {data && !isBoard && data.total > 0 ? (
        <>
          <TableWrap>
            <table data-testid="work-orders-table" className="w-full text-left text-sm">
              <thead className="bg-muted/60 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Number</th>
                  <th className="px-3 py-2 font-medium">Title</th>
                  <th className="px-3 py-2 font-medium">Location</th>
                  <th className="px-3 py-2 font-medium">Priority</th>
                  <th className="px-3 py-2 font-medium">Photo</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Reported by</th>
                  <th className="px-3 py-2 font-medium">Assignee</th>
                  <th className="px-3 py-2 font-medium">Created at</th>
                  <th className="px-3 py-2 font-medium">Due by</th>
                  <th className="px-3 py-2 font-medium">Closed at</th>
                  <th className="px-3 py-2 font-medium">Comment count</th>
                  <th className="px-3 py-2 font-medium">Id</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((wo) => (
                  <tr key={wo.id} data-testid={`work-orders-row-${wo.id}`} className="border-t border-border hover:bg-muted/50">
                    <td className="px-3 py-2">
                      <Link to={`/ui/work-orders/${wo.id}`} className="font-medium text-primary hover:underline">
                        {wo.number}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{wo.title}</td>
                    <td className="px-3 py-2">{locationName(wo.locationId)}</td>
                    <td className="px-3 py-2">
                      <Badge tone={PRIORITY_TONE[wo.priority]}>{wo.priority}</Badge>
                    </td>
                    <td className="px-3 py-2">{wo.photo ? "Yes" : "No"}</td>
                    <td className="px-3 py-2">
                      <Badge tone={STATUS_TONE[wo.status]}>{wo.status}</Badge>
                    </td>
                    <td className="px-3 py-2">{wo.reportedBy}</td>
                    <td className="px-3 py-2">{wo.assigneeId ?? ""}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{wo.createdAt}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{wo.dueBy}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{wo.closedAt ?? ""}</td>
                    <td className="px-3 py-2">{wo.commentCount}</td>
                    <td className="px-3 py-2 text-muted-foreground">{wo.id}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <nav data-testid="work-orders-pagination" className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => go({ page: String(page - 1) })}
            >
              Previous
            </Button>
            <span className="pf-pagination-status text-sm text-muted-foreground">Page {page}</span>
            <Button
              variant="outline"
              size="sm"
              disabled={page * PAGE_SIZE >= data.total}
              onClick={() => go({ page: String(page + 1) })}
            >
              Next
            </Button>
          </nav>
        </>
      ) : null}

      {data && isBoard ? (
        <div data-testid="work-orders-board" className="grid gap-3 overflow-x-auto md:grid-cols-3 xl:grid-cols-6">
          {STATUSES.map((status) => {
            const cards = data.items.filter((wo) => wo.status === status);
            return (
              <section key={status} className="flex min-w-44 flex-col gap-2 rounded-lg border border-border bg-muted/40 p-2">
                <header className="flex items-center justify-between px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <span>{status}</span>
                  <span>{cards.length}</span>
                </header>
                {cards.map((wo) => (
                  <motion.article
                    key={wo.id}
                    layout
                    data-testid={`work-orders-card-${wo.id}`}
                    className="space-y-2 rounded-md border border-border bg-card p-2.5 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <Link to={`/ui/work-orders/${wo.id}`} className="font-medium hover:underline">
                        {wo.title}
                      </Link>
                      <Badge tone={PRIORITY_TONE[wo.priority]}>{wo.priority}</Badge>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {wo.number} · {locationName(wo.locationId)} · due {wo.dueBy}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {movesFor(wo.status).map((action) => (
                        <Button
                          key={action}
                          size="sm"
                          variant={action === "cancel" ? "ghost" : "outline"}
                          data-testid={`work-orders-move-${wo.id}-${action}`}
                          disabled={move.isPending}
                          onClick={() => move.mutate({ id: wo.id, action })}
                        >
                          {MOVE_LABELS[action]}
                        </Button>
                      ))}
                    </div>
                  </motion.article>
                ))}
              </section>
            );
          })}
        </div>
      ) : null}
    </PageFrame>
  );
}

