import { useEffect, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { statuses, type Move } from "../../shared/work-orders.ts";
import { api, errorMessage } from "../lib/api.ts";
import { queryClient } from "../lib/query.ts";
import { Link, navigate, searchOf, useLocationPath } from "../lib/router.tsx";
import {
  Alert,
  Badge,
  Button,
  Field,
  Input,
  Loading,
  PageHeader,
  Table,
  Td,
  Th,
  cn,
} from "../components/ui.tsx";
import { MOVES_FROM, MOVE_LABEL, STATUSES, type Location, type Page, type WorkOrder } from "../lib/work-orders.ts";
import { emptyDraft, useWorkOrderListStore, type FilterDraft } from "../stores/work-orders-list.ts";

const PAGE_SIZE = 25;
const BOARD_SIZE = 200;
const LIST = "/ui/work-orders";

const FILTER_PARAMS: [keyof FilterDraft, string][] = [
  ["q", "q"],
  ["status", "status"],
  ["priority", "priority"],
  ["locationId", "locationId"],
  ["assigneeId", "assigneeId"],
  ["dueMin", "dueBy.gte"],
  ["dueMax", "dueBy.lt"],
];

function draftFrom(params: URLSearchParams): FilterDraft {
  const draft = { ...emptyDraft };
  for (const [field, param] of FILTER_PARAMS) draft[field] = params.get(param) ?? "";
  return draft;
}

/** A link to the list with some query parameters changed and the rest kept. */
function listHref(params: URLSearchParams, changes: Record<string, string | null>): string {
  const next = new URLSearchParams(params);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === "") next.delete(key);
    else next.set(key, value);
  }
  const query = next.toString();
  return query ? `${LIST}?${query}` : LIST;
}

export function WorkOrdersList() {
  const location = useLocationPath();
  const params = searchOf(location);
  const view = params.get("view") === "board" ? "board" : "table";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const limit = view === "board" ? BOARD_SIZE : PAGE_SIZE;

  const search = new URLSearchParams();
  for (const [field, param] of FILTER_PARAMS) {
    const value = params.get(param);
    if (value) search.set(param, value);
  }
  search.set("limit", String(limit));
  search.set("offset", String((page - 1) * limit));

  const list = useQuery({
    queryKey: ["work-orders", "list", search.toString()],
    queryFn: () => api<Page<WorkOrder>>("GET", `/work-orders?${search.toString()}`),
  });
  const locations = useQuery({
    queryKey: ["locations"],
    queryFn: () => api<Location[]>("GET", "/locations"),
  });

  const moveMutation = useMutation({
    mutationFn: ({ id, move }: { id: string; move: Move }) => api<WorkOrder>("POST", `/work-orders/${id}/${move}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["work-orders"] }),
  });

  const draft = useWorkOrderListStore((s) => s.draft);
  const setDraft = useWorkOrderListStore((s) => s.setDraft);
  const replaceDraft = useWorkOrderListStore((s) => s.replaceDraft);
  useEffect(() => {
    // Only a navigation changes the applied filters, so the drafts follow the URL.
    replaceDraft(draftFrom(searchOf(location)));
  }, [location, replaceDraft]);

  const locationName = new Map((locations.data ?? []).map((l) => [l.id, l.name]));
  const items = list.data?.items ?? [];
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / limit));
  const error = list.error ?? locations.error;

  function apply(event: FormEvent) {
    event.preventDefault();
    const next = new URLSearchParams();
    if (view === "board") next.set("view", "board");
    for (const [field, param] of FILTER_PARAMS) {
      const value = draft[field].trim();
      if (value) next.set(param, value);
    }
    const query = next.toString();
    navigate(query ? `${LIST}?${query}` : LIST);
  }

  function clear() {
    navigate(view === "board" ? `${LIST}?view=board` : LIST);
  }

  return (
    <>
      <PageHeader
        title="Work orders"
        action={
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex rounded-md border border-border p-0.5 text-xs">
              <Link
                to={listHref(params, { view: null, page: null })}
                data-testid="work-orders-view-table"
                className={cn("rounded px-2 py-0.5", view === "table" && "bg-accent font-medium")}
              >
                Table
              </Link>
              <Link
                to={listHref(params, { view: "board", page: null })}
                data-testid="work-orders-view-board"
                className={cn("rounded px-2 py-0.5", view === "board" && "bg-accent font-medium")}
              >
                Board
              </Link>
            </div>
            <Link to={listHref(params, { assigneeId: "me", page: null })} className="rounded-md border border-border px-2 py-1 text-xs hover:bg-accent">
              My work orders
            </Link>
            <Link to="/ui/work-orders/new" data-testid="work-orders-new" className="rounded-md bg-primary px-3 py-1 text-[13px] font-medium text-primary-foreground hover:opacity-90">
              New
            </Link>
          </div>
        }
      />

      <form role="search" onSubmit={apply} className="mb-3 grid gap-2 rounded-lg border border-border bg-card p-3 sm:grid-cols-4">
        <Field id="work-orders-search" label="Search">
          <Input
            id="work-orders-search"
            data-testid="work-orders-search"
            type="search"
            name="q"
            placeholder="Words in title or details"
            value={draft.q}
            onChange={(e) => setDraft({ q: e.target.value })}
          />
        </Field>
        <Field id="work-orders-filter-status" label="Status">
          <Input
            id="work-orders-filter-status"
            data-testid="work-orders-filter-status"
            type="text"
            placeholder={statuses.join(" / ")}
            value={draft.status}
            onChange={(e) => setDraft({ status: e.target.value })}
          />
        </Field>
        <Field id="work-orders-filter-priority" label="Priority">
          <Input
            id="work-orders-filter-priority"
            data-testid="work-orders-filter-priority"
            type="text"
            placeholder="low / normal / urgent"
            value={draft.priority}
            onChange={(e) => setDraft({ priority: e.target.value })}
          />
        </Field>
        <Field id="work-orders-filter-locationId" label="Location">
          <Input
            id="work-orders-filter-locationId"
            data-testid="work-orders-filter-locationId"
            type="text"
            placeholder="Location id"
            value={draft.locationId}
            onChange={(e) => setDraft({ locationId: e.target.value })}
          />
        </Field>
        <Field id="work-orders-filter-assigneeId" label="Assignee">
          <Input
            id="work-orders-filter-assigneeId"
            data-testid="work-orders-filter-assigneeId"
            type="text"
            placeholder="user name, or me"
            value={draft.assigneeId}
            onChange={(e) => setDraft({ assigneeId: e.target.value })}
          />
        </Field>
        <Field id="work-orders-filter-dueBy-min" label="Due by from">
          <Input
            id="work-orders-filter-dueBy-min"
            data-testid="work-orders-filter-dueBy-min"
            type="text"
            placeholder="2031-04-10T00:00:00.000Z"
            value={draft.dueMin}
            onChange={(e) => setDraft({ dueMin: e.target.value })}
          />
        </Field>
        <Field id="work-orders-filter-dueBy-max" label="Due by to">
          <Input
            id="work-orders-filter-dueBy-max"
            data-testid="work-orders-filter-dueBy-max"
            type="text"
            placeholder="2031-04-10T00:00:00.000Z"
            value={draft.dueMax}
            onChange={(e) => setDraft({ dueMax: e.target.value })}
          />
        </Field>
        <div className="flex items-end gap-2">
          <Button type="submit" data-testid="work-orders-apply">
            Apply
          </Button>
          <Button type="button" variant="outline" data-testid="work-orders-clear-filters" onClick={clear}>
            Clear
          </Button>
        </div>
      </form>

      {error ? <Alert data-testid="work-orders-alert">{errorMessage(error)}</Alert> : null}
      {moveMutation.error ? <Alert data-testid="work-orders-alert">{errorMessage(moveMutation.error)}</Alert> : null}

      {list.isPending || locations.isPending ? (
        <Loading />
      ) : error ? null : view === "board" ? (
        <Board
          items={items}
          locationName={locationName}
          onMove={(id, move) => moveMutation.mutate({ id, move })}
          busy={moveMutation.isPending}
        />
      ) : items.length === 0 ? (
        <p data-testid="work-orders-empty" className="text-muted">
          No work orders match these filters.
        </p>
      ) : (
        <>
          <Table testId="work-orders-table">
            <thead>
              <tr>
                <Th>Number</Th>
                <Th>Location</Th>
                <Th>Title</Th>
                <Th>Priority</Th>
                <Th>Photo</Th>
                <Th>Status</Th>
                <Th>Reported by</Th>
                <Th>Assignee</Th>
                <Th>Created at</Th>
                <Th>Due by</Th>
                <Th>Closed at</Th>
                <Th>Comment count</Th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.id} data-testid={`work-orders-row-${row.id}`} className="transition-colors hover:bg-accent/60">
                  <Td>
                    <Link to={`/ui/work-orders/${row.id}`} className="font-medium text-primary hover:underline">
                      {row.number}
                    </Link>
                  </Td>
                  <Td>{locationName.get(row.locationId) ?? row.locationId}</Td>
                  <Td>{row.title}</Td>
                  <Td>
                    <Badge value={row.priority} />
                  </Td>
                  <Td>{row.photo ? <a href={`/files/${row.photo}`} className="text-primary hover:underline">Photo</a> : null}</Td>
                  <Td>{row.status}</Td>
                  <Td>{row.reportedBy}</Td>
                  <Td>{row.assigneeId}</Td>
                  <Td>{row.createdAt}</Td>
                  <Td>{row.dueBy}</Td>
                  <Td>{row.closedAt}</Td>
                  <Td>{row.commentCount}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div data-testid="work-orders-pagination" className="mt-3 flex items-center justify-end gap-2 text-xs">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => navigate(listHref(params, { page: page - 1 > 1 ? String(page - 1) : null }))}
            >
              Previous
            </Button>
            <span className="pf-pagination-status font-medium">Page {page}</span>
            <span className="text-muted">of {pages}</span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pages}
              onClick={() => navigate(listHref(params, { page: String(page + 1) }))}
            >
              Next
            </Button>
          </div>
        </>
      )}
    </>
  );
}

function Board({
  items,
  locationName,
  onMove,
  busy,
}: {
  items: WorkOrder[];
  locationName: Map<string, string>;
  onMove: (id: string, move: Move) => void;
  busy: boolean;
}) {
  return (
    <div data-testid="work-orders-board" className="grid gap-3 overflow-x-auto md:grid-cols-3 xl:grid-cols-6">
      {STATUSES.map((status) => {
        const column = items.filter((item) => item.status === status);
        return (
          <div key={status} data-testid={`work-orders-column-${status}`} className="flex min-w-48 flex-col gap-2 rounded-lg border border-border bg-card/60 p-2">
            <div className="flex items-center justify-between px-1 text-xs font-medium text-muted">
              <span>{status}</span>
              <span>{column.length}</span>
            </div>
            {column.map((item) => (
              <motion.div
                layout
                key={item.id}
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                data-testid={`work-orders-card-${item.id}`}
                className="grid gap-1.5 rounded-md border border-border bg-card p-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <Link to={`/ui/work-orders/${item.id}`} className="text-xs font-medium text-primary hover:underline">
                    {item.number}
                  </Link>
                  <Badge value={item.priority} />
                </div>
                <p className="text-[13px]">{item.title}</p>
                <p className="text-xs text-muted">
                  {locationName.get(item.locationId) ?? ""} · due {item.dueBy}
                </p>
                <div className="flex flex-wrap gap-1">
                  {MOVES_FROM[status].map((move) => (
                    <Button
                      key={move}
                      size="sm"
                      variant="outline"
                      data-testid={`work-orders-move-${item.id}-${move}`}
                      disabled={busy}
                      onClick={() => onMove(item.id, move)}
                    >
                      {MOVE_LABEL[move]}
                    </Button>
                  ))}
                </div>
              </motion.div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
