import { Box, Paper, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { PROPOSAL_STATUSES, REQUIRED_SCORES } from '../../shared/proposals.ts';
import type { Proposal, Reviewer, Review } from '../../shared/types.ts';
import { api } from '../api.ts';
import { ErrorAlert, Page } from '../ui.tsx';
import { useOrganisations } from './Organisations.tsx';

export function Home() {
  const orgs = useOrganisations();
  const reviewers = useQuery({ queryKey: ['reviewers'], queryFn: () => api<Reviewer[]>('GET', 'reviewers') });
  const reviews = useQuery({ queryKey: ['reviews'], queryFn: () => api<Review[]>('GET', 'reviews') });
  const states = useQuery({
    queryKey: ['home', 'states'],
    queryFn: async () => {
      const counts: Record<string, number> = {};
      for (const s of PROPOSAL_STATUSES) {
        const r = await api<{ total: number }>('GET', 'proposals', { query: { status: s, limit: 1 } });
        counts[s] = r.total;
      }
      return counts;
    },
  });
  const waiting = useQuery({
    queryKey: ['home', 'waiting'],
    queryFn: () => api<{ items: Proposal[]; total: number }>('GET', 'proposals', { query: { status: 'in-review', limit: 100 } }),
  });

  const all = [orgs, reviewers, reviews, states, waiting];
  const failed = all.find((q) => q.isError);
  const loading = all.some((q) => q.isPending);
  const proposalTotal = states.data ? Object.values(states.data).reduce((a, b) => a + b, 0) : undefined;
  const cards: { path: string; label: string; value: number | undefined }[] = [
    { path: 'organisations', label: 'Organisations', value: orgs.data?.length },
    { path: 'reviewers', label: 'Reviewers', value: reviewers.data?.length },
    { path: 'proposals', label: 'Applications', value: proposalTotal },
    { path: 'reviews', label: 'Reviews', value: reviews.data?.length },
  ];
  const awaiting = (waiting.data?.items ?? []).filter((p) => p.reviewCount < REQUIRED_SCORES);

  return (
    <Page title="Panel dashboard">
      {failed ? <ErrorAlert testid="home-alert" error={failed.error} /> : null}
      <Box aria-busy={loading ? 'true' : undefined}>
        <Box
          data-testid="home-counts"
          sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, mb: 3 }}
        >
          {cards.map((c) => (
            <Paper key={c.path} sx={{ p: 2 }}>
              <Typography variant="body2" color="text.secondary">
                {c.label}
              </Typography>
              <Typography variant="h4" data-testid={`home-count-${c.path}-value`}>
                {c.value ?? '…'}
              </Typography>
            </Paper>
          ))}
        </Box>

        <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
          Applications by stage
        </Typography>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(3, 1fr)' }, mb: 3 }}>
          {PROPOSAL_STATUSES.map((s) => (
            <Paper key={s} sx={{ p: 2 }}>
              <Typography variant="body2" color="text.secondary">
                {s}
              </Typography>
              <Typography variant="h5" data-testid={`home-state-proposals-${s}`}>
                {states.data?.[s] ?? '…'}
              </Typography>
            </Paper>
          ))}
        </Box>

        <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
          Waiting for reviews
        </Typography>
        <Stack data-testid="home-latest-proposals" gap={1}>
          {awaiting.length === 0 ? (
            <Typography color="text.secondary">Nothing is waiting for reviews.</Typography>
          ) : (
            awaiting.map((p) => (
              <Typography key={p.id}>
                <Link to={`/proposals/${p.id}`}>{p.title}</Link> — {p.reviewCount} of {REQUIRED_SCORES} scores
              </Typography>
            ))
          )}
        </Stack>
      </Box>
    </Page>
  );
}
