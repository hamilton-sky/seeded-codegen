import { useEffect, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Box, Button, Paper, Skeleton, Stack, Typography } from '@mui/material';
import { api, errorMessage } from './api.ts';
import { createDraftStore } from './draft.ts';
import { FieldFrame, TextBox } from './fields.tsx';
import { navigate, useLocation } from './router.tsx';
import { RowsTable } from './RowsTable.tsx';
import { PAGE_SIZE, labelOf, listColumns, rowsOf, type ListPayload, type Resource } from './resources.ts';

export function ResourceList({ resource }: { resource: Resource }) {
  const path = resource.path;
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const filters = resource.fields.filter((f) => f.filter);

  const query = new URLSearchParams();
  for (const f of filters) {
    const v = params.get(f.name);
    if (v) query.set(f.name, v);
  }
  if (resource.paginated) {
    query.set('limit', String(PAGE_SIZE));
    query.set('offset', String((page - 1) * PAGE_SIZE));
  }
  const suffix = query.toString() ? `?${query.toString()}` : '';

  const list = useQuery({
    queryKey: ['list', path, suffix],
    queryFn: () => api<ListPayload>(`/${path}${suffix}`),
  });

  const [useDraft] = useState(createDraftStore);
  const draft = useDraft((s) => s.values);
  const setDraft = useDraft((s) => s.set);
  useEffect(() => {
    useDraft.getState().reset(Object.fromEntries(filters.map((f) => [f.name, params.get(f.name) ?? ''])));
    // Only the URL's search matters here; filters are read from it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const apply = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const next = new URLSearchParams();
    for (const f of filters) {
      const v = (useDraft.getState().values[f.name] ?? '').trim();
      if (v) next.set(f.name, v);
    }
    const s = next.toString();
    navigate(`${pathname}${s ? `?${s}` : ''}`);
  };

  const goToPage = (n: number) => {
    const next = new URLSearchParams(search);
    next.set('page', String(n));
    navigate(`${pathname}?${next.toString()}`);
  };

  const rows = rowsOf(list.data);
  const total = list.data && !Array.isArray(list.data) ? list.data.total : rows.length;
  const columns = listColumns(resource);

  return (
    <Stack spacing={3}>
      <Stack direction="row" alignItems="center" justifyContent="space-between">
        <Typography variant="h4">{labelOf(path)}</Typography>
        <Button variant="contained" data-testid={`${path}-new`} onClick={() => navigate(`/ui/${path}/new`)}>
          New
        </Button>
      </Stack>

      {filters.length > 0 && (
        <Paper component="form" onSubmit={apply} elevation={0} sx={{ p: 2, border: 1, borderColor: 'divider' }}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems={{ md: 'flex-end' }}>
            {filters.map((f) => (
              <Box key={f.name} sx={{ flex: 1, minWidth: 0 }}>
                <FieldFrame id={`${path}-filter-${f.name}`} label={f.label}>
                  <TextBox
                    id={`${path}-filter-${f.name}`}
                    testid={`${path}-filter-${f.name}`}
                    value={draft[f.name] ?? ''}
                    onChange={(v) => setDraft(f.name, v)}
                  />
                </FieldFrame>
              </Box>
            ))}
            <Button type="submit" variant="outlined" sx={{ mb: 2.5, height: 42 }}>
              Apply
            </Button>
          </Stack>
        </Paper>
      )}

      <Box aria-busy={list.isPending ? true : undefined}>
        {list.isPending && (
          <Stack spacing={1}>
            <Skeleton variant="rounded" height={44} />
            <Skeleton variant="rounded" height={44} />
            <Skeleton variant="rounded" height={44} />
          </Stack>
        )}
        {list.isError && (
          <Alert severity="error" data-testid={`${path}-alert`}>
            {errorMessage(list.error)}
          </Alert>
        )}
        {list.isSuccess && rows.length === 0 && (
          <Typography data-testid={`${path}-empty`} color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
            Nothing here yet.
          </Typography>
        )}
        {list.isSuccess && rows.length > 0 && <RowsTable path={path} columns={columns} rows={rows} />}
      </Box>

      {resource.paginated && list.isSuccess && (
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          data-testid={`${path}-pagination`}
        >
          <Button disabled={page <= 1} onClick={() => goToPage(page - 1)}>
            Previous
          </Button>
          <Typography className="pf-pagination-status" color="text.secondary">
            {`Page ${page}`}
          </Typography>
          <Button disabled={page * PAGE_SIZE >= total} onClick={() => goToPage(page + 1)}>
            Next
          </Button>
        </Stack>
      )}
    </Stack>
  );
}
