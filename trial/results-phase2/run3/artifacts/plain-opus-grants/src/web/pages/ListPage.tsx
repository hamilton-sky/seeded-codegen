import { useEffect, type FormEvent } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { api, errorText } from "../api.ts";
import { type ResourceDef } from "../resources.ts";
import { linkProps, navigate, useSearchParams } from "../router.tsx";
import { Busy, ErrorAlert, PageHeader, Pagination, Reveal, RowsTable } from "../ui.tsx";

const PAGE_SIZE = 10;

/** The filter fields of the applications list: URL parameter -> control. */
const FILTERS = [
  { param: "status", testid: "proposals-filter-status", label: "Status" },
  { param: "organisationId", testid: "proposals-filter-organisationId", label: "Organisation" },
  { param: "amountRequested.gte", testid: "proposals-filter-amountRequested-min", label: "Amount requested from" },
  { param: "amountRequested.lte", testid: "proposals-filter-amountRequested-max", label: "Amount requested to" },
  { param: "averageScore.gte", testid: "proposals-filter-averageScore-min", label: "Average score from" },
] as const;

interface FilterDraft {
  values: Record<string, string>;
  set: (param: string, value: string) => void;
  reset: (values: Record<string, string>) => void;
}

/** Filter drafts: what is typed but not yet applied. */
const useFilterDraft = create<FilterDraft>((set) => ({
  values: {},
  set: (param, value) => set((s) => ({ values: { ...s.values, [param]: value } })),
  reset: (values) => set({ values }),
}));

function FilterForm({ params }: { params: URLSearchParams }) {
  const { values, set, reset } = useFilterDraft();
  const key = params.toString();
  useEffect(() => {
    const v: Record<string, string> = { q: params.get("q") ?? "" };
    for (const f of FILTERS) v[f.param] = params.get(f.param) ?? "";
    reset(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const apply = (e: FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(values)) if (v.trim()) next.set(k, v.trim());
    const qs = next.toString();
    navigate(`/proposals${qs ? `?${qs}` : ""}`);
  };

  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 3 }}>
      <Box component="form" role="search" onSubmit={apply} noValidate>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "repeat(3, 1fr)" } }}>
          <TextField
            id="proposals-search"
            label="Search"
            type="search"
            value={values.q ?? ""}
            onChange={(e) => set("q", e.target.value)}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { "data-testid": "proposals-search" } }}
            sx={{ gridColumn: { md: "span 3", sm: "span 2" } }}
            placeholder="Words in the title or summary"
          />
          {FILTERS.map((f) => (
            <TextField
              key={f.param}
              id={f.testid}
              label={f.label}
              value={values[f.param] ?? ""}
              onChange={(e) => set(f.param, e.target.value)}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { "data-testid": f.testid } }}
              size="small"
            />
          ))}
        </Box>
        <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
          <Button type="submit" variant="contained">
            Apply
          </Button>
          <Button data-testid="proposals-clear-filters" onClick={() => navigate("/proposals")}>
            Clear
          </Button>
        </Stack>
      </Box>
    </Paper>
  );
}

export function ListPage({ def }: { def: ResourceDef }) {
  const params = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const filtered = def.paginated && [...params.keys()].some((k) => k !== "page");

  const apiQuery = new URLSearchParams();
  if (def.paginated) {
    for (const [k, v] of params) if (k !== "page") apiQuery.set(k, v);
    apiQuery.set("limit", String(PAGE_SIZE));
    apiQuery.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const url = def.paginated ? `/${def.path}?${apiQuery}` : `/${def.path}`;
  const query = useQuery({
    queryKey: [def.path, "list", url],
    placeholderData: def.paginated ? keepPreviousData : undefined,
    queryFn: async () => {
      if (def.paginated) return api<{ items: Record<string, unknown>[]; total: number }>("GET", url);
      const items = await api<Record<string, unknown>[]>("GET", url);
      return { items, total: items.length };
    },
  });

  const goPage = (p: number) => {
    const next = new URLSearchParams(params);
    next.set("page", String(p));
    navigate(`/${def.path}?${next}`);
  };

  const columns = def.fields.filter((f) => f.kind !== "longtext");
  const data = query.data;
  const pageCount = data ? Math.ceil(data.total / PAGE_SIZE) : 1;

  return (
    <Reveal>
      <PageHeader
        title={def.title}
        intro={def.intro}
        actions={
          <Button variant="contained" data-testid={`${def.path}-new`} {...linkProps(`/${def.path}/new`)}>
            New
          </Button>
        }
      />
      {def.paginated && <FilterForm params={params} />}
      {query.isPending ? (
        <Busy />
      ) : query.isError ? (
        <ErrorAlert testid={`${def.path}-alert`} message={errorText(query.error)} />
      ) : data && data.items.length === 0 ? (
        <Paper variant="outlined" data-testid={`${def.path}-empty`} sx={{ p: 4, textAlign: "center" }}>
          <Typography variant="h6" component="p">
            {filtered ? `No ${def.title.toLowerCase()} match these filters.` : `No ${def.title.toLowerCase()} yet.`}
          </Typography>
          {filtered ? (
            <Button sx={{ mt: 1 }} onClick={() => navigate(`/${def.path}`)}>
              Clear filters
            </Button>
          ) : (
            <Typography color="text.secondary">Use New to add the first one.</Typography>
          )}
        </Paper>
      ) : data ? (
        <>
          <RowsTable def={def} rows={data.items} fields={columns} />
          {def.paginated && (
            <>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                {data.total} in all
              </Typography>
              <Pagination testid={`${def.path}-pagination`} page={page} pageCount={pageCount} onPage={goPage} />
            </>
          )}
        </>
      ) : null}
    </Reveal>
  );
}
