import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { api, messageOf, uploadPhoto } from '../../lib/api.ts';
import { readIdentity } from '../../lib/identity.ts';
import { BASE, navigate } from '../../lib/router.tsx';
import { useLocationOptions, useWorkOrder } from '../../lib/queries.ts';
import { labelOf, PRIORITY_LABELS } from '../../lib/format.ts';
import { Alert, Button, Field, Input, Loading, Select, Textarea } from '../../components/ui.tsx';
import { workOrderCreate, workOrderPatch } from '../../../shared/work-orders.ts';
import type { WorkOrderRow } from '../../../shared/types.ts';

type FieldName = 'title' | 'details' | 'locationId' | 'priority';

export function NewWorkOrder() {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
      <WorkOrderFormBody mode="new" />
    </motion.div>
  );
}

export function EditWorkOrder({ id }: { id: string }) {
  const row = useWorkOrder(id);
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
      <div aria-busy={row.isFetching ? true : undefined}>
        {row.isPending ? <Loading /> : null}
        {row.isError ? <Alert testId="work-orders-alert">{messageOf(row.error)}</Alert> : null}
        {row.data ? <WorkOrderFormBody mode="edit" row={row.data} /> : null}
      </div>
    </motion.div>
  );
}

function WorkOrderFormBody({ mode, row }: { mode: 'new' | 'edit'; row?: WorkOrderRow }) {
  const qc = useQueryClient();
  const locations = useLocationOptions();
  const isSupervisor = readIdentity().role === 'supervisor';

  const [title, setTitle] = useState(row?.title ?? '');
  const [details, setDetails] = useState(row?.details ?? '');
  const [locationId, setLocationId] = useState(row?.locationId ?? '');
  const [priority, setPriority] = useState<string>(row?.priority ?? '');
  const [photo, setPhoto] = useState<{ id: string; name: string } | null>(
    row?.photo ? { id: row.photo, name: 'Current photo' } : null,
  );
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      mode === 'new'
        ? api<WorkOrderRow>('POST', '/work-orders', body)
        : api<WorkOrderRow>('PATCH', `/work-orders/${encodeURIComponent(row?.id ?? '')}`, body),
    onSuccess: (saved) => {
      qc.setQueryData(['work-orders', 'detail', saved.id], saved);
      void qc.invalidateQueries({ queryKey: ['work-orders'] });
      void qc.invalidateQueries({ queryKey: ['locations'] });
      navigate(`${BASE}/work-orders/${saved.id}`);
    },
    onError: (err) => setFormError(messageOf(err)),
  });

  const onPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setFormError(null);
    try {
      const uploaded = await uploadPhoto(file);
      setPhoto({ id: uploaded.id, name: file.name });
    } catch (err) {
      setFormError(messageOf(err));
    } finally {
      setUploading(false);
    }
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    const body: Record<string, unknown> = {
      title,
      details: details.trim() ? details : null,
      locationId,
      photo: photo?.id ?? null,
    };
    if (priority && (mode === 'new' || isSupervisor)) body.priority = priority;

    const schema = mode === 'new' ? workOrderCreate : workOrderPatch;
    const check = schema.safeParse(body);
    if (!check.success) {
      const next: Partial<Record<FieldName, string>> = {};
      for (const issue of check.error.issues) {
        const field = String(issue.path[0] ?? '');
        if (field === 'title' || field === 'details' || field === 'locationId' || field === 'priority') {
          next[field] ??= issue.message;
        } else {
          setFormError(issue.message);
        }
      }
      setErrors(next);
      return;
    }
    setErrors({});
    save.mutate(body);
  };

  const heading = mode === 'new' ? 'New work order' : `Edit ${row?.number ?? ''}`;
  const cancelTo = mode === 'new' ? `${BASE}/work-orders` : `${BASE}/work-orders/${row?.id ?? ''}`;

  return (
    <form onSubmit={submit} noValidate className="max-w-2xl space-y-3 rounded-lg border border-border bg-card p-4">
      <h1 className="text-lg font-semibold">{heading}</h1>

      {mode === 'edit' && row ? (
        <div className="space-y-1">
          <label htmlFor="work-orders-field-number" className="text-xs font-medium text-muted-foreground">
            {labelOf('number')}
          </label>
          <div id="work-orders-field-number" data-testid="work-orders-field-number">
            {row.number}
          </div>
        </div>
      ) : null}

      <Field id="work-orders-field-title" label={labelOf('title')} error={errors.title}>
        <Input
          id="work-orders-field-title"
          data-testid="work-orders-field-title"
          type="text"
          value={title}
          aria-invalid={errors.title ? 'true' : undefined}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>

      <Field id="work-orders-field-details" label={labelOf('details')} error={errors.details}>
        <Textarea
          id="work-orders-field-details"
          data-testid="work-orders-field-details"
          maxLength={4000}
          value={details}
          aria-invalid={errors.details ? 'true' : undefined}
          onChange={(e) => setDetails(e.target.value)}
        />
      </Field>

      <Field id="work-orders-field-locationId" label={labelOf('locationId')} error={errors.locationId}>
        <Select
          id="work-orders-field-locationId"
          data-testid="work-orders-field-locationId"
          value={locationId}
          aria-invalid={errors.locationId ? 'true' : undefined}
          onChange={(e) => setLocationId(e.target.value)}
        >
          <option value="" />
          {(locations.data?.items ?? []).map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
      </Field>

      <Field id="work-orders-field-priority" label={labelOf('priority')} error={errors.priority}>
        <Select
          id="work-orders-field-priority"
          data-testid="work-orders-field-priority"
          value={priority}
          disabled={mode === 'edit' && !isSupervisor}
          aria-invalid={errors.priority ? 'true' : undefined}
          onChange={(e) => setPriority(e.target.value)}
        >
          <option value="" />
          {PRIORITY_LABELS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </Select>
      </Field>

      <Field id="work-orders-field-photo" label={labelOf('photo')}>
        <input
          id="work-orders-field-photo"
          data-testid="work-orders-field-photo"
          type="file"
          accept="image/*"
          disabled={uploading}
          onChange={onPhoto}
          className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:border-border file:bg-muted file:px-2.5 file:py-1 file:text-foreground"
        />
      </Field>
      {photo ? (
        <a
          data-testid="work-orders-field-photo-current"
          href={`/files/${photo.id}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 text-sm text-primary hover:underline"
        >
          <img src={`/files/${photo.id}`} alt={photo.name} className="h-14 w-14 rounded border border-border object-cover" />
          {photo.name}
        </a>
      ) : null}

      {formError ? <Alert testId="work-orders-form-error">{formError}</Alert> : null}

      <div className="flex items-center gap-2 pt-1">
        <Button type="submit" data-testid="work-orders-submit" disabled={save.isPending || uploading}>
          {mode === 'new' ? 'Create' : 'Save'}
        </Button>
        <Button variant="outline" onClick={() => navigate(cancelTo)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
