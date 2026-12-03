import { useQuery } from "@tanstack/react-query";
import { Box, Button, Paper, Stack, TextField, Typography } from "@mui/material";
import { api, type Page } from "./api.ts";
import { ErrorAlert, Loading, PageHeader, Pagination, RowsTable, useRefLookup } from "./components.tsx";
import { fieldLabel, fieldOf, type ResourceDef, type Row } from "./resources.ts";
import { navigate, useSearchParam } from "./router.tsx";
import { filterStore } from "./stores.ts";

const PAGE_SIZE = 10;

export function ListPage({ def }: { def: ResourceDef }) {
  const useFilters = filterStore(def.path);
  const draft = useFilters((s) => s.draft);
  const applied = useFilters((s) => s.applied);
  const setDraft = useFilters((s) => s.setDraft);
  const apply = useFilters((s) => s.apply);

  const pageParam = Number(useSearchParam("page") ?? "1");
  const page = Number.isInteger(pageParam) && pageParam >= 1 ? pageParam : 1;

  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(applied)) if (v.trim()) params.set(k, v.trim());
  if (def.paginated) {
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const qs = params.toString();

  const q = useQuery({
    queryKey: [def.path, "list", qs],
    queryFn: async (): Promise<Page> => {
      const url = `/${def.path}${qs ? `?${qs}` : ""}`;
      if (def.paginated) return api<Page>("GET", url);
      const items = await api<Row[]>("GET", url);
      return { items, total: items.length };
    },
  });
  const refs = useRefLookup(def);
  const loading = q.isLoading || refs.isLoading;

  return (
    <Box>
      <PageHeader
        title={def.title}
        subtitle={def.blurb}
        actions={
          <Button variant="contained" data-testid={`${def.path}-new`} onClick={() => navigate(`/${def.path}/new`)}>
            New
          </Button>
        }
      />

      {def.filters.length > 0 && (
        <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
          <Box
            component="form"
            aria-label="Filters"
            onSubmit={(e) => {
              e.preventDefault();
              apply();
              if (def.paginated && page !== 1) navigate(`/${def.path}`);
            }}
          >
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ alignItems: { sm: "center" } }}>
              {def.filters.map((name) => {
                const f = fieldOf(def, name);
                const id = `${def.path}-filter-${name}`;
                return (
                  <TextField
                    key={name}
                    id={id}
                    label={fieldLabel(f)}
                    size="small"
                    value={draft[name] ?? ""}
                    onChange={(e) => setDraft(name, e.target.value)}
                    placeholder={f.options ? f.options.join(" / ") : undefined}
                    slotProps={{ htmlInput: { "data-testid": id, type: "text" }, inputLabel: { shrink: true } }}
                  />
                );
              })}
              <Button type="submit" variant="outlined">
                Apply
              </Button>
            </Stack>
          </Box>
        </Paper>
      )}

      {loading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorAlert testId={`${def.path}-alert`} message={q.error.message} />
      ) : q.data && q.data.items.length > 0 ? (
        <RowsTable def={def} rows={q.data.items} />
      ) : (
        <Paper variant="outlined" data-testid={`${def.path}-empty`} sx={{ p: 4, textAlign: "center" }}>
          <Typography variant="h6" component="p">
            No {def.title.toLowerCase()} here
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {Object.values(applied).some((v) => v.trim())
              ? "Nothing matches these filters."
              : `Use New to add the first ${def.singular}.`}
          </Typography>
        </Paper>
      )}

      {def.paginated && (
        <Pagination
          testId={`${def.path}-pagination`}
          page={page}
          total={q.data?.total ?? null}
          hasNext={q.data ? page * PAGE_SIZE < q.data.total : false}
          onMove={(p) => navigate(`/${def.path}?page=${p}`)}
        />
      )}
    </Box>
  );
}
