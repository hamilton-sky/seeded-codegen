import { Box, Button, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { reviewerSchema } from '../../shared/reviewers.ts';
import type { Reviewer } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Busy, ConfirmDialog, DetailList, ErrorAlert, FormError, Page, SelectInput, TextInput, fieldErrors } from '../ui.tsx';
import { organisationName, useOrganisations } from './Organisations.tsx';

function useReviewers() {
  return useQuery({ queryKey: ['reviewers'], queryFn: () => api<Reviewer[]>('GET', 'reviewers') });
}

export function ReviewerList() {
  const list = useReviewers();
  const orgs = useOrganisations();
  const rows = list.data ?? [];
  return (
    <Page
      title="Reviewers"
      actions={
        <Button variant="contained" component={Link} to="/reviewers/new" data-testid="reviewers-new">
          New
        </Button>
      }
    >
      {list.isError ? (
        <ErrorAlert testid="reviewers-alert" error={list.error} />
      ) : list.isPending ? (
        <Busy />
      ) : rows.length === 0 ? (
        <Typography data-testid="reviewers-empty">No reviewers yet.</Typography>
      ) : (
        <TableContainer component={Paper}>
          <Table data-testid="reviewers-table" size="small">
            <TableHead>
              <TableRow>
                <TableCell>User name</TableCell>
                <TableCell>Full name</TableCell>
                <TableCell>Organisation</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id} data-testid={`reviewers-row-${r.id}`}>
                  <TableCell>
                    <Link to={`/reviewers/${r.id}`}>{r.userName}</Link>
                  </TableCell>
                  <TableCell>{r.fullName}</TableCell>
                  <TableCell>{organisationName(orgs.data, r.organisationId)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Page>
  );
}

function ReviewerForm({ id, initial }: { id?: string; initial?: Reviewer }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const orgs = useOrganisations();
  const [userName, setUserName] = useState(initial?.userName ?? '');
  const [fullName, setFullName] = useState(initial?.fullName ?? '');
  const [organisationId, setOrganisationId] = useState(initial?.organisationId ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');

  const save = useMutation({
    mutationFn: (body: { userName: string; fullName: string; organisationId: string }) =>
      id ? api<Reviewer>('PATCH', `reviewers/${id}`, { body }) : api<Reviewer>('POST', 'reviewers', { body }),
    onSuccess: async (r) => {
      await queryClient.invalidateQueries({ queryKey: ['reviewers'] });
      navigate(`/reviewers/${r.id}`);
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : 'Save failed'),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    const parsed = reviewerSchema.safeParse({ userName, fullName, organisationId });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  return (
    <Box component="form" noValidate onSubmit={submit} sx={{ maxWidth: 560 }}>
      {formError ? <FormError testid="reviewers-form-error" message={formError} /> : null}
      <TextInput id="reviewers-field-userName" label="User name" value={userName} onChange={setUserName} error={errors.userName} />
      <TextInput id="reviewers-field-fullName" label="Full name" value={fullName} onChange={setFullName} error={errors.fullName} />
      <SelectInput
        id="reviewers-field-organisationId"
        label="Organisation"
        value={organisationId}
        onChange={setOrganisationId}
        error={errors.organisationId}
        emptyLabel=""
        options={(orgs.data ?? []).map((o) => ({ value: o.id, label: o.name }))}
      />
      <Button type="submit" variant="contained" data-testid="reviewers-submit">
        {id ? 'Save' : 'Create'}
      </Button>
    </Box>
  );
}

export function ReviewerNew() {
  return (
    <Page title="New reviewer">
      <ReviewerForm />
    </Page>
  );
}

export function ReviewerEdit() {
  const { id = '' } = useParams();
  const q = useQuery({ queryKey: ['reviewers', id], queryFn: () => api<Reviewer>('GET', `reviewers/${id}`) });
  if (q.isError) return <Page title="Edit reviewer"><ErrorAlert testid="reviewers-alert" error={q.error} /></Page>;
  if (q.isPending) return <Page title="Edit reviewer"><Busy /></Page>;
  return (
    <Page title="Edit reviewer">
      <ReviewerForm key={q.data.id} id={id} initial={q.data} />
    </Page>
  );
}

export function ReviewerDetail() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const orgs = useOrganisations();
  const [confirming, setConfirming] = useState(false);
  const q = useQuery({ queryKey: ['reviewers', id], queryFn: () => api<Reviewer>('GET', `reviewers/${id}`) });

  const remove = useMutation({
    mutationFn: () => api<void>('DELETE', `reviewers/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['reviewers'] });
      navigate('/reviewers');
    },
    onError: () => setConfirming(false),
  });

  if (q.isError) return <Page title="Reviewer"><ErrorAlert testid="reviewers-alert" error={q.error} /></Page>;
  if (q.isPending) return <Page title="Reviewer"><Busy /></Page>;
  const r = q.data;

  return (
    <Page
      title={r.fullName}
      actions={
        <>
          <Button variant="outlined" component={Link} to={`/reviewers/${id}/edit`} data-testid="reviewers-edit">
            Edit
          </Button>
          <Button variant="outlined" color="error" data-testid="reviewers-delete" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        </>
      }
    >
      {remove.isError ? <ErrorAlert testid="reviewers-alert" error={remove.error} /> : null}
      <DetailList
        testid="reviewers-detail"
        rows={[
          ['Id', r.id],
          ['User name', r.userName],
          ['Full name', r.fullName],
          ['Organisation', organisationName(orgs.data, r.organisationId)],
        ]}
      />
      <ConfirmDialog
        open={confirming}
        title="Delete this reviewer?"
        confirmTestid="reviewers-confirm-delete"
        busy={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => remove.mutate()}
      />
    </Page>
  );
}
