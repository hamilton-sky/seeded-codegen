import { Box, Button, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { create } from 'zustand';
import { PROPOSAL_STATUSES, proposalSchema, type Move } from '../../shared/proposals.ts';
import { reviewSchema } from '../../shared/reviews.ts';
import type { Proposal, Review } from '../../shared/types.ts';
import { api, type Query } from '../api.ts';
import { useSession } from '../session.ts';
import { Busy, ConfirmDialog, DetailList, ErrorAlert, FormError, Page, SelectInput, TextInput, fieldErrors } from '../ui.tsx';
import { organisationName, useOrganisations } from './Organisations.tsx';

const PAGE_SIZE = 10;

interface Draft {
  q: string;
  status: string;
  organisationId: string;
  amountMin: string;
  amountMax: string;
  averageMin: string;
}

const EMPTY_DRAFT: Draft = { q: '', status: '', organisationId: '', amountMin: '', amountMax: '', averageMin: '' };

// The URL parameter behind each filter draft field.
const PARAMS: Record<keyof Draft, string> = {
  q: 'q',
  status: 'status',
  organisationId: 'organisationId',
  amountMin: 'amountRequested.gte',
  amountMax: 'amountRequested.lte',
  averageMin: 'averageScore.gte',
};
const KEYS = Object.keys(PARAMS) as (keyof Draft)[];

// Filter drafts typed on the list page; they only apply when Apply is pressed.
const useDraft = create<{ draft: Draft; setDraft: (d: Draft) => void; patch: (p: Partial<Draft>) => void }>()((set) => ({
  draft: EMPTY_DRAFT,
  setDraft: (draft) => set({ draft }),
  patch: (p) => set((s) => ({ draft: { ...s.draft, ...p } })),
}));

function draftFrom(sp: URLSearchParams): Draft {
  const d: Draft = { ...EMPTY_DRAFT };
  for (const k of KEYS) d[k] = sp.get(PARAMS[k]) ?? '';
  return d;
}

const FIELD_WIDTH = { xs: '100%', sm: 200 };

export function ProposalList() {
  const [sp, setSp] = useSearchParams();
  const { draft, setDraft, patch } = useDraft();
  const orgs = useOrganisations();
  const page = Math.max(1, Math.floor(Number(sp.get('page') ?? '1')) || 1);

  useEffect(() => {
    setDraft(draftFrom(sp));
    // Only on arrival: after this the draft follows the user's typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const query: Query = { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE };
  for (const k of KEYS) {
    const v = sp.get(PARAMS[k]);
    if (v) query[PARAMS[k]] = v;
  }

  const list = useQuery({
    queryKey: ['proposals', 'list', sp.toString()],
    queryFn: () => api<{ items: Proposal[]; total: number }>('GET', 'proposals', { query }),
  });

  function apply(e: FormEvent) {
    e.preventDefault();
    const next = new URLSearchParams();
    for (const k of KEYS) {
      const v = draft[k].trim();
      if (v) next.set(PARAMS[k], v);
    }
    setSp(next);
  }

  function clear() {
    setDraft({ ...EMPTY_DRAFT });
    setSp(new URLSearchParams());
  }

  function goTo(n: number) {
    const next = new URLSearchParams(sp);
    next.set('page', String(n));
    setSp(next);
  }

  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;

  return (
    <Page
      title="Applications"
      actions={
        <Button variant="contained" component={Link} to="/proposals/new" data-testid="proposals-new">
          New
        </Button>
      }
    >
      <Box component="form" role="search" onSubmit={apply} sx={{ mb: 3 }}>
        <Stack direction="row" gap={2} flexWrap="wrap" alignItems="flex-start">
          <Box sx={{ width: FIELD_WIDTH }}>
            <TextInput id="proposals-search" label="Search" type="search" value={draft.q} onChange={(v) => patch({ q: v })} />
          </Box>
          <Box sx={{ width: FIELD_WIDTH }}>
            <SelectInput
              id="proposals-filter-status"
              label="Status"
              value={draft.status}
              onChange={(v) => patch({ status: v })}
              emptyLabel="Any"
              options={PROPOSAL_STATUSES.map((s) => ({ value: s, label: s }))}
            />
          </Box>
          <Box sx={{ width: FIELD_WIDTH }}>
            <SelectInput
              id="proposals-filter-organisationId"
              label="Organisation"
              value={draft.organisationId}
              onChange={(v) => patch({ organisationId: v })}
              emptyLabel="Any"
              options={(orgs.data ?? []).map((o) => ({ value: o.id, label: o.name }))}
            />
          </Box>
          <Box sx={{ width: FIELD_WIDTH }}>
            <TextInput
              id="proposals-filter-amountRequested-min"
              label="Amount requested from"
              value={draft.amountMin}
              onChange={(v) => patch({ amountMin: v })}
            />
          </Box>
          <Box sx={{ width: FIELD_WIDTH }}>
            <TextInput
              id="proposals-filter-amountRequested-max"
              label="Amount requested to"
              value={draft.amountMax}
              onChange={(v) => patch({ amountMax: v })}
            />
          </Box>
          <Box sx={{ width: FIELD_WIDTH }}>
            <TextInput
              id="proposals-filter-averageScore-min"
              label="Average score from"
              value={draft.averageMin}
              onChange={(v) => patch({ averageMin: v })}
            />
          </Box>
        </Stack>
        <Stack direction="row" gap={1}>
          <Button type="submit" variant="contained">
            Apply
          </Button>
          <Button data-testid="proposals-clear-filters" onClick={clear}>
            Clear
          </Button>
        </Stack>
      </Box>

      {list.isError ? (
        <ErrorAlert testid="proposals-alert" error={list.error} />
      ) : list.isPending ? (
        <Busy />
      ) : items.length === 0 ? (
        <Typography data-testid="proposals-empty">
          No applications match these filters. Clear them to see every application.
        </Typography>
      ) : (
        <TableContainer component={Paper}>
          <Table data-testid="proposals-table" size="small">
            <TableHead>
              <TableRow>
                <TableCell>Title</TableCell>
                <TableCell>Organisation</TableCell>
                <TableCell>Amount requested</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Applicant</TableCell>
                <TableCell>Review count</TableCell>
                <TableCell>Average score</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((p) => (
                <TableRow key={p.id} data-testid={`proposals-row-${p.id}`}>
                  <TableCell>
                    <Link to={`/proposals/${p.id}`}>{p.title}</Link>
                  </TableCell>
                  <TableCell>{organisationName(orgs.data, p.organisationId)}</TableCell>
                  <TableCell>{p.amountRequested}</TableCell>
                  <TableCell>{p.status}</TableCell>
                  <TableCell>{p.applicantId}</TableCell>
                  <TableCell>{p.reviewCount}</TableCell>
                  <TableCell>{p.averageScore ?? ''}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {list.isSuccess && (items.length > 0 || page > 1) ? (
        <Stack data-testid="proposals-pagination" direction="row" gap={2} justifyContent="center" alignItems="center" sx={{ mt: 2 }}>
          <Button disabled={page <= 1} onClick={() => goTo(page - 1)}>
            Previous
          </Button>
          <Typography className="pf-pagination-status">Page {page}</Typography>
          <Button disabled={page * PAGE_SIZE >= total} onClick={() => goTo(page + 1)}>
            Next
          </Button>
        </Stack>
      ) : null}
    </Page>
  );
}

function ProposalForm({ id, initial }: { id?: string; initial?: Proposal }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const orgs = useOrganisations();
  const [organisationId, setOrganisationId] = useState(initial?.organisationId ?? '');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [summary, setSummary] = useState(initial?.summary ?? '');
  const [amount, setAmount] = useState(initial ? String(initial.amountRequested) : '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');

  const save = useMutation({
    mutationFn: (body: { organisationId: string; title: string; summary: string; amountRequested: number }) =>
      id ? api<Proposal>('PATCH', `proposals/${id}`, { body }) : api<Proposal>('POST', 'proposals', { body }),
    onSuccess: async (p) => {
      await queryClient.invalidateQueries({ queryKey: ['proposals'] });
      navigate(`/proposals/${p.id}`);
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : 'Save failed'),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    const parsed = proposalSchema.safeParse({
      organisationId,
      title,
      summary,
      amountRequested: amount.trim() === '' ? Number.NaN : Number(amount),
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  return (
    <Box component="form" noValidate onSubmit={submit} sx={{ maxWidth: 760 }}>
      {formError ? <FormError testid="proposals-form-error" message={formError} /> : null}
      <SelectInput
        id="proposals-field-organisationId"
        label="Organisation"
        value={organisationId}
        onChange={setOrganisationId}
        error={errors.organisationId}
        emptyLabel=""
        options={(orgs.data ?? []).map((o) => ({ value: o.id, label: o.name }))}
      />
      <TextInput id="proposals-field-title" label="Title" value={title} onChange={setTitle} error={errors.title} />
      <TextInput
        id="proposals-field-summary"
        label="Summary"
        value={summary}
        onChange={setSummary}
        error={errors.summary}
        multiline
      />
      <TextInput
        id="proposals-field-amountRequested"
        label="Amount requested"
        value={amount}
        onChange={setAmount}
        error={errors.amountRequested}
      />
      <Button type="submit" variant="contained" data-testid="proposals-submit">
        {id ? 'Save' : 'Create'}
      </Button>
    </Box>
  );
}

export function ProposalNew() {
  return (
    <Page title="New application">
      <ProposalForm />
    </Page>
  );
}

export function ProposalEdit() {
  const { id = '' } = useParams();
  const q = useQuery({ queryKey: ['proposals', id], queryFn: () => api<Proposal>('GET', `proposals/${id}`) });
  if (q.isError) return <Page title="Edit application"><ErrorAlert testid="proposals-alert" error={q.error} /></Page>;
  if (q.isPending) return <Page title="Edit application"><Busy /></Page>;
  return (
    <Page title="Edit application">
      <ProposalForm key={q.data.id} id={id} initial={q.data} />
    </Page>
  );
}

const MOVE_BUTTONS: { move: Move; label: string }[] = [
  { move: 'submit', label: 'Submit' },
  { move: 'review', label: 'Send for review' },
  { move: 'fund', label: 'Fund' },
  { move: 'decline', label: 'Decline' },
  { move: 'withdraw', label: 'Withdraw' },
];

export function ProposalDetail() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const orgs = useOrganisations();
  const userId = useSession((s) => s.userId);
  const [confirming, setConfirming] = useState(false);
  const [score, setScore] = useState('');
  const [comments, setComments] = useState('');
  const [scoreError, setScoreError] = useState('');

  const q = useQuery({ queryKey: ['proposals', id], queryFn: () => api<Proposal>('GET', `proposals/${id}`) });
  const reviewsQ = useQuery({
    queryKey: ['proposals', id, 'reviews'],
    queryFn: () => api<Review[]>('GET', `proposals/${id}/reviews`),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['proposals'] });
    await queryClient.invalidateQueries({ queryKey: ['reviews'] });
  };

  const move = useMutation({
    mutationFn: (m: Move) => api<Proposal>('POST', `proposals/${id}/${m}`),
    onSuccess: async (p) => {
      queryClient.setQueryData(['proposals', id], p);
      await refresh();
    },
  });

  const remove = useMutation({
    mutationFn: () => api<void>('DELETE', `proposals/${id}`),
    onSuccess: async () => {
      await refresh();
      navigate('/proposals');
    },
    onError: () => setConfirming(false),
  });

  const scoreMutation = useMutation({
    mutationFn: (body: { proposalId: string; score: number; comments?: string | null }) =>
      api<Review>('POST', 'reviews', { body }),
    onSuccess: async () => {
      setComments('');
      setScore('');
      await refresh();
      await queryClient.invalidateQueries({ queryKey: ['proposals', id, 'reviews'] });
    },
  });

  const takeBack = useMutation({
    mutationFn: (reviewId: string) => api<void>('DELETE', `reviews/${reviewId}`),
    onSuccess: async () => {
      await refresh();
      await queryClient.invalidateQueries({ queryKey: ['proposals', id, 'reviews'] });
    },
  });

  function submitScore(e: FormEvent) {
    e.preventDefault();
    setScoreError('');
    const parsed = reviewSchema.safeParse({
      proposalId: id,
      score: score === '' ? Number.NaN : Number(score),
      comments: comments.trim() === '' ? null : comments,
    });
    if (!parsed.success) {
      setScoreError(parsed.error.issues[0]?.message ?? 'Invalid score');
      return;
    }
    scoreMutation.mutate(parsed.data);
  }

  if (q.isError) return <Page title="Application"><ErrorAlert testid="proposals-alert" error={q.error} /></Page>;
  if (q.isPending) return <Page title="Application"><Busy /></Page>;
  const p = q.data;
  const reviewRows = reviewsQ.data ?? [];

  return (
    <Page
      title={p.title}
      actions={
        <>
          <Button variant="outlined" component={Link} to={`/proposals/${id}/edit`} data-testid="proposals-edit">
            Edit
          </Button>
          <Button variant="outlined" color="error" data-testid="proposals-delete" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        </>
      }
    >
      {remove.isError ? <ErrorAlert testid="proposals-alert" error={remove.error} /> : null}
      {move.isError ? <ErrorAlert testid="proposals-alert" error={move.error} /> : null}
      <DetailList
        testid="proposals-detail"
        rows={[
          ['Id', p.id],
          ['Title', p.title],
          ['Organisation', organisationName(orgs.data, p.organisationId)],
          ['Amount requested', p.amountRequested],
          ['Status', p.status],
          ['Applicant', p.applicantId],
          ['Review count', p.reviewCount],
          ['Average score', p.averageScore ?? ''],
          [
            'Summary',
            <Box key="summary" className="md">
              <ReactMarkdown>{p.summary}</ReactMarkdown>
            </Box>,
          ],
        ]}
      />

      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
        Actions
      </Typography>
      <Stack direction="row" gap={1} flexWrap="wrap" sx={{ mb: 3 }}>
        {MOVE_BUTTONS.map((b) => (
          <Button
            key={b.move}
            variant="outlined"
            data-testid={`proposals-action-${b.move}`}
            disabled={move.isPending}
            onClick={() => move.mutate(b.move)}
          >
            {b.label}
          </Button>
        ))}
      </Stack>

      {p.status === 'in-review' ? (
        <Box component="form" noValidate onSubmit={submitScore} sx={{ maxWidth: 560, mb: 3 }}>
          <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
            Score this application
          </Typography>
          {scoreMutation.isError ? <ErrorAlert testid="proposals-score-alert" error={scoreMutation.error} /> : null}
          {scoreError ? <FormError testid="proposals-score-alert" message={scoreError} /> : null}
          <SelectInput
            id="proposals-score-select"
            label="Score (1 to 10)"
            value={score}
            onChange={setScore}
            emptyLabel=""
            options={Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))}
          />
          <TextInput id="proposals-score-comments" label="Comments" value={comments} onChange={setComments} multiline />
          <Button type="submit" variant="contained" data-testid="proposals-score-submit" disabled={scoreMutation.isPending}>
            Score
          </Button>
        </Box>
      ) : null}

      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
        Reviews
      </Typography>
      {reviewsQ.isError ? <ErrorAlert testid="reviews-alert" error={reviewsQ.error} /> : null}
      <TableContainer component={Paper}>
        <Table data-testid="reviews-table" size="small">
          <TableHead>
            <TableRow>
              <TableCell>Score</TableCell>
              <TableCell>Reviewer</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {reviewRows.map((r) => (
              <TableRow key={r.id} data-testid={`reviews-row-${r.id}`}>
                <TableCell>{r.score}</TableCell>
                <TableCell>{r.reviewerId}</TableCell>
                <TableCell>
                  {r.reviewerId === userId && p.status === 'in-review' ? (
                    <Button size="small" data-testid={`reviews-delete-${r.id}`} onClick={() => takeBack.mutate(r.id)}>
                      Take back
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <ConfirmDialog
        open={confirming}
        title="Delete this draft application?"
        confirmTestid="proposals-confirm-delete"
        busy={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => remove.mutate()}
      />
    </Page>
  );
}
