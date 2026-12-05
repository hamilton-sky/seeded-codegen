import { useQuery } from "@tanstack/react-query";
import { Alert, Box, Link, Paper, Skeleton, Stack, Typography } from "@mui/material";
import { api } from "./api.ts";
import { navProps } from "./router.tsx";
import type { Page, Row } from "./data.ts";
import { PROPOSAL_STATUSES } from "../shared/proposals.ts";

const STATE_LABELS: Record<string, string> = {
  draft: "Draft",
  submitted: "Submitted",
  "in-review": "In review",
  funded: "Funded",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

interface Overview {
  organisations: number;
  reviewers: number;
  scores: number;
  applications: number;
  states: Record<string, number>;
  waiting: Row[];
}

async function loadOverview(): Promise<Overview> {
  const [organisations, reviewers, reviews, perState, submitted, inReview] = await Promise.all([
    api<Row[]>("GET", "organisations"),
    api<Row[]>("GET", "reviewers"),
    api<Row[]>("GET", "reviews"),
    Promise.all(PROPOSAL_STATUSES.map((status) => api<Page<Row>>("GET", `proposals?limit=1&status=${status}`))),
    api<Page<Row>>("GET", "proposals?limit=100&status=submitted"),
    api<Page<Row>>("GET", "proposals?limit=100&status=in-review"),
  ]);
  const states: Record<string, number> = {};
  PROPOSAL_STATUSES.forEach((status, i) => {
    states[status] = perState[i].total;
  });
  return {
    organisations: organisations.length,
    reviewers: reviewers.length,
    scores: reviews.length,
    applications: perState.reduce((sum, page) => sum + page.total, 0),
    states,
    waiting: [...submitted.items, ...inReview.items.filter((p) => p.reviewCount < 3)],
  };
}

function Card({ label, value, testid }: { label: string; value: number; testid: string }) {
  return (
    <Paper sx={{ p: 2 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="h4" data-testid={testid}>
        {value}
      </Typography>
    </Paper>
  );
}

export function HomePage() {
  const overview = useQuery({ queryKey: ["home"], queryFn: loadOverview });

  if (overview.isPending) {
    return (
      <Paper aria-busy="true" sx={{ p: 2 }}>
        <Skeleton />
        <Skeleton />
        <Skeleton />
      </Paper>
    );
  }
  if (overview.isError) {
    return (
      <Alert severity="error" data-testid="home-alert">
        {overview.error.message}
      </Alert>
    );
  }

  const data = overview.data;
  return (
    <Stack gap={3}>
      <Typography variant="h4" component="h1">
        Panel dashboard
      </Typography>

      <Box
        data-testid="home-counts"
        sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 2 }}
      >
        <Card label="Organisations" value={data.organisations} testid="home-count-organisations-value" />
        <Card label="Reviewers" value={data.reviewers} testid="home-count-reviewers-value" />
        <Card label="Applications" value={data.applications} testid="home-count-proposals-value" />
        <Card label="Scores" value={data.scores} testid="home-count-reviews-value" />
        {PROPOSAL_STATUSES.map((status) => (
          <Card
            key={status}
            label={`Applications: ${STATE_LABELS[status]}`}
            value={data.states[status] ?? 0}
            testid={`home-state-proposals-${status}`}
          />
        ))}
      </Box>

      <Stack gap={1}>
        <Typography variant="h5" component="h2">
          Waiting for reviews
        </Typography>
        <Paper sx={{ p: 2 }}>
          <Stack gap={1} data-testid="home-latest-proposals">
            {data.waiting.length === 0 && <Typography color="text.secondary">Nothing is waiting.</Typography>}
            {data.waiting.map((row) => (
              <Link key={row.id} underline="hover" {...navProps(`/ui/proposals/${row.id}`)}>
                {row.title} ({row.reviewCount} of 3 scores)
              </Link>
            ))}
          </Stack>
        </Paper>
      </Stack>
    </Stack>
  );
}
