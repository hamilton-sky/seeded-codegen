import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { api, messageOf } from '../../lib/api.ts';
import { BASE, Link, navigate, useRoute } from '../../lib/router.tsx';
import { labelOf } from '../../lib/format.ts';
import { Alert, Button, EmptyState, Loading, Pager } from '../../components/ui.tsx';
import type { LocationRow, Page } from '../../../shared/types.ts';

const PAGE_SIZE = 25;
const COLUMNS = ['name', 'floor', 'openCount'] as const;

export function LocationsList() {
  const route = useRoute();
  const params = new URLSearchParams(route.search);
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);

  const list = useQuery({
    queryKey: ['locations', 'list', page],
    queryFn: () => api<Page<LocationRow>>('GET', `/locations?limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`),
  });

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }} className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">Locations</h1>
        <Button data-testid="locations-new" onClick={() => navigate(`${BASE}/locations/new`)}>
          New
        </Button>
      </div>

      {list.isError ? <Alert testId="locations-alert">{messageOf(list.error)}</Alert> : null}

      <div aria-busy={list.isFetching ? true : undefined}>
        {list.isPending ? <Loading /> : null}
        {list.data && list.data.items.length === 0 ? (
          <EmptyState testId="locations-empty">No locations yet.</EmptyState>
        ) : null}
        {list.data && list.data.items.length > 0 ? (
          <>
            <div className="overflow-x-auto rounded-lg border border-border bg-card">
              <table data-testid="locations-table" className="w-full text-left text-xs">
                <thead className="bg-muted text-muted-foreground">
                  <tr>
                    {COLUMNS.map((c) => (
                      <th key={c} className="px-2 py-1.5 font-medium">
                        {labelOf(c)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((row) => (
                    <tr key={row.id} data-testid={`locations-row-${row.id}`} className="border-t border-border hover:bg-muted/50">
                      <td className="px-2 py-1.5">
                        <Link to={`${BASE}/locations/${row.id}`} className="font-medium text-primary hover:underline">
                          {row.name}
                        </Link>
                      </td>
                      <td className="px-2 py-1.5">{row.floor}</td>
                      <td className="px-2 py-1.5">{row.openCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager testId="locations-pagination" page={page} pageSize={PAGE_SIZE} total={list.data.total} />
          </>
        ) : null}
      </div>
    </motion.div>
  );
}
