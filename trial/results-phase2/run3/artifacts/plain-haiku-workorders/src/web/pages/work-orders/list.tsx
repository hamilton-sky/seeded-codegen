import { useEffect, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { api, messageOf } from '../../lib/api.ts';
import { BASE, Link, navigate, useRoute, withParams } from '../../lib/router.tsx';
import { useLocationOptions, useWorkOrderMove } from '../../lib/queries.ts';
import { labelOf, MOVE_LABEL, MOVES_FOR_STATUS, STATUS_LABEL } from '../../lib/format.ts';
import { cn } from '../../lib/utils.ts';
import {
  filtersFromParams,
  FILTER_FIELDS,
  useWorkOrderFilters,
  type FilterKey,
} from '../../stores/work-order-filters.ts';
import { Alert, Badge, Button, EmptyState, Field, Input, Loading, Pager } from '../../components/ui.tsx';
import { STATUSES, type Move, type Page, type WorkOrderRow } from '../../../shared/types.ts';

const PAGE_SIZE = 25;
const BOARD_SIZE = 100;

const COLUMNS = ['number', 'title', 'locationId', 'priority', 'status', 'assigneeId', 'reportedBy', 'createdAt', 'dueBy', 'closedAt', 'commentCount', 'photo'] as const;

const TEXT_FILTERS: { key: FilterKey; testId: string; label: string; placeholder: string }[] = [
  { key: 'status', testId: 'work-orders-filter-status', label: 'Status', placeholder: 'reported, in-progress, done…' },
  { key: 'priority', testId: 'work-orders-filter-priority', label: 'Priority', placeholder: 'low, normal or urgent' },
  { key: 'locationId', testId: 'work-orders-filter-locationId', label: 'Location', placeholder: 'location id' },
  { key: 'assigneeId', testId: 'work-orders-filter-assigneeId', label: 'Assignee id', placeholder: 'user name, or me' },
];

export function WorkOrdersList() {
  const route = useRoute();
  const params = new URLSearchParams(route.search);
  const view = params.get('view') === 'board' ? 'board' : 'table';
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const search = params.toString();

  const draft = useWorkOrderFilters((s) => s.draft);
  const setField = useWorkOrderFilters((s) => s.setField);
  const load = useWorkOrderFilters((s) => s.load);
  useEffect(() => {
    load(filtersFromParams(new URLSearchParams(search)));
  }, [search, load]);

  const apiParams = new URLSearchParams();
  for (const key of FILTER_FIELDS) {
    const value = params.get(key);
    if (value) apiParams.set(key, value);
  }
  if (view === 'board') {
    apiParams.set('limit', String(BOARD_SIZE));
  } else {
    apiParams.set('limit', String(PAGE_SIZE));
    apiParams.set('offset', String((page - 1) * PAGE_SIZE));
  }
  const qs = apiParams.toString();

  const list = useQuery({
    queryKey: ['work-orders', 'list', qs],
    queryFn: () => api<Page<WorkOrderRow>>('GET', `/work-orders?${qs}`),
  });
  const locations = useLocationOptions();
  const move = useWorkOrderMove();

  const locationName = (id: string) => locations.data?.items.find((l) => l.id === id)?.name ?? id;

  const apply = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const changes: Record<string, string | null> = { page: null };
    for (const key of FILTER_FIELDS) changes[key] = draft[key].trim() || null;
    navigate(withParams(changes));
  };

  const clear = () => {
    const changes: Record<string, string | null> = { page: null };
    for (const key of FILTER_FIELDS) changes[key] = null;
    navigate(withParams(changes));
  };

  const error = list.error ?? move.error;

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">Work orders</h1>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-border bg-card p-0.5 text-xs">
            <Link
              to={withParams({ view: null, page: null })}
              aria-current={view === 'table' ? 'page' : undefined}
              className={cn('rounded px-2 py-1', view === 'table' && 'bg-muted font-semibold')}
            >
              Table
            </Link>
            <Link
              to={withParams({ view: 'board', page: null })}
              aria-current={view === 'board' ? 'page' : undefined}
              className={cn('rounded px-2 py-1', view === 'board' && 'bg-muted font-semibold')}
            >
              Board
            </Link>
          </div>
          <Button variant="outline" data-testid="work-orders-mine" onClick={() => navigate(withParams({ assigneeId: 'me', page: null }))}>
            Mine
          </Button>
          <Button data-testid="work-orders-new" onClick={() => navigate(`${BASE}/work-orders/new`)}>
            New
          </Button>
        </div>
      </div>

      <form
        role="search"
        onSubmit={apply}
        data-testid="work-orders-filters"
        className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-card p-3 md:grid-cols-4"
      >
        <div className="col-span-2 md:col-span-4">
          <Field id="work-orders-search" label="Search">
            <Input
              id="work-orders-search"
              data-testid="work-orders-search"
              type="search"
              placeholder="Words in the title or details"
              value={draft.q}
              onChange={(e) => setField('q', e.target.value)}
            />
          </Field>
        </div>
        {TEXT_FILTERS.map((f) => (
          <Field key={f.key} id={f.testId} label={f.label}>
            <Input
              id={f.testId}
              data-testid={f.testId}
              placeholder={f.placeholder}
              value={draft[f.key]}
              onChange={(e) => setField(f.key, e.target.value)}
            />
          </Field>
        ))}
        <Field id="work-orders-filter-dueBy-min" label={`${labelOf('dueBy')} from`}>
          <Input
            id="work-orders-filter-dueBy-min"
            data-testid="work-orders-filter-dueBy-min"
            placeholder="2031-04-10T00:00:00.000Z"
            value={draft['dueBy.gte']}
            onChange={(e) => setField('dueBy.gte', e.target.value)}
          />
        </Field>
        <Field id="work-orders-filter-dueBy-max" label={`${labelOf('dueBy')} to`}>
          <Input
            id="work-orders-filter-dueBy-max"
            data-testid="work-orders-filter-dueBy-max"
            placeholder="2031-04-11T00:00:00.000Z"
            value={draft['dueBy.lt']}
            onChange={(e) => setField('dueBy.lt', e.target.value)}
          />
        </Field>
        <div className="col-span-2 flex items-end justify-end gap-2 md:col-span-4">
          <Button variant="outline" data-testid="work-orders-clear-filters" onClick={clear}>
            Clear
          </Button>
          <Button type="submit">Apply</Button>
        </div>
      </form>

      {error ? <Alert testId="work-orders-alert">{messageOf(error)}</Alert> : null}

      <div aria-busy={list.isFetching ? true : undefined}>
        {list.isPending ? <Loading /> : null}
        {list.data && view === 'table' ? (
          list.data.items.length === 0 ? (
            <EmptyState testId="work-orders-empty">No work orders here. If filters are set, use Clear to see them all.</EmptyState>
          ) : (
            <>
              <div className="overflow-x-auto rounded-lg border border-border bg-card">
                <table data-testid="work-orders-table" className="w-full text-left text-xs">
                  <thead className="bg-muted text-muted-foreground">
                    <tr>
                      {COLUMNS.map((c) => (
                        <th key={c} className="whitespace-nowrap px-2 py-1.5 font-medium">
                          {labelOf(c)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {list.data.items.map((row) => (
                      <tr key={row.id} data-testid={`work-orders-row-${row.id}`} className="border-t border-border hover:bg-muted/50">
                        <td className="px-2 py-1.5">
                          <Link to={`${BASE}/work-orders/${row.id}`} className="font-medium text-primary hover:underline">
                            {row.number}
                          </Link>
                        </td>
                        <td className="px-2 py-1.5">{row.title}</td>
                        <td className="px-2 py-1.5">{locationName(row.locationId)}</td>
                        <td className="px-2 py-1.5">{row.priority}</td>
                        <td className="px-2 py-1.5">{row.status}</td>
                        <td className="px-2 py-1.5">{row.assigneeId ?? ''}</td>
                        <td className="px-2 py-1.5">{row.reportedBy}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{row.createdAt}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{row.dueBy}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{row.closedAt ?? ''}</td>
                        <td className="px-2 py-1.5">{row.commentCount}</td>
                        <td className="px-2 py-1.5">
                          {row.photo ? (
                            <a href={`/files/${row.photo}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                              Photo
                            </a>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pager testId="work-orders-pagination" page={page} pageSize={PAGE_SIZE} total={list.data.total} />
            </>
          )
        ) : null}
        {list.data && view === 'board' ? (
          <Board items={list.data.items} locationName={locationName} onMove={(id, m) => move.mutate({ id, move: m })} pending={move.isPending} />
        ) : null}
      </div>
    </motion.div>
  );
}

function Board({
  items,
  locationName,
  onMove,
  pending,
}: {
  items: WorkOrderRow[];
  locationName: (id: string) => string;
  onMove: (id: string, move: Move) => void;
  pending: boolean;
}) {
  return (
    <div data-testid="work-orders-board" className="grid gap-2 md:grid-cols-3 xl:grid-cols-6">
      {STATUSES.map((status) => {
        const column = items.filter((w) => w.status === status);
        return (
          <section key={status} aria-label={STATUS_LABEL[status]} className="flex min-h-32 flex-col gap-2 rounded-lg border border-border bg-card p-2">
            <h2 className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {STATUS_LABEL[status]}
              <Badge>{column.length}</Badge>
            </h2>
            {column.map((w) => (
              <motion.article
                key={w.id}
                data-testid={`work-orders-card-${w.id}`}
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.15 }}
                className="rounded-md border border-border bg-background p-2 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <Link to={`${BASE}/work-orders/${w.id}`} className="font-medium text-primary hover:underline">
                    {w.number}
                  </Link>
                  <Badge>{w.priority}</Badge>
                </div>
                <div className="mt-1 text-sm">{w.title}</div>
                <div className="mt-1 text-muted-foreground">
                  {locationName(w.locationId)} · due {w.dueBy}
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {MOVES_FOR_STATUS[status].map((m) => (
                    <Button
                      key={m}
                      size="sm"
                      variant={m === 'cancel' ? 'outline' : 'default'}
                      data-testid={`work-orders-move-${w.id}-${m}`}
                      disabled={pending}
                      onClick={() => onMove(w.id, m)}
                    >
                      {MOVE_LABEL[m]}
                    </Button>
                  ))}
                </div>
              </motion.article>
            ))}
          </section>
        );
      })}
    </div>
  );
}
