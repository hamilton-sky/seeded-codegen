import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { Alert, Box, Button, Card, CardContent, List, ListItem, ListItemText, Paper, Typography } from "@mui/material";
import { motion } from "motion/react";
import { proposalStatuses } from "../shared/proposal.ts";
import { errorMessage, fetchList } from "./api.ts";
import type { Row } from "./api.ts";
import { Busy, PageHeader, StatusChip } from "./common.tsx";
import { AppLink, navigate } from "./router.tsx";
import { navOrder, resources, useRefOptions } from "./resources.ts";

const stateLabels: Record<string, string> = {
  draft: "Drafts",
  submitted: "Submitted",
  "in-review": "In review",
  funded: "Funded",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

function CountCard({ testId, label, value, delay, to }: { testId: string; label: string; value: number; delay: number; to: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, delay }}>
      <Card variant="outlined" sx={{ borderRadius: 3, height: "100%" }}>
        <CardContent>
          <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>
            <AppLink to={to}>{label}</AppLink>
          </Typography>
          <Typography variant="h4" component="p" data-testid={testId} sx={{ mt: 0.5 }}>
            {value}
          </Typography>
        </CardContent>
      </Card>
    </motion.div>
  );
}

function ProposalList({ rows, testId, empty, orgs }: { rows: Row[]; testId: string; empty: string; orgs: Map<string, string> }) {
  if (rows.length === 0) {
    return (
      <Typography color="text.secondary" data-testid={testId}>
        {empty}
      </Typography>
    );
  }
  return (
    <List data-testid={testId} dense disablePadding>
      {rows.map((p) => (
        <ListItem key={p.id} disableGutters divider secondaryAction={<StatusChip status={String(p.status)} />}>
          <ListItemText
            primary={<AppLink to={`/proposals/${p.id}`}>{String(p.title)}</AppLink>}
            secondary={`${orgs.get(String(p.organisationId)) ?? ""} · ${Number(p.reviewCount)} of 3 scores${
              p.averageScore === null ? "" : ` · average ${String(p.averageScore)}`
            }`}
          />
        </ListItem>
      ))}
    </List>
  );
}

export function HomePage() {
  const results = useQueries({
    queries: [
      ...navOrder.map((path) => ({
        queryKey: [path, "list", path === "proposals" ? "limit=5&offset=0" : ""],
        queryFn: () => fetchList(path, path === "proposals" ? new URLSearchParams({ limit: "5", offset: "0" }) : undefined),
      })),
      ...proposalStatuses.map((status) => ({
        queryKey: ["proposals", "list", `status=${status}&limit=1&offset=0`],
        queryFn: () => fetchList("proposals", new URLSearchParams({ status, limit: "1", offset: "0" })),
      })),
      {
        queryKey: ["proposals", "list", "status=in-review&limit=200&offset=0"],
        queryFn: () => fetchList("proposals", new URLSearchParams({ status: "in-review", limit: "200", offset: "0" })),
      },
    ],
  });
  const orgOptions = useRefOptions("organisations");
  const orgs = useMemo(() => new Map((orgOptions.data ?? []).map((o) => [o.id, o.label])), [orgOptions.data]);

  const failed = results.find((r) => r.isError);
  const pending = results.some((r) => r.isPending);

  const header = (
    <PageHeader
      title="Grant round overview"
      subtitle="Where every application stands, and which ones still need scores."
      actions={
        <Button variant="contained" onClick={() => navigate("/proposals/new")}>
          New application
        </Button>
      }
    />
  );
  if (failed) {
    return (
      <>
        {header}
        <Alert severity="error" data-testid="home-alert">
          {errorMessage(failed.error)}
        </Alert>
      </>
    );
  }
  if (pending) {
    return (
      <>
        {header}
        <Busy rows={6} />
      </>
    );
  }
  const data = results.map((r) => r.data ?? { items: [], total: 0 });
  const totals = navOrder.map((_, i) => data[i]!.total);
  const latest = data[0]!.items;
  const stateTotals = proposalStatuses.map((_, i) => data[navOrder.length + i]!.total);
  const waiting = data[navOrder.length + proposalStatuses.length]!.items.filter((p) => Number(p.reviewCount) < 3);

  const grid = { display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))" };
  return (
    <>
      {header}
      <Box data-testid="home-counts" sx={{ ...grid, mb: 3 }}>
        {navOrder.map((path, i) => (
          <CountCard
            key={path}
            testId={`home-count-${path}-value`}
            label={resources[path].plural}
            value={totals[i]!}
            delay={i * 0.04}
            to={`/${path}`}
          />
        ))}
      </Box>
      <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
        Applications by stage
      </Typography>
      <Box sx={{ ...grid, mb: 4 }}>
        {proposalStatuses.map((status, i) => (
          <CountCard
            key={status}
            testId={`home-state-proposals-${status}`}
            label={stateLabels[status] ?? status}
            value={stateTotals[i]!}
            delay={0.15 + i * 0.04}
            to={`/proposals?status=${status}`}
          />
        ))}
      </Box>
      <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
        <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3 }}>
          <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
            Waiting for reviews
          </Typography>
          <ProposalList rows={waiting} testId="home-waiting-proposals" empty="Nothing is waiting for scores." orgs={orgs} />
        </Paper>
        <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3 }}>
          <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
            Newest applications
          </Typography>
          <ProposalList rows={latest} testId="home-latest-proposals" empty="No applications yet." orgs={orgs} />
        </Paper>
      </Box>
    </>
  );
}
