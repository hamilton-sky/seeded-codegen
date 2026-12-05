import { Fragment, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { api, messageOf } from '../../lib/api.ts';
import { BASE, navigate } from '../../lib/router.tsx';
import { useLocationOptions, useWorkOrder, useWorkOrderMove } from '../../lib/queries.ts';
import { labelOf, MOVE_LABEL } from '../../lib/format.ts';
import { Alert, Button, ConfirmDialog, EmptyState, Field, Loading, Textarea } from '../../components/ui.tsx';
import { isOpen, MOVES, type CommentRow, type Page, type WorkOrderRow } from '../../../shared/types.ts';

export function WorkOrderDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const row = useWorkOrder(id);
  const locations = useLocationOptions();
  const move = useWorkOrderMove();
  const [confirming, setConfirming] = useState(false);

  const remove = useMutation({
    mutationFn: () => api<void>('DELETE', `/work-orders/${encodeURIComponent(id)}`),
    onSuccess: () => {
      setConfirming(false);
      void qc.invalidateQueries({ queryKey: ['work-orders'] });
      void qc.invalidateQueries({ queryKey: ['locations'] });
      navigate(`${BASE}/work-orders`);
    },
    onError: () => setConfirming(false),
  });

  const error = row.error ?? move.error ?? remove.error;
  const w = row.data;
  const locationName = w ? (locations.data?.items.find((l) => l.id === w.locationId)?.name ?? w.locationId) : '';

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }} className="space-y-4">
      <div aria-busy={row.isFetching ? true : undefined}>
        {row.isPending ? <Loading /> : null}
        {error ? <Alert testId="work-orders-alert">{messageOf(error)}</Alert> : null}

        {w ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="text-lg font-semibold">{w.number}</h1>
                <p className="text-muted-foreground">{w.title}</p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" data-testid="work-orders-edit" onClick={() => navigate(`${BASE}/work-orders/${w.id}/edit`)}>
                  Edit
                </Button>
                <Button variant="destructive" data-testid="work-orders-delete" onClick={() => setConfirming(true)}>
                  Delete
                </Button>
              </div>
            </div>

            <dl data-testid="work-orders-detail" className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 rounded-lg border border-border bg-card p-3 text-sm">
              {detailPairs(w, locationName).map(([label, value]) => (
                <Fragment key={label}>
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="whitespace-pre-wrap break-words">{value}</dd>
                </Fragment>
              ))}
            </dl>

            <div className="flex flex-wrap gap-2">
              {MOVES.map((m) => (
                <Button
                  key={m}
                  size="sm"
                  variant={m === 'cancel' ? 'outline' : 'default'}
                  data-testid={`work-orders-action-${m}`}
                  disabled={move.isPending}
                  onClick={() => move.mutate({ id: w.id, move: m })}
                >
                  {MOVE_LABEL[m]}
                </Button>
              ))}
            </div>

            <CommentsPanel workOrderId={w.id} open={isOpen(w.status)} />

            <ConfirmDialog
              open={confirming}
              title={`Delete ${w.number}?`}
              message="The work order and its comments are removed. This cannot be undone."
              confirmTestId="work-orders-confirm-delete"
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

function detailPairs(w: WorkOrderRow, locationName: string): [string, ReactNode][] {
  return [
    ['Id', w.id],
    [labelOf('number'), w.number],
    [labelOf('locationId'), locationName],
    [labelOf('title'), w.title],
    [labelOf('details'), w.details ?? ''],
    [labelOf('priority'), w.priority],
    [
      labelOf('photo'),
      w.photo ? (
        <a href={`/files/${w.photo}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
          Open photo
        </a>
      ) : (
        ''
      ),
    ],
    [labelOf('status'), w.status],
    [labelOf('reportedBy'), w.reportedBy],
    [labelOf('assigneeId'), w.assigneeId ?? ''],
    [labelOf('createdAt'), w.createdAt],
    [labelOf('dueBy'), w.dueBy],
    [labelOf('closedAt'), w.closedAt ?? ''],
    [labelOf('commentCount'), String(w.commentCount)],
  ];
}

// The comments on a work order: a child table, with a form to add one while the work order is open.
function CommentsPanel({ workOrderId, open }: { workOrderId: string; open: boolean }) {
  const qc = useQueryClient();
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);

  const comments = useQuery({
    queryKey: ['work-orders', 'comments', workOrderId],
    queryFn: () => api<Page<CommentRow>>('GET', `/work-orders/${encodeURIComponent(workOrderId)}/comments`),
  });

  const post = useMutation({
    mutationFn: (text: string) => api<CommentRow>('POST', '/comments', { workOrderId, body: text }),
    onSuccess: () => {
      setBody('');
      setError(null);
      void qc.invalidateQueries({ queryKey: ['work-orders'] });
    },
    onError: (err) => setError(messageOf(err)),
  });

  const removeComment = useMutation({
    mutationFn: (commentId: string) => api<void>('DELETE', `/comments/${encodeURIComponent(commentId)}`),
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ['work-orders'] });
    },
    onError: (err) => setError(messageOf(err)),
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!body.trim()) {
      setError('Write something before adding the comment.');
      return;
    }
    setError(null);
    post.mutate(body);
  };

  const items = comments.data?.items ?? [];

  return (
    <section className="space-y-2" aria-labelledby="comments-heading">
      <h2 id="comments-heading" className="text-sm font-semibold">
        Comments
      </h2>

      <div aria-busy={comments.isFetching ? true : undefined}>
        {comments.isPending ? <Loading /> : null}
        {comments.isError ? <Alert testId="comments-alert">{messageOf(comments.error)}</Alert> : null}
        {comments.data && items.length === 0 ? <EmptyState testId="comments-empty">No comments yet.</EmptyState> : null}
        {items.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <table data-testid="comments-table" className="w-full text-left text-xs">
              <thead className="bg-muted text-muted-foreground">
                <tr>
                  <th className="px-2 py-1.5 font-medium">{labelOf('body')}</th>
                  <th className="px-2 py-1.5 font-medium">{labelOf('authorId')}</th>
                  <th className="px-2 py-1.5 font-medium">{labelOf('createdAt')}</th>
                  <th className="px-2 py-1.5 font-medium" />
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id} data-testid={`comments-row-${c.id}`} className="border-t border-border">
                    <td className="whitespace-pre-wrap px-2 py-1.5">{c.body}</td>
                    <td className="px-2 py-1.5">{c.authorId}</td>
                    <td className="whitespace-nowrap px-2 py-1.5">{c.createdAt}</td>
                    <td className="px-2 py-1.5 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        data-testid={`comments-delete-${c.id}`}
                        disabled={removeComment.isPending}
                        onClick={() => removeComment.mutate(c.id)}
                      >
                        Delete
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {error ? <Alert testId="comments-alert">{error}</Alert> : null}

      {open ? (
        <form onSubmit={submit} noValidate className="space-y-2">
          <Field id="comments-field-body" label={labelOf('body')}>
            <Textarea
              id="comments-field-body"
              data-testid="comments-field-body"
              maxLength={2000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </Field>
          <Button type="submit" data-testid="comments-submit" disabled={post.isPending}>
            Add comment
          </Button>
        </form>
      ) : (
        <p className="text-xs text-muted-foreground">This work order is closed, so no comments can be added.</p>
      )}
    </section>
  );
}
