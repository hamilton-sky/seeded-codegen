import { Box, Button, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { organisationSchema } from '../../shared/organisations.ts';
import type { Organisation } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Busy, ConfirmDialog, DetailList, ErrorAlert, FormError, Page, TextInput, fieldErrors } from '../ui.tsx';

export function useOrganisations() {
  return useQuery({ queryKey: ['organisations'], queryFn: () => api<Organisation[]>('GET', 'organisations') });
}

export function organisationName(list: Organisation[] | undefined, id: string): string {
  return list?.find((o) => o.id === id)?.name ?? '';
}

export function OrganisationList() {
  const list = useQuery({ queryKey: ['organisations'], queryFn: () => api<Organisation[]>('GET', 'organisations') });
  const rows = list.data ?? [];
  return (
    <Page
      title="Organisations"
      actions={
        <Button variant="contained" component={Link} to="/organisations/new" data-testid="organisations-new">
          New
        </Button>
      }
    >
      {list.isError ? (
        <ErrorAlert testid="organisations-alert" error={list.error} />
      ) : list.isPending ? (
        <Busy />
      ) : rows.length === 0 ? (
        <Typography data-testid="organisations-empty">No organisations yet.</Typography>
      ) : (
        <TableContainer component={Paper}>
          <Table data-testid="organisations-table" size="small">
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell>Website</TableCell>
                <TableCell>Proposal count</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((o) => (
                <TableRow key={o.id} data-testid={`organisations-row-${o.id}`}>
                  <TableCell>
                    <Link to={`/organisations/${o.id}`}>{o.name}</Link>
                  </TableCell>
                  <TableCell>{o.website ?? ''}</TableCell>
                  <TableCell>{o.proposalCount}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Page>
  );
}

function OrganisationForm({ id, initial }: { id?: string; initial?: Organisation }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState(initial?.name ?? '');
  const [website, setWebsite] = useState(initial?.website ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');

  const save = useMutation({
    mutationFn: (body: { name: string; website?: string | null }) =>
      id ? api<Organisation>('PATCH', `organisations/${id}`, { body }) : api<Organisation>('POST', 'organisations', { body }),
    onSuccess: async (org) => {
      await queryClient.invalidateQueries({ queryKey: ['organisations'] });
      navigate(`/organisations/${org.id}`);
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : 'Save failed'),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    const parsed = organisationSchema.safeParse({ name, website: website.trim() === '' ? null : website });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  return (
    <Box component="form" noValidate onSubmit={submit} sx={{ maxWidth: 560 }}>
      {formError ? <FormError testid="organisations-form-error" message={formError} /> : null}
      <TextInput id="organisations-field-name" label="Name" value={name} onChange={setName} error={errors.name} />
      <TextInput
        id="organisations-field-website"
        label="Website"
        value={website}
        onChange={setWebsite}
        error={errors.website}
      />
      <Button type="submit" variant="contained" data-testid="organisations-submit">
        {id ? 'Save' : 'Create'}
      </Button>
    </Box>
  );
}

export function OrganisationNew() {
  return (
    <Page title="New organisation">
      <OrganisationForm />
    </Page>
  );
}

export function OrganisationEdit() {
  const { id = '' } = useParams();
  const q = useQuery({ queryKey: ['organisations', id], queryFn: () => api<Organisation>('GET', `organisations/${id}`) });
  if (q.isError) return <Page title="Edit organisation"><ErrorAlert testid="organisations-alert" error={q.error} /></Page>;
  if (q.isPending) return <Page title="Edit organisation"><Busy /></Page>;
  return (
    <Page title="Edit organisation">
      <OrganisationForm key={q.data.id} id={id} initial={q.data} />
    </Page>
  );
}

export function OrganisationDetail() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const q = useQuery({ queryKey: ['organisations', id], queryFn: () => api<Organisation>('GET', `organisations/${id}`) });

  const remove = useMutation({
    mutationFn: () => api<void>('DELETE', `organisations/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['organisations'] });
      navigate('/organisations');
    },
    onError: () => setConfirming(false),
  });

  if (q.isError) return <Page title="Organisation"><ErrorAlert testid="organisations-alert" error={q.error} /></Page>;
  if (q.isPending) return <Page title="Organisation"><Busy /></Page>;
  const o = q.data;

  return (
    <Page
      title={o.name}
      actions={
        <>
          <Button variant="outlined" component={Link} to={`/organisations/${id}/edit`} data-testid="organisations-edit">
            Edit
          </Button>
          <Button variant="outlined" color="error" data-testid="organisations-delete" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        </>
      }
    >
      {remove.isError ? <ErrorAlert testid="organisations-alert" error={remove.error} /> : null}
      <DetailList
        testid="organisations-detail"
        rows={[
          ['Id', o.id],
          ['Name', o.name],
          ['Website', o.website ?? ''],
          ['Proposal count', o.proposalCount],
        ]}
      />
      <ConfirmDialog
        open={confirming}
        title="Delete this organisation?"
        confirmTestid="organisations-confirm-delete"
        busy={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => remove.mutate()}
      />
    </Page>
  );
}
