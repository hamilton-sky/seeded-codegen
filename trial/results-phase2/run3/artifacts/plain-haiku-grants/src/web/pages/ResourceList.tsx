import type { FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Box, Button, Link, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import { motion } from "motion/react";
import { LoadingBlock, ErrorAlert, errorText, inputSx, labelSx } from "../components.tsx";
import { useListDrafts } from "../lib/drafts.ts";
import { linkProps, navigate, useRoute } from "../lib/router.ts";
import {
  buildQuery,
  columnsOf,
  fetchList,
  formatValue,
  PAGE_SIZE,
  refPaths,
  fieldLabel,
  useLookups,
  valuesFromUrl,
  type ResourceDef,
} from "../lib/resources.ts";
import type { ChangeEvent } from "react";

export function ResourceList({ def }: { def: ResourceDef }) {
  const route = useRoute();
  const params = route.params;
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const qs = buildQuery(def, params, page);
  const query = useQuery({
    queryKey: ["list", def.path, qs],
    queryFn: () => fetchList(def, qs),
  });
  const { lookups, loading: lookupsLoading } = useLookups(refPaths(def));

  const drafts = useListDrafts((s) => s.drafts[def.path]);
  const setDraft = useListDrafts((s) => s.setDraft);
  const formValues = drafts ?? valuesFromUrl(def, params);

  const rows = query.data?.rows ?? [];
  const total = query.data?.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const loading = query.isPending || lookupsLoading;
  const hasFilters = Boolean(params.get("q") || def.filters.some((f) => params.get(f.param)));
  const columns = columnsOf(def);

  const changeValue = (key: string, value: string) => setDraft(def.path, { ...formValues, [key]: value });

  const onApply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const sp = new URLSearchParams();
    if (def.search && formValues.q) sp.set("q", formValues.q);
    for (const f of def.filters) {
      const value = formValues[f.key];
      if (value) sp.set(f.param, value);
    }
    const out = sp.toString();
    navigate(`/${def.path}${out ? `?${out}` : ""}`);
  };

  const clearAll = () => {
    setDraft(def.path, {});
    navigate(`/${def.path}`);
  };

  const goToPage = (n: number) => {
    const sp = new URLSearchParams(params);
    sp.set("page", String(n));
    navigate(`/${def.path}?${sp.toString()}`);
  };

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
      <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center", mb: 2, flexWrap: "wrap", gap: 1 }}>
        <Typography variant="h4" component="h1">
          {def.plural}
        </Typography>
        <Button variant="contained" data-testid={`${def.path}-new`} {...linkProps(`/${def.path}/new`)}>
          New
        </Button>
      </Stack>

      {(def.search || def.filters.length > 0) && (
        <Box
          component="form"
          role="search"
          onSubmit={onApply}
          sx={{ p: 2, mb: 2, display: "flex", flexWrap: "wrap", gap: 2, alignItems: "flex-end", bgcolor: "background.paper", border: 1, borderColor: "divider", borderRadius: 1 }}
        >
          {def.search && (
            <Box sx={{ minWidth: 220, flex: 1 }}>
              <Box component="label" htmlFor={`${def.path}-search`} sx={labelSx}>
                Search
              </Box>
              <Box
                component="input"
                type="search"
                id={`${def.path}-search`}
                data-testid={`${def.path}-search`}
                value={formValues.q ?? ""}
                onChange={(e: ChangeEvent<HTMLInputElement>) => changeValue("q", e.target.value)}
                sx={inputSx}
              />
            </Box>
          )}
          {def.filters.map((f) => (
            <Box key={f.key} sx={{ minWidth: 160 }}>
              <Box component="label" htmlFor={`${def.path}-filter-${f.key}`} sx={labelSx}>
                {f.label}
              </Box>
              <Box
                component="input"
                type="text"
                id={`${def.path}-filter-${f.key}`}
                data-testid={`${def.path}-filter-${f.key}`}
                value={formValues[f.key] ?? ""}
                onChange={(e: ChangeEvent<HTMLInputElement>) => changeValue(f.key, e.target.value)}
                sx={inputSx}
              />
            </Box>
          ))}
          <Stack direction="row" gap={1}>
            <Button type="submit" variant="contained">
              Apply
            </Button>
            <Button type="button" variant="outlined" data-testid={`${def.path}-clear-filters`} onClick={clearAll}>
              Clear
            </Button>
          </Stack>
        </Box>
      )}

      {query.isError ? (
        <ErrorAlert testId={`${def.path}-alert`} message={errorText(query.error)} />
      ) : loading ? (
        <LoadingBlock />
      ) : rows.length === 0 ? (
        <Paper data-testid={`${def.path}-empty`} sx={{ p: 3 }}>
          <Typography>
            {hasFilters ? "Nothing matches these filters." : `There are no ${def.plural.toLowerCase()} yet.`}
          </Typography>
          {hasFilters && (
            <Button sx={{ mt: 1 }} onClick={clearAll}>
              Clear filters
            </Button>
          )}
        </Paper>
      ) : (
        <TableContainer component={Paper}>
          <Table size="small" data-testid={`${def.path}-table`}>
            <TableHead>
              <TableRow>
                {columns.map((f) => (
                  <TableCell key={f.name}>{fieldLabel(f)}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row) => {
                const id = String(row.id);
                return (
                  <TableRow key={id} data-testid={`${def.path}-row-${id}`}>
                    {columns.map((f, i) => {
                      const text = formatValue(f, row, lookups);
                      return (
                        <TableCell key={f.name}>
                          {i === 0 ? <Link {...linkProps(`/${def.path}/${id}`)}>{text}</Link> : text}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {def.paged && !query.isError && !loading && (
        <Stack direction="row" data-testid={`${def.path}-pagination`} sx={{ alignItems: "center", justifyContent: "flex-end", gap: 2, mt: 2 }}>
          <Button disabled={page <= 1} onClick={() => goToPage(page - 1)}>
            Previous
          </Button>
          <Typography component="span" className="pf-pagination-status">
            Page {page}
          </Typography>
          <Button disabled={page >= lastPage} onClick={() => goToPage(page + 1)}>
            Next
          </Button>
        </Stack>
      )}
    </motion.div>
  );
}
