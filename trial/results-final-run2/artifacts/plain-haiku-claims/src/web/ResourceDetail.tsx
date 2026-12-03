import { Fragment, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, Box, Button, Paper, Skeleton, Stack, Typography } from '@mui/material';
import { api, errorMessage } from './api.ts';
import { CellValue } from './cells.tsx';
import { queryClient } from './queryClient.ts';
import { navigate } from './router.tsx';
import { RowsTable } from './RowsTable.tsx';
import {
  displayOf,
  labelOf,
  listColumns,
  resourceByPath,
  rowsOf,
  type Resource,
  type Row,
} from './resources.ts';

export function ResourceDetail({ resource, id }: { resource: Resource; id: string }) {
  const path = resource.path;
  const detail = useQuery({
    queryKey: ['detail', path, id],
    queryFn: () => api<Row>(`/${path}/${id}`),
  });
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const act = useMutation({
    mutationFn: (action: string) => api<Row>(`/${path}/${id}/${action}`, { method: 'POST' }),
    onMutate: () => setError(null),
    onSuccess: (row) => {
      queryClient.setQueryData(['detail', path, id], row);
      void queryClient.invalidateQueries();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: () => api<undefined>(`/${path}/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      navigate(`/ui/${path}`);
    },
    onError: (e) => {
      setConfirming(false);
      setError(errorMessage(e));
    },
  });

  if (detail.isPending) {
    return (
      <Stack spacing={2} aria-busy={true}>
        <Skeleton variant="rounded" height={48} />
        <Skeleton variant="rounded" height={240} />
      </Stack>
    );
  }
  if (detail.isError) {
    return (
      <Alert severity="error" data-testid={`${path}-alert`}>
        {errorMessage(detail.error)}
      </Alert>
    );
  }

  const row = detail.data;
  const pairs: { label: string; field: Resource['fields'][number] | null }[] = [
    { label: 'Id', field: null },
    ...resource.fields.map((f) => ({ label: f.label, field: f })),
  ];

  return (
    <Stack spacing={3}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap spacing={2}>
        <Typography variant="h4">{displayOf(resource, row) || id}</Typography>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          {resource.canEdit && (
            <Button variant="outlined" data-testid={`${path}-edit`} onClick={() => navigate(`/ui/${path}/${id}/edit`)}>
              Edit
            </Button>
          )}
          {resource.canDelete && (
            <Button color="error" variant="outlined" data-testid={`${path}-delete`} onClick={() => setConfirming(true)}>
              Delete
            </Button>
          )}
          {resource.actions.map((a) => (
            <Button
              key={a}
              variant="contained"
              data-testid={`${path}-action-${a}`}
              disabled={act.isPending}
              onClick={() => act.mutate(a)}
            >
              {labelOf(a)}
            </Button>
          ))}
        </Stack>
      </Stack>

      {error && (
        <Alert severity="error" data-testid={`${path}-alert`}>
          {error}
        </Alert>
      )}

      <Paper elevation={0} sx={{ p: 3, border: 1, borderColor: 'divider' }}>
        <Box
          component="dl"
          data-testid={`${path}-detail`}
          sx={{
            m: 0,
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: '220px 1fr' },
            columnGap: 3,
            rowGap: 1.5,
          }}
        >
          {pairs.map((p) => (
            <Fragment key={p.label}>
              <Box component="dt" sx={{ fontWeight: 600, color: 'text.secondary' }}>
                {p.label}
              </Box>
              <Box component="dd" sx={{ m: 0, wordBreak: 'break-word' }}>
                {p.field ? <CellValue field={p.field} row={row} /> : row.id}
              </Box>
            </Fragment>
          ))}
        </Box>
      </Paper>

      {resource.children.map((c) => {
        const child = resourceByPath(c.path);
        return child ? (
          <ChildTable key={c.path} parent={resource} parentId={id} childPath={c.path} parentField={c.parentField} />
        ) : null;
      })}

      {confirming && (
        <Box
          component="dialog"
          open
          aria-label={`Confirm delete of this ${resource.singular}`}
          sx={{
            position: 'fixed',
            inset: 0,
            m: 'auto',
            height: 'fit-content',
            width: 'min(420px, calc(100% - 32px))',
            borderRadius: 2,
            border: 1,
            borderColor: 'divider',
            bgcolor: 'background.paper',
            color: 'text.primary',
            p: 3,
            boxShadow: 8,
            zIndex: 1300,
          }}
        >
          <Typography variant="h6">{`Delete this ${resource.singular}?`}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1, mb: 2 }}>
            This cannot be undone.
          </Typography>
          <Stack direction="row" spacing={1} justifyContent="flex-end">
            <Button onClick={() => setConfirming(false)}>Cancel</Button>
            <Button
              color="error"
              variant="contained"
              data-testid={`${path}-confirm-delete`}
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Delete
            </Button>
          </Stack>
        </Box>
      )}
    </Stack>
  );
}

function ChildTable({
  parent,
  parentId,
  childPath,
  parentField,
}: {
  parent: Resource;
  parentId: string;
  childPath: string;
  parentField: string;
}) {
  const child = resourceByPath(childPath);
  const list = useQuery({
    queryKey: ['children', parent.path, parentId, childPath],
    queryFn: () => api<Row[]>(`/${parent.path}/${parentId}/${childPath}`),
  });
  if (!child) return null;
  const rows = rowsOf(list.data);
  return (
    <Box>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1.5 }}>
        <Typography variant="h5">{labelOf(childPath)}</Typography>
        <Button
          variant="outlined"
          data-testid={`${childPath}-new`}
          onClick={() => navigate(`/ui/${childPath}/new?${parentField}=${encodeURIComponent(parentId)}`)}
        >
          New
        </Button>
      </Stack>
      <Box aria-busy={list.isPending ? true : undefined}>
        {list.isPending && <Skeleton variant="rounded" height={44} />}
        {list.isError && <Typography color="error">{errorMessage(list.error)}</Typography>}
        {list.isSuccess && rows.length === 0 && (
          <Typography data-testid={`${childPath}-empty`} color="text.secondary">
            None yet.
          </Typography>
        )}
        {list.isSuccess && rows.length > 0 && (
          <RowsTable path={childPath} columns={listColumns(child, parentField)} rows={rows} />
        )}
      </Box>
    </Box>
  );
}
