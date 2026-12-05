import { useQuery } from "@tanstack/react-query";
import { Box, Link, Paper, Typography } from "@mui/material";
import { motion } from "motion/react";
import { ErrorAlert, errorText, LoadingBlock } from "../components.tsx";
import { api } from "../lib/api.ts";
import { APPLICATION_STATES, type Row } from "../lib/resources.ts";
import { linkProps } from "../lib/router.ts";

interface Overview {
  counts: { organisations: number; reviewers: number; reviews: number; proposals: number };
  states: Record<string, number>;
  waiting: Row[];
}

async function loadOverview(): Promise<Overview> {
  const [organisations, reviewers, reviews, proposals] = await Promise.all([
    api<Row[]>("GET", "/organisations"),
    api<Row[]>("GET", "/reviewers"),
    api<Row[]>("GET", "/reviews"),
    api<{ items: Row[]; total: number }>("GET", "/proposals?limit=1000"),
  ]);
  const states: Record<string, number> = {};
  for (const state of APPLICATION_STATES) states[state] = 0;
  for (const p of proposals.items) {
    const state = String(p.status);
    states[state] = (states[state] ?? 0) + 1;
  }
  // Waiting for reviews: under review, with fewer than three scores.
  const waiting = proposals.items.filter((p) => p.status === "in-review" && Number(p.reviewCount) < 3);
  return {
    counts: {
      organisations: organisations.length,
      reviewers: reviewers.length,
      reviews: reviews.length,
      proposals: proposals.total,
    },
    states,
    waiting,
  };
}

export function Home() {
  const overview = useQuery({ queryKey: ["overview"], queryFn: loadOverview });

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
      <Typography variant="h4" component="h1" sx={{ mb: 2 }}>
        Panel overview
      </Typography>

      {overview.isError && <ErrorAlert testId="home-alert" message={errorText(overview.error)} />}
      {overview.isPending && !overview.isError && <LoadingBlock />}

      {overview.data && (
        <>
          <Box
            data-testid="home-counts"
            sx={{ display: "grid", gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(4, 1fr)" }, gap: 2, mb: 3 }}
          >
            {(
              [
                ["organisations", "Organisations", overview.data.counts.organisations],
                ["reviewers", "Reviewers", overview.data.counts.reviewers],
                ["proposals", "Applications", overview.data.counts.proposals],
                ["reviews", "Reviews", overview.data.counts.reviews],
              ] as const
            ).map(([path, label, value]) => (
              <Paper key={path} sx={{ p: 2 }}>
                <Typography variant="body2" color="text.secondary">
                  {label}
                </Typography>
                <Typography variant="h4" data-testid={`home-count-${path}-value`}>
                  {value}
                </Typography>
              </Paper>
            ))}
          </Box>

          <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
            Applications by stage
          </Typography>
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: 2, mb: 3 }}>
            {APPLICATION_STATES.map((state) => (
              <Paper key={state} sx={{ p: 2 }}>
                <Typography variant="body2" color="text.secondary">
                  {state}
                </Typography>
                <Typography variant="h5" data-testid={`home-state-proposals-${state}`}>
                  {overview.data.states[state] ?? 0}
                </Typography>
              </Paper>
            ))}
          </Box>

          <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
            Waiting for reviews
          </Typography>
          <Paper data-testid="home-latest-proposals" sx={{ p: 2 }}>
            {overview.data.waiting.length === 0 ? (
              <Typography>Nothing is waiting for scores.</Typography>
            ) : (
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {overview.data.waiting.map((p) => (
                  <li key={String(p.id)}>
                    <Link {...linkProps(`/proposals/${String(p.id)}`)}>{String(p.title)}</Link>
                    {` — ${String(p.reviewCount)} of 3 scores`}
                  </li>
                ))}
              </Box>
            )}
          </Paper>
        </>
      )}
    </motion.div>
  );
}
