import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Box, Button, Paper, Stack, TextField, Typography } from "@mui/material";
import { api, emptyFilters, navigate, useLocation, useLookups, useProposalFilters } from "./lib";
import type { Page, ProposalFilters } from "./lib";
import { Busy, DataTable, PageAlert, PageHeader } from "./ui";
import { resources } from "./resources";

const PAGE_SIZE = 10;

function filtersFrom(sp: URLSearchParams): ProposalFilters {
  const f = { ...emptyFilters };
  for (const k of Object.keys(f) as (keyof ProposalFilters)[]) f[k] = sp.get(k) ?? "";
  return f;
}

function goTo(f: ProposalFilters, page: number) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v.trim()) u.set(k, v.trim());
  if (page > 1) u.set("page", String(page));
  const s = u.toString();
  navigate(`/ui/proposals${s ? `?${s}` : ""}`);
}

export function ProposalsListPage() {
  const res = resources.proposals;
  const { search } = useLocation();
  const sp = new URLSearchParams(search);
  const applied = filtersFrom(sp);
  const page = Math.max(1, parseInt(sp.get("page") ?? "1", 10) || 1);
  const draft = useProposalFilters((s) => s.draft);
  const setField = useProposalFilters((s) => s.setField);
  const load = useProposalFilters((s) => s.load);

  useEffect(() => {
    load(filtersFrom(new URLSearchParams(search)));
  }, [search, load]);

  const qs = new URLSearchParams();
  if (applied.q) qs.set("q", applied.q);
  if (applied.status) qs.set("status", applied.status);
  if (applied.organisationId) qs.set("organisationId", applied.organisationId);
  if (applied.amountMin) qs.set("amountRequested.gte", applied.amountMin);
  if (applied.amountMax) qs.set("amountRequested.lte", applied.amountMax);
  if (applied.scoreMin) qs.set("averageScore.gte", applied.scoreMin);
  qs.set("limit", String(PAGE_SIZE));
  qs.set("offset", String((page - 1) * PAGE_SIZE));
  const qsText = qs.toString();

  const list = useQuery({ queryKey: ["proposals-page", qsText], queryFn: () => api<Page>("GET", `/proposals?${qsText}`) });
  const refs = useLookups(["organisations"]);
  const filtered = Object.values(applied).some((v) => v !== "");

  const clear = () => {
    load({ ...emptyFilters });
    goTo(emptyFilters, 1);
  };

  const field = (key: keyof ProposalFilters, id: string, label: string, type = "text") => (
    <TextField
      key={id}
      id={id}
      label={label}
      type={type}
      size="small"
      value={draft[key]}
      onChange={(e) => setField(key, e.target.value)}
      slotProps={{ htmlInput: { "data-testid": id } }}
    />
  );

  let content;
  if (list.isPending || refs.pending) content = <Busy />;
  else if (list.isError) content = <PageAlert testId="proposals-alert" message={list.error.message} />;
  else if (list.data.items.length === 0)
    content = (
      <Paper variant="outlined" data-testid="proposals-empty" sx={{ p: 4, textAlign: "center" }}>
        <Typography variant="h6" component="p">
          {filtered ? "No applications match these filters" : page > 1 ? "Nothing on this page" : "No applications yet"}
        </Typography>
        {filtered ? (
          <Button sx={{ mt: 1 }} onClick={clear}>
            Clear the filters
          </Button>
        ) : (
          <Typography color="text.secondary">Use New to start an application.</Typography>
        )}
      </Paper>
    );
  else {
    const pages = Math.max(1, Math.ceil(list.data.total / PAGE_SIZE));
    content = (
      <Stack spacing={2}>
        <DataTable path="proposals" columns={res.columns} rows={list.data.items} lookup={refs.lookup} />
        <Stack
          direction="row"
          spacing={2}
          data-testid="proposals-pagination"
          sx={{ alignItems: "center", justifyContent: "center" }}
        >
          <Button variant="outlined" disabled={page <= 1} onClick={() => goTo(applied, page - 1)}>
            Previous
          </Button>
          <Typography className="pf-pagination-status" aria-live="polite">
            Page {page} of {pages} · {list.data.total} in all
          </Typography>
          <Button variant="outlined" disabled={page >= pages} onClick={() => goTo(applied, page + 1)}>
            Next
          </Button>
        </Stack>
      </Stack>
    );
  }

  return (
    <Stack spacing={3}>
      <PageHeader
        title={res.title}
        subtitle={res.intro}
        actions={
          <Button variant="contained" data-testid="proposals-new" onClick={() => navigate("/ui/proposals/new")}>
            New
          </Button>
        }
      />
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Box
          component="form"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            goTo(draft, 1);
          }}
        >
          <Box
            sx={{
              display: "grid",
              gap: 2,
              gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "repeat(3, 1fr)" },
            }}
          >
            {field("q", "proposals-search", "Search", "search")}
            {field("status", "proposals-filter-status", "Status")}
            {field("organisationId", "proposals-filter-organisationId", "Organisation")}
            {field("amountMin", "proposals-filter-amountRequested-min", "Amount requested from")}
            {field("amountMax", "proposals-filter-amountRequested-max", "Amount requested to")}
            {field("scoreMin", "proposals-filter-averageScore-min", "Average score from")}
          </Box>
          <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
            <Button type="submit" variant="contained">
              Apply
            </Button>
            <Button type="button" data-testid="proposals-clear-filters" onClick={clear}>
              Clear
            </Button>
          </Stack>
        </Box>
      </Paper>
      {content}
    </Stack>
  );
}
