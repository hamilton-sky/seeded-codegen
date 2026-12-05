import { useEffect, useMemo } from "react";
import type { FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Box, Button, Paper, Stack, TextField, Typography } from "@mui/material";
import { create } from "zustand";
import { errorMessage, fetchList } from "./api.ts";
import { Busy, DataTable, PageHeader } from "./common.tsx";
import { navigate, useLocation } from "./router.tsx";
import { useRefOptions } from "./resources.ts";
import type { ResourceDef } from "./resources.ts";

const PAGE_SIZE = 10;

/** URL query keys that are passed straight to GET /proposals. */
const filterKeys = ["q", "status", "organisationId", "amountRequested.gte", "amountRequested.lte", "averageScore.gte"] as const;
type FilterKey = (typeof filterKeys)[number];
type Draft = Record<FilterKey, string>;

const emptyDraft: Draft = {
  q: "",
  status: "",
  organisationId: "",
  "amountRequested.gte": "",
  "amountRequested.lte": "",
  "averageScore.gte": "",
};

/** Filter drafts the user is typing, before Apply. */
const useFilterDraft = create<{ draft: Draft; set: (key: FilterKey, value: string) => void; reset: (d: Draft) => void }>()(
  (set) => ({
    draft: emptyDraft,
    set: (key, value) => set((s) => ({ draft: { ...s.draft, [key]: value } })),
    reset: (draft) => set({ draft }),
  }),
);

function draftFromUrl(search: URLSearchParams): Draft {
  const d: Draft = { ...emptyDraft };
  for (const k of filterKeys) d[k] = search.get(k) ?? "";
  return d;
}

function ProposalFilters({ searchString }: { searchString: string }) {
  const { draft, set, reset } = useFilterDraft();
  useEffect(() => {
    reset(draftFromUrl(new URLSearchParams(searchString)));
  }, [searchString, reset]);

  const apply = (e: FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    for (const k of filterKeys) {
      const v = draft[k].trim();
      if (v) params.set(k, v);
    }
    const qs = params.toString();
    navigate(`/proposals${qs ? `?${qs}` : ""}`);
  };
  const clear = () => {
    reset(emptyDraft);
    navigate("/proposals");
  };

  const field = (key: FilterKey, id: string, label: string, type = "text") => (
    <TextField
      key={key}
      id={id}
      label={label}
      type={type}
      size="small"
      value={draft[key]}
      onChange={(e) => set(key, e.target.value)}
      slotProps={{ htmlInput: { "data-testid": id } }}
      sx={{ minWidth: 150, flex: type === "search" ? "2 1 240px" : "1 1 150px" }}
    />
  );

  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 3, borderRadius: 3 }}>
      <Box component="form" role="search" onSubmit={apply} aria-label="Find applications">
        <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1.5, alignItems: "center" }}>
          {field("q", "proposals-search", "Search", "search")}
          {field("status", "proposals-filter-status", "Status")}
          {field("organisationId", "proposals-filter-organisationId", "Organisation")}
          {field("amountRequested.gte", "proposals-filter-amountRequested-min", "Amount requested from")}
          {field("amountRequested.lte", "proposals-filter-amountRequested-max", "Amount requested to")}
          {field("averageScore.gte", "proposals-filter-averageScore-min", "Average score from")}
          <Stack direction="row" spacing={1}>
            <Button type="submit" variant="contained">
              Apply
            </Button>
            <Button type="button" data-testid="proposals-clear-filters" onClick={clear}>
              Clear
            </Button>
          </Stack>
        </Stack>
      </Box>
    </Paper>
  );
}

export function ListPage({ def }: { def: ResourceDef }) {
  const { search, searchString } = useLocation();
  const page = Math.max(1, Math.floor(Number(search.get("page"))) || 1);

  const apiParams = useMemo(() => {
    const params = new URLSearchParams();
    if (def.paginated) {
      const url = new URLSearchParams(searchString);
      for (const k of filterKeys) {
        const v = url.get(k);
        if (v) params.set(k, v);
      }
      params.set("limit", String(PAGE_SIZE));
      params.set("offset", String((page - 1) * PAGE_SIZE));
    }
    return params;
  }, [def.paginated, searchString, page]);
  const filtered = def.paginated && filterKeys.some((k) => search.get(k));

  const list = useQuery({
    queryKey: [def.path, "list", apiParams.toString()],
    queryFn: () => fetchList(def.path, apiParams),
  });
  const refField = def.fields.find((f) => f.kind === "ref");
  const refs = useRefOptions(refField?.ref);
  const refLabels = useMemo(() => new Map((refs.data ?? []).map((o) => [o.id, o.label])), [refs.data]);

  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / PAGE_SIZE)) : 1;
  const goToPage = (n: number) => {
    const params = new URLSearchParams(searchString);
    if (n <= 1) params.delete("page");
    else params.set("page", String(n));
    const qs = params.toString();
    navigate(`/${def.path}${qs ? `?${qs}` : ""}`);
  };

  return (
    <>
      <PageHeader
        title={def.plural}
        subtitle={def.intro}
        actions={
          <Button variant="contained" data-testid={`${def.path}-new`} onClick={() => navigate(`/${def.path}/new`)}>
            New
          </Button>
        }
      />
      {def.paginated ? <ProposalFilters searchString={searchString} /> : null}
      {list.isPending ? (
        <Busy />
      ) : list.isError ? (
        <Alert severity="error" data-testid={`${def.path}-alert`}>
          {errorMessage(list.error)}
        </Alert>
      ) : list.data.items.length === 0 ? (
        <Paper variant="outlined" data-testid={`${def.path}-empty`} sx={{ p: 4, textAlign: "center", borderRadius: 3 }}>
          <Typography variant="h6" component="p">
            {filtered ? `No ${def.plural.toLowerCase()} match these filters` : `No ${def.plural.toLowerCase()} yet`}
          </Typography>
          <Typography color="text.secondary" sx={{ mt: 1, mb: 2 }}>
            {filtered ? "Try other words or a wider range." : `Add the first ${def.singular} to get started.`}
          </Typography>
          {filtered ? (
            <Button onClick={() => navigate(`/${def.path}`)}>Clear filters</Button>
          ) : (
            <Button variant="outlined" onClick={() => navigate(`/${def.path}/new`)}>
              Add {def.singular}
            </Button>
          )}
        </Paper>
      ) : (
        <>
          <DataTable def={def} rows={list.data.items} refLabels={refLabels} />
          {def.paginated ? (
            <Stack
              data-testid={`${def.path}-pagination`}
              direction="row"
              spacing={2}
              sx={{ mt: 2, alignItems: "center", justifyContent: "center" }}
            >
              <Button variant="outlined" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
                Previous
              </Button>
              <Typography className="pf-pagination-status" aria-live="polite">
                Page {page} of {pages}
                <Box component="span" sx={{ color: "text.secondary" }}>
                  {" "}
                  · {list.data.total} in all
                </Box>
              </Typography>
              <Button variant="outlined" disabled={page >= pages} onClick={() => goToPage(page + 1)}>
                Next
              </Button>
            </Stack>
          ) : null}
        </>
      )}
    </>
  );
}
