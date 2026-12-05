import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { api, messageOf } from '../../lib/api.ts';
import { BASE, navigate } from '../../lib/router.tsx';
import { useLocation } from '../../lib/queries.ts';
import { labelOf } from '../../lib/format.ts';
import { Alert, Button, Field, Input, Loading } from '../../components/ui.tsx';
import { locationBody } from '../../../shared/locations.ts';
import type { LocationRow } from '../../../shared/types.ts';

export function NewLocation() {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
      <LocationFormBody mode="new" />
    </motion.div>
  );
}

export function EditLocation({ id }: { id: string }) {
  const row = useLocation(id);
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
      <div aria-busy={row.isFetching ? true : undefined}>
        {row.isPending ? <Loading /> : null}
        {row.isError ? <Alert testId="locations-alert">{messageOf(row.error)}</Alert> : null}
        {row.data ? <LocationFormBody mode="edit" row={row.data} /> : null}
      </div>
    </motion.div>
  );
}

type FieldName = 'name' | 'floor';

function LocationFormBody({ mode, row }: { mode: 'new' | 'edit'; row?: LocationRow }) {
  const qc = useQueryClient();
  const [name, setName] = useState(row?.name ?? '');
  const [floor, setFloor] = useState(row ? String(row.floor) : '');
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: { name: string; floor: number }) =>
      mode === 'new'
        ? api<LocationRow>('POST', '/locations', body)
        : api<LocationRow>('PATCH', `/locations/${encodeURIComponent(row?.id ?? '')}`, body),
    onSuccess: (saved) => {
      qc.setQueryData(['locations', 'detail', saved.id], saved);
      void qc.invalidateQueries({ queryKey: ['locations'] });
      navigate(`${BASE}/locations/${saved.id}`);
    },
    onError: (err) => setFormError(messageOf(err)),
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);
    const next: Partial<Record<FieldName, string>> = {};
    if (floor.trim() === '') next.floor = 'floor is required';
    const floorNumber = Number(floor);
    const check = locationBody.safeParse({ name, floor: floor.trim() === '' ? 0 : floorNumber });
    if (!check.success) {
      for (const issue of check.error.issues) {
        const field = String(issue.path[0] ?? '');
        if (field === 'name' || field === 'floor') next[field] ??= issue.message;
      }
    }
    if (floor.trim() !== '' && Number.isNaN(floorNumber)) next.floor = 'floor must be a whole number';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    save.mutate({ name: name.trim(), floor: floorNumber });
  };

  return (
    <form onSubmit={submit} noValidate className="max-w-xl space-y-3 rounded-lg border border-border bg-card p-4">
      <h1 className="text-lg font-semibold">{mode === 'new' ? 'New location' : `Edit ${row?.name ?? ''}`}</h1>

      <Field id="locations-field-name" label={labelOf('name')} error={errors.name}>
        <Input
          id="locations-field-name"
          data-testid="locations-field-name"
          type="text"
          value={name}
          aria-invalid={errors.name ? 'true' : undefined}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>

      <Field id="locations-field-floor" label={labelOf('floor')} error={errors.floor}>
        <Input
          id="locations-field-floor"
          data-testid="locations-field-floor"
          type="text"
          inputMode="numeric"
          value={floor}
          aria-invalid={errors.floor ? 'true' : undefined}
          onChange={(e) => setFloor(e.target.value)}
        />
      </Field>

      {formError ? <Alert testId="locations-form-error">{formError}</Alert> : null}

      <div className="flex items-center gap-2 pt-1">
        <Button type="submit" data-testid="locations-submit" disabled={save.isPending}>
          {mode === 'new' ? 'Create' : 'Save'}
        </Button>
        <Button variant="outline" onClick={() => navigate(mode === 'new' ? `${BASE}/locations` : `${BASE}/locations/${row?.id ?? ''}`)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
