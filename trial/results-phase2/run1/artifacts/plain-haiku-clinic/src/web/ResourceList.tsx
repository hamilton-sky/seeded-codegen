import { useState, type FormEvent } from "react";
import { Link as RouterLink, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import {
  Alert,
  Box,
  Button,
  Link,
  Paper,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { api, messageOf, type Page } from "./api.ts";
import { FieldLabel, SelectInput, TextInput } from "./controls.tsx";
import { cellText, fieldLabel, labelOf } from "./format.ts";
import { useRefOptions, type Option } from "./hooks.ts";
import type { FilterDef, ResourceConfig } from "./resources.ts";

const PAGE = 20;

interface Control {
  key: string;
  param: string;
  testid: string;
  label: string;
  kind: "text" | "select";
  options: { value: string; label: string }[];
}

/** The filter controls of a list, one per filter (a range is two inputs). */
function buildControls(config: ResourceConfig, refOptions: Record<string, Option[]>): Control[] {
  const out: Control[] = [];
  for (const f of config.filters as FilterDef[]) {
    const testid = `${config.path}-filter-${f.field}`;
    if (f.kind === "range") {
      out.push({ key: `${f.field}-min`, param: f.minParam, testid: `${testid}-min`, label: `${fieldLabel(f.field)} from`, kind: "text", options: [] });
      out.push({ key: `${f.field}-max`, param: f.maxParam, testid: `${testid}-max`, label: `${fieldLabel(f.field)} to`, kind: "text", options: [] });
    } else if (f.kind === "ref") {
      out.push({
        key: f.field,
        param: f.field,
        testid,
        label: labelOf(config.refs, f.field),
        kind: "select",
        options: (refOptions[f.field] ?? []).map((o) => ({ value: o.id, label: o.label })),
      });
    } else {
      out.push({
        key: f.field,
        param: f.field,
        testid,
        label: fieldLabel(f.field),
        kind: "select",
        options: f.options.map((o) => ({ value: o, label: o })),
      });
    }
  }
  return out;
}

interface DraftState {
  values: Record<string, string>;
  setValue: (key: string, value: string) => void;
  reset: (values: Record<string, string>) => void;
}

/** Filter draft for one list: typing does not change the list until Apply. */
function createDraftStore(initial: Record<string, string>) {
  return createStore<DraftState>()((set) => ({
    values: initial,
    setValue: (key, value) => set((s) => ({ values: { ...s.values, [key]: value } })),
    reset: (values) => set({ values }),
  }));
}

export function ResourceList({ config }: { config: ResourceConfig }) {
  const [params, setParams] = useSearchParams();
  const refOptions = useRefOptions(config.refs);
  const controls = buildControls(config, refOptions);
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);

  const [draftStore] = useState(() =>
    createDraftStore(Object.fromEntries(buildControls(config, {}).map((c) => [c.key, params.get(c.param) ?? ""]))),
  );
  const draft = useStore(draftStore, (s) => s.values);

  const query = new URLSearchParams({ limit: String(PAGE), offset: String((page - 1) * PAGE) });
  for (const c of controls) {
    const value = params.get(c.param);
    if (value) query.set(c.param, value);
  }
  const qs = query.toString();
  const list = useQuery({
    queryKey: ["list", config.path, qs],
    queryFn: () => api<Page>(`/${config.path}?${qs}`),
  });

  const filtered = controls.some((c) => params.get(c.param));
  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;

  function apply(event: FormEvent) {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const c of controls) {
      const value = (draft[c.key] ?? "").trim();
      if (value) next.set(c.param, value);
    }
    setParams(next);
  }

  function clear() {
    draftStore.getState().reset(Object.fromEntries(controls.map((c) => [c.key, ""])));
    setParams(new URLSearchParams());
  }

  function goToPage(n: number) {
    const next = new URLSearchParams(params);
    if (n <= 1) next.delete("page");
    else next.set("page", String(n));
    setParams(next);
  }

  return (
    <Stack spacing={2.5}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
        <Typography variant="h4" component="h1">
          {config.title}
        </Typography>
        <Button variant="contained" component={RouterLink} to={`/${config.path}/new`} data-testid={`${config.path}-new`}>
          New
        </Button>
      </Stack>

      {controls.length > 0 && (
        <Paper component="form" role="search" onSubmit={apply} sx={{ p: 2 }}>
          <Stack direction={{ xs: "column", md: "row" }} spacing={2} alignItems={{ md: "flex-end" }} flexWrap="wrap">
            {controls.map((c) => (
              <Box key={c.key} sx={{ minWidth: 180, flex: 1 }}>
                <FieldLabel htmlFor={c.testid}>{c.label}</FieldLabel>
                {c.kind === "text" ? (
                  <TextInput
                    id={c.testid}
                    data-testid={c.testid}
                    name={c.key}
                    value={draft[c.key] ?? ""}
                    placeholder="2031-04-10T09:00:00Z"
                    onChange={(e) => draftStore.getState().setValue(c.key, e.target.value)}
                  />
                ) : (
                  <SelectInput
                    id={c.testid}
                    data-testid={c.testid}
                    name={c.key}
                    value={draft[c.key] ?? ""}
                    onChange={(e) => draftStore.getState().setValue(c.key, e.target.value)}
                  >
                    <option value="">Any</option>
                    {c.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </SelectInput>
                )}
              </Box>
            ))}
            <Stack direction="row" spacing={1}>
              <Button type="submit" variant="contained">
                Apply
              </Button>
              <Button type="button" data-testid={`${config.path}-clear-filters`} onClick={clear}>
                Clear
              </Button>
            </Stack>
          </Stack>
        </Paper>
      )}

      <Box aria-busy={list.isPending ? true : undefined}>
        {list.isError ? (
          <Alert severity="error" data-testid={`${config.path}-alert`}>
            {messageOf(list.error)}
          </Alert>
        ) : list.isPending ? (
          <Stack spacing={1}>
            <Skeleton variant="rounded" height={48} />
            <Skeleton variant="rounded" height={48} />
            <Skeleton variant="rounded" height={48} />
          </Stack>
        ) : items.length === 0 ? (
          <Paper data-testid={`${config.path}-empty`} sx={{ p: 3 }}>
            <Typography>
              {filtered ? "No matches for these filters." : `No ${config.title.toLowerCase()} yet.`}
            </Typography>
            {filtered && (
              <Button onClick={clear} sx={{ mt: 1 }}>
                Clear filters
              </Button>
            )}
          </Paper>
        ) : (
          <TableContainer component={Paper}>
            <Table size="small" data-testid={`${config.path}-table`}>
              <TableHead>
                <TableRow>
                  {config.columns.map((name) => (
                    <TableCell key={name} sx={{ fontWeight: 700 }}>
                      {labelOf(config.refs, name)}
                    </TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((row) => (
                  <TableRow key={row.id} hover data-testid={`${config.path}-row-${row.id}`}>
                    {config.columns.map((name, i) => {
                      const text = cellText(name, row[name], refOptions);
                      return (
                        <TableCell key={name}>
                          {i === 0 ? (
                            <Link component={RouterLink} to={`/${config.path}/${row.id}`} underline="hover">
                              {text}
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
        )}
      </Box>

      <Stack
        direction="row"
        justifyContent="center"
        alignItems="center"
        spacing={2}
        data-testid={`${config.path}-pagination`}
      >
        <Button onClick={() => goToPage(page - 1)} disabled={page <= 1}>
          Previous
        </Button>
        <Typography className="pf-pagination-status">Page {page}</Typography>
        <Button onClick={() => goToPage(page + 1)} disabled={page * PAGE >= total}>
          Next
        </Button>
      </Stack>
    </Stack>
  );
}
