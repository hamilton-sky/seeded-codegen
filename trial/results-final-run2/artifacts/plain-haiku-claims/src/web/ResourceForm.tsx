import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, Box, Button, Paper, Skeleton, Stack, Typography } from '@mui/material';
import { api, errorMessage } from './api.ts';
import { createDraftStore } from './draft.ts';
import { FieldFrame, SelectBox, TextBox } from './fields.tsx';
import { RefValue } from './cells.tsx';
import { queryClient } from './queryClient.ts';
import { navigate, useLocation } from './router.tsx';
import { buildPayload } from './validate.ts';
import {
  displayOf,
  optionsPath,
  resourceByPath,
  rowsOf,
  stringsFrom,
  type Field,
  type ListPayload,
  type Resource,
  type Row,
} from './resources.ts';

export function ResourceForm({ resource, id }: { resource: Resource; id: string | null }) {
  const path = resource.path;
  const isEdit = id !== null;
  const { search } = useLocation();
  const [useDraft] = useState(createDraftStore);
  const values = useDraft((s) => s.values);
  const setValue = useDraft((s) => s.set);

  const [seeded, setSeeded] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const existing = useQuery({
    queryKey: ['detail', path, id ?? ''],
    queryFn: () => api<Row>(`/${path}/${id}`),
    enabled: isEdit,
  });

  useEffect(() => {
    if (seeded) return;
    if (isEdit) {
      if (existing.data) {
        useDraft.getState().reset(stringsFrom(resource, existing.data));
        setSeeded(true);
      }
      return;
    }
    // A new row can be started from a parent, e.g. /ui/claims/new?policyId=<id>.
    const prefill = new URLSearchParams(search);
    const init: Record<string, string> = {};
    for (const f of resource.fields) {
      const v = f.kind === 'ref' ? prefill.get(f.name) : null;
      if (v) init[f.name] = v;
    }
    useDraft.getState().reset(init);
    setSeeded(true);
  }, [existing.data, seeded, isEdit]);

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      isEdit
        ? api<Row>(`/${path}/${id}`, { method: 'PATCH', body: payload })
        : api<Row>(`/${path}`, { method: 'POST', body: payload }),
    onSuccess: (row) => {
      setFormError(null);
      queryClient.setQueryData(['detail', path, row.id], row);
      void queryClient.invalidateQueries();
      navigate(`/ui/${path}/${row.id}`);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);
    const { errors, payload } = buildPayload(resource, useDraft.getState().values, isEdit);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    save.mutate(payload);
  };

  if (isEdit && existing.isError) {
    return (
      <Alert severity="error" data-testid={`${path}-alert`}>
        {errorMessage(existing.error)}
      </Alert>
    );
  }
  if (!seeded) {
    return (
      <Stack spacing={2} aria-busy={true}>
        <Skeleton variant="rounded" height={48} />
        <Skeleton variant="rounded" height={48} />
        <Skeleton variant="rounded" height={48} />
      </Stack>
    );
  }

  return (
    <Paper elevation={0} sx={{ p: { xs: 2, sm: 3 }, border: 1, borderColor: 'divider', maxWidth: 720 }}>
      <Typography variant="h4" sx={{ mb: 3 }}>
        {isEdit ? `Edit ${resource.singular}` : `New ${resource.singular}`}
      </Typography>
      <Box component="form" noValidate onSubmit={submit}>
        {resource.fields
          .filter((f) => f.kind !== 'computed')
          .map((f) => (
            <FormField
              key={f.name}
              resource={resource}
              field={f}
              isEdit={isEdit}
              value={values[f.name] ?? ''}
              error={fieldErrors[f.name]}
              onChange={(v) => setValue(f.name, v)}
            />
          ))}
        {formError && (
          <Alert severity="error" data-testid={`${path}-form-error`} sx={{ mb: 2 }}>
            {formError}
          </Alert>
        )}
        <Button type="submit" variant="contained" data-testid={`${path}-submit`} disabled={save.isPending}>
          {isEdit ? 'Save' : 'Create'}
        </Button>
      </Box>
    </Paper>
  );
}

function FormField({
  resource,
  field,
  isEdit,
  value,
  error,
  onChange,
}: {
  resource: Resource;
  field: Field;
  isEdit: boolean;
  value: string;
  error?: string;
  onChange: (v: string) => void;
}) {
  const id = `${resource.path}-field-${field.name}`;

  if (isEdit && field.fixed) {
    return (
      <Box sx={{ mb: 2.5 }}>
        <Typography component="span" variant="body2" sx={{ display: 'block', mb: 0.75, fontWeight: 600, color: 'text.secondary' }}>
          {field.label}
        </Typography>
        <Typography id={id} data-testid={id} component="p">
          {field.kind === 'ref' && field.ref ? <RefValue path={field.ref} id={value} /> : value}
        </Typography>
      </Box>
    );
  }

  if (field.kind === 'ref' && field.ref) {
    return (
      <FieldFrame id={id} label={field.label} error={error}>
        <RefSelect id={id} refPath={field.ref} value={value} onChange={onChange} error={error} />
      </FieldFrame>
    );
  }
  if (field.kind === 'enum') {
    return (
      <FieldFrame id={id} label={field.label} error={error}>
        <SelectBox id={id} testid={id} value={value} onChange={onChange} error={error}>
          <option value="" />
          {(field.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </SelectBox>
      </FieldFrame>
    );
  }
  return (
    <FieldFrame id={id} label={field.label} error={error}>
      <TextBox id={id} testid={id} value={value} onChange={onChange} error={error} multiline={field.kind === 'long'} />
    </FieldFrame>
  );
}

function RefSelect({
  id,
  refPath,
  value,
  onChange,
  error,
}: {
  id: string;
  refPath: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
}) {
  const options = useQuery({
    queryKey: ['options', refPath],
    queryFn: () => api<ListPayload>(optionsPath(refPath)),
  });
  const target = resourceByPath(refPath);
  const rows = rowsOf(options.data);
  return (
    <SelectBox id={id} testid={id} value={value} onChange={onChange} error={error}>
      <option value="" />
      {rows.map((r) => (
        <option key={r.id} value={r.id}>
          {target ? displayOf(target, r) : r.id}
        </option>
      ))}
    </SelectBox>
  );
}
