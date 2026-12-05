import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Link,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { api, errorMessage, type Page } from './api.ts';
import { linkTo, navigate, useLocation } from './router.ts';
import { draftStores } from './stores.ts';
import { fieldSx } from './theme.tsx';
import {
  MINUTE_OPTIONS,
  RESOURCES,
  refPaths,
  type Field,
  type FilterDef,
  type Option,
  type Path,
  type Resource,
} from './resources.ts';

type Row = Record<string, unknown>;

interface Names {
  name: (path: Path, id: string) => string;
  options: (path: Path) => Row[];
}

function displayName(path: Path, row: Row): string {
  const field = RESOURCES[path].nameField;
  return field ? String(row[field] ?? row.id) : String(row.id);
}

// Looks up the names of rows of other resources, for reference cells and selects.
function useNames(paths: Path[]): Names {
  const results = useQueries({
    queries: paths.map((path) => ({
      queryKey: [path, 'all'],
      queryFn: () => api<Page<Row>>('GET', `/${path}?limit=200`),
    })),
  });
  return {
    name: (path, id) => {
      const row = results[paths.indexOf(path)]?.data?.items.find((r) => r.id === id);
      return row ? displayName(path, row) : id;
    },
    options: (path) => results[paths.indexOf(path)]?.data?.items ?? [],
  };
}

const lisbonFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Lisbon',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

// Shows a UTC time in Lisbon time, as 2031-04-10 10:30.
function lisbon(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : lisbonFormat.format(date).replace(',', '');
}

function cellText(field: Field, row: Row, names: Names): string {
  const value = row[field.name];
  if (value === null || value === undefined || value === '') return '';
  if (field.kind === 'ref' && field.ref) return names.name(field.ref, String(value));
  if (field.kind === 'datetime') return lisbon(String(value));
  return String(value);
}

export function FadeIn({ children }: { children: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
      {children}
    </motion.div>
  );
}

function Busy() {
  return (
    <Box aria-busy="true" sx={{ display: 'grid', placeItems: 'center', py: 6 }}>
      <CircularProgress />
    </Box>
  );
}

interface ControlProps {
  id: string;
  label: string;
  type: 'text' | 'email' | 'textarea' | 'select';
  options?: Option[];
  emptyText?: string;
  help?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}

// One labelled form control: a native input, textarea or select.
function Control(p: ControlProps) {
  const errorId = `${p.id}-error`;
  const handle = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    p.onChange(e.target.value);
  const shared = {
    id: p.id,
    'data-testid': p.id,
    value: p.value,
    onChange: handle,
    'aria-invalid': p.error ? true : undefined,
    'aria-describedby': p.error ? errorId : undefined,
    sx: fieldSx,
  };
  return (
    <Box sx={{ display: 'grid', gap: 0.5 }}>
      <Typography component="label" htmlFor={p.id} variant="body2" sx={{ fontWeight: 600 }}>
        {p.label}
      </Typography>
      {p.type === 'textarea' && <Box component="textarea" rows={4} {...shared} />}
      {p.type === 'select' && (
        <Box component="select" {...shared}>
          <option value="">{p.emptyText ?? ''}</option>
          {(p.options ?? []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.text}
            </option>
          ))}
        </Box>
      )}
      {(p.type === 'text' || p.type === 'email') && <Box component="input" type={p.type} {...shared} />}
      {p.help && (
        <Typography variant="caption" color="text.secondary">
          {p.help}
        </Typography>
      )}
      {p.error && (
        <Typography id={errorId} variant="body2" color="error">
          {p.error}
        </Typography>
      )}
    </Box>
  );
}

type FieldProps = Omit<ControlProps, 'value' | 'onChange' | 'error'>;

function fieldProps(path: Path, f: Field, names: Names): FieldProps {
  const id = `${path}-field-${f.name}`;
  const base = { id, label: f.label, help: f.help };
  if (f.kind === 'choice') return { ...base, type: 'select', options: f.options ?? [] };
  if (f.kind === 'minutes') return { ...base, type: 'select', options: MINUTE_OPTIONS };
  if (f.kind === 'ref') {
    const options = f.ref ? names.options(f.ref).map((r) => ({ value: String(r.id), text: displayName(f.ref!, r) })) : [];
    return { ...base, type: 'select', options };
  }
  if (f.kind === 'textarea') return { ...base, type: 'textarea' };
  if (f.kind === 'email') return { ...base, type: 'email' };
  return { ...base, type: 'text' };
}

interface FilterControl extends FieldProps {
  param: string;
}

// A filter becomes one control, or two for a range (from and to).
function filterControls(path: Path, f: FilterDef, names: Names): FilterControl[] {
  if (f.kind === 'range') {
    return [
      { param: f.min ?? '', id: `${path}-filter-${f.key}-min`, label: `${f.label} from`, type: 'text' },
      { param: f.max ?? '', id: `${path}-filter-${f.key}-max`, label: `${f.label} to`, type: 'text' },
    ];
  }
  const id = `${path}-filter-${f.key}`;
  if (f.kind === 'ref') {
    const options = f.ref ? names.options(f.ref).map((r) => ({ value: String(r.id), text: displayName(f.ref!, r) })) : [];
    return [{ param: f.key, id, label: f.label, type: 'select', options }];
  }
  return [{ param: f.key, id, label: f.label, type: 'select', options: f.options ?? [] }];
}

// Form values as the API expects them: empty optional fields become null.
function toPayload(fields: Field[], values: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const raw = (values[f.name] ?? '').trim();
    if (f.kind === 'minutes') out[f.name] = raw === '' ? undefined : Number(raw);
    else if (raw === '') out[f.name] = f.optional ? null : '';
    else out[f.name] = raw;
  }
  return out;
}

export function ListPage({ res }: { res: Resource }) {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const limit = 20;
  const offset = (page - 1) * limit;
  const names = useNames(refPaths(res));
  const store = draftStores[res.path];
  const drafts = store((s) => s.values);
  const setDraft = store((s) => s.setValue);
  const replaceDrafts = store((s) => s.replace);
  const controls = res.filters.flatMap((f) => filterControls(res.path, f, names));
  const hasFilters = controls.some((c) => params.get(c.param));

  // The filter form starts from what the URL says.
  useEffect(() => {
    const next: Record<string, string> = {};
    for (const c of controls) {
      const value = params.get(c.param);
      if (value) next[c.param] = value;
    }
    replaceDrafts(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const query = useQuery({
    queryKey: [res.path, 'list', search, page],
    queryFn: () => {
      const q = new URLSearchParams(search);
      q.delete('page');
      q.set('limit', String(limit));
      q.set('offset', String(offset));
      return api<Page<Row>>('GET', `/${res.path}?${q.toString()}`);
    },
  });

  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const cols = res.columns
    .map((name) => res.fields.find((f) => f.name === name))
    .filter((f): f is Field => f !== undefined);

  const goPage = (n: number) => {
    const q = new URLSearchParams(search);
    q.set('page', String(n));
    navigate(`/ui/${res.path}?${q.toString()}`);
  };

  const applyFilters = (e: FormEvent) => {
    e.preventDefault();
    const q = new URLSearchParams();
    for (const c of controls) {
      const value = (drafts[c.param] ?? '').trim();
      if (value) q.set(c.param, value);
    }
    const s = q.toString();
    navigate(`/ui/${res.path}${s ? `?${s}` : ''}`);
  };

  const clearFilters = () => {
    replaceDrafts({});
    navigate(`/ui/${res.path}`);
  };

  return (
    <FadeIn>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, mb: 2, flexWrap: 'wrap' }}>
        <Typography variant="h5" component="h1">
          {res.title}
        </Typography>
        <Button
          variant="contained"
          href={`/ui/${res.path}/new`}
          onClick={linkTo(`/ui/${res.path}/new`)}
          data-testid={`${res.path}-new`}
        >
          New
        </Button>
      </Box>

      {res.filters.length > 0 && (
        <Box
          component="form"
          onSubmit={applyFilters}
          sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'flex-end', mb: 2 }}
        >
          {controls.map((c) => (
            <Box key={c.param} sx={{ minWidth: 180 }}>
              <Control
                id={c.id}
                label={c.label}
                type={c.type}
                options={c.options}
                emptyText="Any"
                value={drafts[c.param] ?? ''}
                onChange={(v) => setDraft(c.param, v)}
              />
            </Box>
          ))}
          <Button type="submit" variant="outlined">
            Apply
          </Button>
          <Button type="button" onClick={clearFilters} data-testid={`${res.path}-clear-filters`}>
            Clear
          </Button>
        </Box>
      )}

      {query.isPending && !query.error && <Busy />}

      {query.error && (
        <Alert severity="error" data-testid={`${res.path}-alert`} sx={{ mb: 2 }}>
          {errorMessage(query.error)}
        </Alert>
      )}

      {query.data && items.length === 0 && (
        <Paper sx={{ p: 3 }} data-testid={`${res.path}-empty`}>
          <Typography>
            {hasFilters ? `No ${res.title.toLowerCase()} match these filters.` : `No ${res.title.toLowerCase()} yet.`}
          </Typography>
        </Paper>
      )}

      {query.data && items.length > 0 && (
        <TableContainer component={Paper}>
          <Table size="small" data-testid={`${res.path}-table`}>
            <TableHead>
              <TableRow>
                {cols.map((f) => (
                  <TableCell key={f.name}>{f.label}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((row) => {
                const id = String(row.id);
                return (
                  <TableRow key={id} hover data-testid={`${res.path}-row-${id}`}>
                    {cols.map((f, i) => (
                      <TableCell key={f.name}>
                        {i === 0 ? (
                          <Link href={`/ui/${res.path}/${id}`} onClick={linkTo(`/ui/${res.path}/${id}`)}>
                            {cellText(f, row, names)}
                          </Link>
                        ) : (
                          cellText(f, row, names)
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Box
        data-testid={`${res.path}-pagination`}
        sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 2, mt: 2 }}
      >
        <Button disabled={page <= 1} onClick={() => goPage(page - 1)}>
          Previous
        </Button>
        <Typography className="pf-pagination-status" variant="body2">
          Page {page}
        </Typography>
        <Button disabled={offset + limit >= total} onClick={() => goPage(page + 1)}>
          Next
        </Button>
      </Box>
    </FadeIn>
  );
}

export function DetailPage({ res, id }: { res: Resource; id: string }) {
  const qc = useQueryClient();
  const names = useNames(refPaths(res));
  const query = useQuery({
    queryKey: [res.path, 'detail', id],
    queryFn: () => api<Row>('GET', `/${res.path}/${id}`),
  });
  const [actionError, setActionError] = useState<string>();
  const dialog = useRef<HTMLDialogElement>(null);

  const act = useMutation({
    mutationFn: (name: string) => api<Row>('POST', `/${res.path}/${id}/${name}`),
    onSuccess: (row) => {
      setActionError(undefined);
      qc.setQueryData([res.path, 'detail', id], row);
      void qc.invalidateQueries({ queryKey: [res.path, 'list'] });
    },
    onError: (e) => setActionError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: () => api<void>('DELETE', `/${res.path}/${id}`),
    onSuccess: () => {
      dialog.current?.close();
      qc.removeQueries({ queryKey: [res.path, 'detail', id] });
      void qc.invalidateQueries({ queryKey: [res.path] });
      navigate(`/ui/${res.path}`);
    },
    onError: (e) => {
      dialog.current?.close();
      setActionError(errorMessage(e));
    },
  });

  if (query.isPending) return <Busy />;
  if (query.error) {
    return (
      <Alert severity="error" data-testid={`${res.path}-alert`}>
        {errorMessage(query.error)}
      </Alert>
    );
  }
  const row = query.data;
  if (!row) return null;

  const dt = { fontWeight: 600 } as const;
  return (
    <FadeIn>
      <Typography variant="h5" component="h1" sx={{ mb: 2 }}>
        {res.singular}
      </Typography>

      {actionError && (
        <Alert severity="error" data-testid={`${res.path}-alert`} sx={{ mb: 2 }}>
          {actionError}
        </Alert>
      )}

      <Box
        component="dl"
        data-testid={`${res.path}-detail`}
        sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: 1, columnGap: 3, m: 0, mb: 3 }}
      >
        <Box component="dt" sx={dt}>
          Id
        </Box>
        <Box component="dd" sx={{ m: 0 }}>
          {id}
        </Box>
        {res.fields.map((f) => (
          <Fragment key={f.name}>
            <Box component="dt" sx={dt}>
              {f.label}
            </Box>
            <Box component="dd" sx={{ m: 0 }}>
              {cellText(f, row, names)}
            </Box>
          </Fragment>
        ))}
      </Box>

      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <Button
          variant="contained"
          href={`/ui/${res.path}/${id}/edit`}
          onClick={linkTo(`/ui/${res.path}/${id}/edit`)}
          data-testid={`${res.path}-edit`}
        >
          Edit
        </Button>
        {res.canDelete && (
          <Button
            color="error"
            variant="outlined"
            data-testid={`${res.path}-delete`}
            onClick={() => dialog.current?.showModal()}
          >
            Delete
          </Button>
        )}
        {res.actions.map((a) => (
          <Button
            key={a.name}
            variant="outlined"
            data-testid={`${res.path}-action-${a.name}`}
            disabled={act.isPending}
            onClick={() => {
              setActionError(undefined);
              act.mutate(a.name);
            }}
          >
            {a.label}
          </Button>
        ))}
        <Button href={`/ui/${res.path}`} onClick={linkTo(`/ui/${res.path}`)}>
          Back to list
        </Button>
      </Box>

      {res.canDelete && (
        <dialog ref={dialog} style={{ border: 'none', padding: 0, background: 'transparent', maxWidth: 440 }}>
          <Box sx={{ bgcolor: 'background.paper', color: 'text.primary', p: 3, borderRadius: 3, boxShadow: 6 }}>
            <Typography variant="h6" gutterBottom>
              Delete this {res.singular.toLowerCase()}?
            </Typography>
            <Typography variant="body2" sx={{ mb: 2 }}>
              This cannot be undone.
            </Typography>
            <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
              <Button onClick={() => dialog.current?.close()}>Keep it</Button>
              <Button
                variant="contained"
                color="error"
                data-testid={`${res.path}-confirm-delete`}
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
              >
                Delete
              </Button>
            </Box>
          </Box>
        </dialog>
      )}
    </FadeIn>
  );
}

export function FormPage({ res, id }: { res: Resource; id?: string }) {
  const query = useQuery({
    queryKey: [res.path, 'detail', id ?? ''],
    queryFn: () => api<Row>('GET', `/${res.path}/${id}`),
    enabled: id !== undefined,
  });

  if (id !== undefined) {
    if (query.isPending) return <Busy />;
    if (query.error) {
      return (
        <Alert severity="error" data-testid={`${res.path}-alert`}>
          {errorMessage(query.error)}
        </Alert>
      );
    }
  }
  return <FormBody key={id ?? 'new'} res={res} row={query.data} />;
}

function FormBody({ res, row }: { res: Resource; row?: Row }) {
  const qc = useQueryClient();
  const names = useNames(refPaths(res));
  const writable = res.fields.filter((f) => f.writable !== false);
  const [values, setValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const f of writable) {
      const current = row?.[f.name];
      init[f.name] = current === null || current === undefined ? '' : String(current);
    }
    return init;
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      row
        ? api<Row>('PATCH', `/${res.path}/${String(row.id)}`, payload)
        : api<Row>('POST', `/${res.path}`, payload),
    onSuccess: (saved) => {
      const savedId = String(saved.id);
      qc.setQueryData([res.path, 'detail', savedId], saved);
      void qc.invalidateQueries({ queryKey: [res.path] });
      navigate(`/ui/${res.path}/${savedId}`);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(undefined);
    const payload = toPayload(writable, values);
    const parsed = res.schema.safeParse(payload);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      let general: string | undefined;
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? '');
        if (field && writable.some((f) => f.name === field)) next[field] ??= issue.message;
        else general ??= issue.message;
      }
      setErrors(next);
      setFormError(general);
      return;
    }
    setErrors({});
    save.mutate(payload);
  };

  const cancelTo = row ? `/ui/${res.path}/${String(row.id)}` : `/ui/${res.path}`;

  return (
    <FadeIn>
      <Typography variant="h5" component="h1" sx={{ mb: 2 }}>
        {row ? `Edit ${res.singular.toLowerCase()}` : `New ${res.singular.toLowerCase()}`}
      </Typography>
      <Box component="form" noValidate onSubmit={submit} sx={{ display: 'grid', gap: 2, maxWidth: 560 }}>
        {writable.map((f) => (
          <Control
            key={f.name}
            {...fieldProps(res.path, f, names)}
            value={values[f.name] ?? ''}
            onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))}
            error={errors[f.name]}
          />
        ))}
        {formError && (
          <Alert severity="error" data-testid={`${res.path}-form-error`}>
            {formError}
          </Alert>
        )}
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button type="submit" variant="contained" data-testid={`${res.path}-submit`} disabled={save.isPending}>
            {row ? 'Save' : 'Create'}
          </Button>
          <Button href={cancelTo} onClick={linkTo(cancelTo)}>
            Cancel
          </Button>
        </Box>
      </Box>
    </FadeIn>
  );
}
