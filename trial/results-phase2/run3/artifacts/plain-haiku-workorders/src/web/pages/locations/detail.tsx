import { Fragment, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { api, messageOf } from '../../lib/api.ts';
import { BASE, navigate } from '../../lib/router.tsx';
import { useLocation } from '../../lib/queries.ts';
import { labelOf } from '../../lib/format.ts';
import { Alert, Button, ConfirmDialog, Loading } from '../../components/ui.tsx';

export function LocationDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const row = useLocation(id);
  const [confirming, setConfirming] = useState(false);

  const remove = useMutation({
    mutationFn: () => api<void>('DELETE', `/locations/${encodeURIComponent(id)}`),
    onSuccess: () => {
      setConfirming(false);
      void qc.invalidateQueries({ queryKey: ['locations'] });
      navigate(`${BASE}/locations`);
    },
    onError: () => setConfirming(false),
  });

  const error = row.error ?? remove.error;
  const l = row.data;

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }} className="space-y-4">
      <div aria-busy={row.isFetching ? true : undefined}>
        {row.isPending ? <Loading /> : null}
        {error ? <Alert testId="locations-alert">{messageOf(error)}</Alert> : null}

        {l ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-lg font-semibold">{l.name}</h1>
              <div className="flex gap-2">
                <Button variant="outline" data-testid="locations-edit" onClick={() => navigate(`${BASE}/locations/${l.id}/edit`)}>
                  Edit
                </Button>
                <Button variant="destructive" data-testid="locations-delete" onClick={() => setConfirming(true)}>
                  Delete
                </Button>
              </div>
            </div>

            <dl data-testid="locations-detail" className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 rounded-lg border border-border bg-card p-3 text-sm">
              {(
                [
                  ['Id', l.id],
                  [labelOf('name'), l.name],
                  [labelOf('floor'), String(l.floor)],
                  [labelOf('openCount'), String(l.openCount)],
                ] as const
              ).map(([label, value]) => (
                <Fragment key={label}>
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd>{value}</dd>
                </Fragment>
              ))}
            </dl>

            <ConfirmDialog
              open={confirming}
              title={`Delete ${l.name}?`}
              message="A location with work orders cannot be removed."
              confirmTestId="locations-confirm-delete"
              pending={remove.isPending}
              onCancel={() => setConfirming(false)}
              onConfirm={() => remove.mutate()}
            />
          </div>
        ) : null}
      </div>
    </motion.div>
  );
}
