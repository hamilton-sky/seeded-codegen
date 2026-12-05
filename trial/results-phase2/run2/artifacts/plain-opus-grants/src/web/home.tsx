import { useQuery } from "@tanstack/react-query";
import { Box, Chip, List, ListItem, ListItemText, Paper, Stack, Typography } from "@mui/material";
import { motion } from "motion/react";
import { proposalStatuses } from "../shared/proposals.ts";
import { api, navigate } from "./lib";
import type { Page, Row } from "./lib";
import { Busy, Link, PageHeader, StatusChip } from "./ui";

async function loadDashboard() {
  const [organisations, reviewers, reviews, all, inReview] = await Promise.all([
    api<Row[]>("GET", "/organisations"),
    api<Row[]>("GET", "/reviewers"),
    api<Row[]>("GET", "/reviews"),
    api<Page>("GET", "/proposals?limit=0"),
    api<Page>("GET", "/proposals?status=in-review&limit=1000"),
  ]);
  const states = await Promise.all(proposalStatuses.map((s) => api<Page>("GET", `/proposals?status=${s}&limit=0`)));
  return {
    counts: {
      proposals: all.total,
      organisations: organisations.length,
      reviewers: reviewers.length,
      reviews: reviews.length,
    } as Record<string, number>,
    states: proposalStatuses.map((s, i) => ({ state: s, n: states[i].total })),
    waiting: inReview.items.filter((p) => Number(p.reviewCount) < 3),
  };
}

const cardLabels: [string, string][] = [
  ["proposals", "Applications"],
  ["organisations", "Organisations"],
  ["reviewers", "Reviewers"],
  ["reviews", "Scores given"],
];

function CountCard({ label, value, testId, onClick, i }: { label: string; value: number; testId: string; onClick?: () => void; i: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04, duration: 0.25 }}>
      <Paper
        variant="outlined"
        onClick={onClick}
        sx={{
          p: 2,
          height: "100%",
          cursor: onClick ? "pointer" : "default",
          transition: "transform 160ms ease, box-shadow 160ms ease",
          "&:hover": { transform: onClick ? "translateY(-2px)" : "none", boxShadow: onClick ? 2 : 0 },
        }}
      >
        <Typography color="text.secondary" variant="body2">
          {label}
        </Typography>
        <Typography data-testid={testId} variant="h4" component="p" sx={{ mt: 0.5 }}>
          {value}
        </Typography>
      </Paper>
    </motion.div>
  );
}

const grid = { display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(4, 1fr)" } };

export function HomePage() {
  const q = useQuery({ queryKey: ["dashboard"], queryFn: loadDashboard });
  return (
    <Stack spacing={4}>
      <PageHeader title="Panel dashboard" subtitle="Where this round's applications stand." />
      {q.isPending ? (
        <Busy />
      ) : q.isError ? (
        <Box data-testid="home-alert" role="alert" sx={{ p: 2, border: 1, borderColor: "error.main", borderRadius: 2, color: "error.main" }}>
          {q.error.message}
        </Box>
      ) : (
        <>
          <Box data-testid="home-counts" sx={grid}>
            {cardLabels.map(([path, label], i) => (
              <CountCard
                key={path}
                i={i}
                label={label}
                value={q.data.counts[path] ?? 0}
                testId={`home-count-${path}-value`}
                onClick={() => navigate(`/ui/${path}`)}
              />
            ))}
          </Box>
          <Stack spacing={1.5}>
            <Typography variant="h6" component="h2">
              Applications by stage
            </Typography>
            <Box sx={{ ...grid, gridTemplateColumns: { xs: "1fr 1fr", sm: "repeat(3, 1fr)", lg: "repeat(6, 1fr)" } }}>
              {q.data.states.map((s, i) => (
                <CountCard
                  key={s.state}
                  i={i + 4}
                  label={s.state}
                  value={s.n}
                  testId={`home-state-proposals-${s.state}`}
                  onClick={() => navigate(`/ui/proposals?status=${s.state}`)}
                />
              ))}
            </Box>
          </Stack>
          <Stack spacing={1.5}>
            <Typography variant="h6" component="h2">
              Waiting for reviews
            </Typography>
            <Paper variant="outlined">
              <List data-testid="home-latest-proposals" disablePadding>
                {q.data.waiting.length === 0 && (
                  <ListItem>
                    <ListItemText secondary="No application under review is short of scores." />
                  </ListItem>
                )}
                {q.data.waiting.map((p) => (
                  <ListItem key={p.id} divider>
                    <ListItemText
                      primary={<Link to={`/ui/proposals/${p.id}`}>{String(p.title)}</Link>}
                      secondary={`${Number(p.reviewCount)} of 3 scores`}
                    />
                    <Stack direction="row" spacing={1}>
                      <StatusChip status={String(p.status)} />
                      <Chip size="small" label={`€${Number(p.amountRequested).toLocaleString("en-IE")}`} />
                    </Stack>
                  </ListItem>
                ))}
              </List>
            </Paper>
          </Stack>
        </>
      )}
    </Stack>
  );
}
