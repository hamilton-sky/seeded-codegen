import { useQueries, useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import { PROPOSAL_STATUSES, REQUIRED_REVIEWS, type Proposal } from "../../shared/proposals.ts";
import { api, errorText } from "../api.ts";
import { humanize, resources } from "../resources.ts";
import { Link } from "../router.tsx";
import { Busy, ErrorAlert, PageHeader, Reveal, useRefNames } from "../ui.tsx";

type Page = { items: Proposal[]; total: number };

function CountCard({ label, value, testid, to, i }: { label: string; value: number; testid: string; to: string; i: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04, duration: 0.3 }} whileHover={{ y: -2 }}>
      <Paper variant="outlined" sx={{ p: 2, height: "100%" }}>
        <Typography variant="body2" color="text.secondary">
          <Link to={to} color="inherit">
            {label}
          </Link>
        </Typography>
        <Typography variant="h4" component="p" data-testid={testid} sx={{ fontFamily: "Georgia, serif" }}>
          {value}
        </Typography>
      </Paper>
    </motion.div>
  );
}

export function Home() {
  const counts = useQueries({
    queries: resources.map((r) => ({
      queryKey: [r.path, "count"],
      queryFn: async () =>
        r.paginated ? (await api<Page>("GET", `/${r.path}?limit=0`)).total : (await api<unknown[]>("GET", `/${r.path}`)).length,
    })),
  });
  const states = useQueries({
    queries: PROPOSAL_STATUSES.map((s) => ({
      queryKey: ["proposals", "count", s],
      queryFn: async () => (await api<Page>("GET", `/proposals?status=${s}&limit=0`)).total,
    })),
  });
  const waiting = useQuery({
    queryKey: ["proposals", "waiting"],
    queryFn: async () => (await api<Page>("GET", `/proposals?status=in-review&limit=1000`)).items.filter((p) => p.reviewCount < REQUIRED_REVIEWS),
  });
  const refs = useRefNames(resourceFields);

  const all = [...counts, ...states, waiting];
  const failed = all.find((q) => q.isError);
  const loading = all.some((q) => q.isPending);

  return (
    <Reveal>
      <PageHeader title="Panel dashboard" intro="Where this round's applications stand, and which ones still need scores." />
      {failed ? (
        <ErrorAlert testid="home-alert" message={errorText(failed.error)} />
      ) : loading ? (
        <Busy rows={4} />
      ) : (
        <>
          <Box data-testid="home-counts" sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(4, 1fr)" }, mb: 4 }}>
            {resources.map((r, i) => (
              <CountCard key={r.path} i={i} label={r.title} value={counts[i].data ?? 0} testid={`home-count-${r.path}-value`} to={`/${r.path}`} />
            ))}
          </Box>
          <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
            Applications by stage
          </Typography>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr 1fr", sm: "repeat(3, 1fr)", md: "repeat(6, 1fr)" }, mb: 4 }}>
            {PROPOSAL_STATUSES.map((s, i) => (
              <CountCard key={s} i={i + 4} label={humanize(s)} value={states[i].data ?? 0} testid={`home-state-proposals-${s}`} to={`/proposals?status=${s}`} />
            ))}
          </Box>
          <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
            Waiting for reviews
          </Typography>
          <Paper variant="outlined" data-testid="home-waiting-proposals">
            {waiting.data && waiting.data.length > 0 ? (
              <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
                {waiting.data.map((p) => (
                  <Box component="li" key={p.id} sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: "divider", "&:last-child": { border: 0 } }}>
                    <Link to={`/proposals/${p.id}`}>{p.title}</Link>
                    <Typography variant="body2" color="text.secondary">
                      {refs.organisations.get(p.organisationId) ?? p.organisationId} · {p.reviewCount} of {REQUIRED_REVIEWS} scores
                      {p.averageScore !== null ? ` · average ${p.averageScore}` : ""}
                    </Typography>
                  </Box>
                ))}
              </Box>
            ) : (
              <Typography color="text.secondary" sx={{ p: 2 }}>
                Nothing is waiting for scores.
              </Typography>
            )}
          </Paper>
        </>
      )}
    </Reveal>
  );
}

const resourceFields = [{ name: "organisationId", kind: "text" as const, ref: "organisations" }];
