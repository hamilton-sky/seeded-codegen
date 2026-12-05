import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { Alert, Box, Button, Link, Paper, Skeleton, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import { api } from "./api.ts";
import { navigate, navProps, useLocation } from "./router.tsx";
import { useRefNames, valueText, type Page, type Row } from "./data.ts";
import { SelectControl, TextControl } from "./controls.tsx";
import { PAGE_SIZE, type FieldDef, type FilterDef, type ResourceDef } from "./resources.ts";

/** The filter form's draft values, keyed by the control name ("q", "status", "amountRequested-min", ...). */
type Draft = Record<string, string>;

function draftKeys(filter: FilterDef): string[] {
  return filter.kind === "range" ? [`${filter.name}-min`, `${filter.name}-max`] : [filter.name];
}

function draftFromParams(def: ResourceDef, params: URLSearchParams): Draft {
  const draft: Draft = { q: def.search ? (params.get("q") ?? "") : "" };
  for (const filter of def.filters) {
    draftKeys(filter).forEach((key, i) => {
      draft[key] = params.get(filter.params[i]) ?? "";
    });
  }
  return draft;
}

function blankDraft(def: ResourceDef): Draft {
  return draftFromParams(def, new URLSearchParams());
}

/** The query string the filter form sends for a draft. */
function queryFromDraft(def: ResourceDef, draft: Draft): string {
  const qs = new URLSearchParams();
  if (def.search && draft.q?.trim()) qs.set("q", draft.q.trim());
  for (const filter of def.filters) {
    draftKeys(filter).forEach((key, i) => {
      const value = draft[key]?.trim();
      if (value) qs.set(filter.params[i], value);
    });
  }
  return qs.toString();
}

/** The list query: paging plus the search and filter parameters the URL carries. */
function listQuery(def: ResourceDef, params: URLSearchParams, page: number): string {
  const qs = new URLSearchParams();
  if (def.paginated) {
    qs.set("limit", String(PAGE_SIZE));
    qs.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const allowed = [...(def.search ? ["q"] : []), ...def.filters.flatMap((f) => f.params)];
  for (const key of allowed) {
    const value = params.get(key);
    if (value) qs.set(key, value);
  }
  return qs.toString();
}

/** One table of rows: the first column links to the row, reference cells show the referred row's name. */
export function DataTable({
  def,
  rows,
  fields,
  names,
}: {
  def: ResourceDef;
  rows: Row[];
  fields: FieldDef[];
  names: Record<string, Map<string, string>>;
}) {
  return (
    <TableContainer component={Paper}>
      <Table size="small" data-testid={`${def.path}-table`}>
        <TableHead>
          <TableRow>
            {fields.map((f) => (
              <TableCell key={f.name}>{f.label}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id} data-testid={`${def.path}-row-${row.id}`} hover>
              {fields.map((f, i) => {
                const text = valueText(f, row[f.name], names);
                return (
                  <TableCell key={f.name}>
                    {i === 0 ? (
                      <Link underline="hover" {...navProps(`/ui/${def.path}/${row.id}`)}>
                        {text || row.id}
                      </Link>
                    ) : (
                      text
                    )}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function FilterForm({
  def,
  draft,
  values,
  names,
}: {
  def: ResourceDef;
  draft: ReturnType<typeof createDraftStore>;
  values: Draft;
  names: Record<string, Map<string, string>>;
}) {
  const p = def.path;
  const setValue = (key: string, value: string) => draft.setState({ [key]: value });

  const apply = (event: FormEvent) => {
    event.preventDefault();
    const qs = queryFromDraft(def, draft.getState());
    navigate(`/ui/${p}${qs ? `?${qs}` : ""}`);
  };

  const clear = () => {
    draft.setState(blankDraft(def), true);
    navigate(`/ui/${p}`);
  };

  return (
    <Box component="form" role="search" onSubmit={apply} sx={{ display: "flex", flexWrap: "wrap", gap: 2, alignItems: "flex-end" }}>
      {def.search && (
        <Box sx={{ minWidth: 260, flex: "1 1 260px" }}>
          <TextControl id={`${p}-search`} label="Search" type="search" value={values.q ?? ""} onChange={(v) => setValue("q", v)} small />
        </Box>
      )}
      {def.filters.map((filter) => {
        const id = `${p}-filter-${filter.name}`;
        if (filter.kind === "range") {
          return (
            <Stack key={filter.name} direction="row" gap={1} sx={{ alignItems: "flex-end" }}>
              <Box sx={{ width: 140 }}>
                <TextControl id={`${id}-min`} label={`${filter.label} from`} value={values[`${filter.name}-min`] ?? ""} onChange={(v) => setValue(`${filter.name}-min`, v)} small />
              </Box>
              <Box sx={{ width: 140 }}>
                <TextControl id={`${id}-max`} label={`${filter.label} to`} value={values[`${filter.name}-max`] ?? ""} onChange={(v) => setValue(`${filter.name}-max`, v)} small />
              </Box>
            </Stack>
          );
        }
        if (filter.kind === "min") {
          return (
            <Box key={filter.name} sx={{ width: 180 }}>
              <TextControl id={id} label={filter.label} value={values[filter.name] ?? ""} onChange={(v) => setValue(filter.name, v)} small />
            </Box>
          );
        }
        const options =
          filter.kind === "reference"
            ? Array.from(names[filter.ref ?? ""]?.entries() ?? []).map(([value, label]) => ({ value, label }))
            : (filter.options ?? []).map((value) => ({ value, label: value }));
        return (
          <SelectControl
            key={filter.name}
            id={id}
            label={filter.label}
            value={values[filter.name] ?? ""}
            onChange={(v) => setValue(filter.name, v)}
            options={options}
            small
            anyLabel="Any"
          />
        );
      })}
      <Stack direction="row" gap={1}>
        <Button type="submit" variant="contained">
          Apply
        </Button>
        {(def.search || def.filters.length > 0) && (
          <Button type="button" variant="text" data-testid={`${p}-clear-filters`} onClick={clear}>
            Clear
          </Button>
        )}
      </Stack>
    </Box>
  );
}

function createDraftStore(def: ResourceDef, params: URLSearchParams) {
  return createStore<Draft>()(() => draftFromParams(def, params));
}

export function ListPage({ def }: { def: ResourceDef }) {
  const p = def.path;
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const page = def.paginated ? Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1) : 1;
  const [draft] = useState(() => createDraftStore(def, params));
  const values = useStore(draft);
  const names = useRefNames(def.filters.flatMap((f) => (f.ref ? [f.ref] : [])).concat(def.fields.flatMap((f) => (f.ref ? [f.ref] : []))));

  const qs = listQuery(def, params, page);
  const query = useQuery({
    queryKey: [p, "list", search],
    queryFn: () => api<Row[] | Page<Row>>("GET", qs ? `${p}?${qs}` : p),
  });

  const data = query.data;
  const rows: Row[] = Array.isArray(data) ? data : (data?.items ?? []);
  const total = Array.isArray(data) ? data.length : (data?.total ?? 0);
  const filtered = def.search || def.filters.length > 0;
  const hasFilters = Array.from(new URLSearchParams(qs).keys()).some((key) => key !== "limit" && key !== "offset");
  const listFields = def.fields.filter((f) => f.kind !== "textarea");

  const goToPage = (n: number) => {
    const next = new URLSearchParams(search);
    if (n <= 1) next.delete("page");
    else next.set("page", String(n));
    const text = next.toString();
    navigate(`/ui/${p}${text ? `?${text}` : ""}`);
  };

  return (
    <Stack gap={2}>
      <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
        <Typography variant="h4" component="h1">
          {def.title}
        </Typography>
        {def.allowCreate && (
          <Button variant="contained" data-testid={`${p}-new`} {...navProps(`/ui/${p}/new`)}>
            New
          </Button>
        )}
      </Stack>

      {filtered && <FilterForm def={def} draft={draft} values={values} names={names} />}

      {query.isPending && (
        <Paper aria-busy="true" sx={{ p: 2 }}>
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </Paper>
      )}

      {query.isError && (
        <Alert severity="error" data-testid={`${p}-alert`}>
          {query.error?.message ?? "The list could not be loaded"}
        </Alert>
      )}

      {!query.isPending && !query.isError && rows.length === 0 && (
        <Alert severity="info" data-testid={`${p}-empty`}>
          {hasFilters ? "No rows match these filters. Use Clear to remove them." : `No ${def.title.toLowerCase()} yet.`}
        </Alert>
      )}

      {!query.isPending && !query.isError && rows.length > 0 && (
        <DataTable def={def} rows={rows} fields={listFields} names={names} />
      )}

      {def.paginated && !query.isPending && !query.isError && (
        <Stack direction="row" data-testid={`${p}-pagination`} sx={{ justifyContent: "center", alignItems: "center", gap: 2 }}>
          <Button disabled={page <= 1} onClick={() => goToPage(page - 1)}>
            Previous
          </Button>
          <Typography className="pf-pagination-status">Page {page}</Typography>
          <Button disabled={page * PAGE_SIZE >= total} onClick={() => goToPage(page + 1)}>
            Next
          </Button>
        </Stack>
      )}
    </Stack>
  );
}
