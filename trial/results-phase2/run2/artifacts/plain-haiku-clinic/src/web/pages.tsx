import {
  Box,
  Button,
  Link as MuiLink,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { api } from "./api.ts";
import { buildBody, displayValue, errorText, fieldLabel, filterSpecs, initialValues, inputProps, PAGE_SIZE } from "./common.ts";
import { useOne, useRefs } from "./data.ts";
import { navigate, useLocation } from "./router.ts";
import type { Page, ResourceDef, Row } from "./resources.ts";
import { FieldControl, Loading, Notice, PageFrame } from "./ui.tsx";

// ---------------------------------------------------------------- list

export function ListPage({ def }: { def: ResourceDef }) {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const specs = filterSpecs(def);

  const query = new URLSearchParams();
  for (const s of specs) {
    const v = params.get(s.param);
    if (v) query.set(s.param, v);
  }
  const filtered = query.toString() !== "";
  query.set("limit", String(PAGE_SIZE));
  query.set("offset", String((page - 1) * PAGE_SIZE));

  const list = useQuery({
    queryKey: [def.path, "list", query.toString()],
    queryFn: () => api<Page>("GET", `/${def.path}?${query.toString()}`),
  });
  const refs = useRefs();
  const drafts = def.draft((s) => s.values);

  // The form shows the filters in the URL; a new URL resets the drafts to match it.
  useEffect(() => {
    const next: Record<string, string> = {};
    for (const s of specs) next[s.draft] = params.get(s.param) ?? "";
    def.draft.getState().replace(next);
  }, [search]);

  const apply = () => {
    const next = new URLSearchParams();
    for (const s of specs) {
      const v = (drafts[s.draft] ?? "").trim();
      if (v) next.set(s.param, v);
    }
    const qs = next.toString();
    navigate(`/ui/${def.path}${qs ? `?${qs}` : ""}`);
  };
  const clear = () => {
    def.draft.getState().replace({});
    navigate(`/ui/${def.path}`);
  };
  const goPage = (n: number) => {
    const next = new URLSearchParams(search);
    next.set("page", String(n));
    navigate(`/ui/${def.path}?${next.toString()}`);
  };

  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  const cols = def.fields.filter((f) => f.kind !== "textarea");

  const newButton = (
    <Button variant="contained" data-testid={`${def.path}-new`} onClick={() => navigate(`/ui/${def.path}/new`)}>
      New
    </Button>
  );

  let body;
  if (list.isPending) {
    body = <Loading />;
  } else if (list.isError) {
    body = (
      <Notice testid={`${def.path}-alert`}>{errorText(list.error)}</Notice>
    );
  } else if (items.length === 0) {
    body = (
      <Paper data-testid={`${def.path}-empty`} sx={{ p: 4, textAlign: "center" }}>
        <Typography>{filtered ? "No rows match these filters." : `No ${def.title.toLowerCase()} yet.`}</Typography>
        {filtered && (
          <Button sx={{ mt: 1 }} onClick={clear}>
            Clear filters
          </Button>
        )}
      </Paper>
    );
  } else {
    body = (
      <>
        <TableContainer component={Paper}>
          <Table data-testid={`${def.path}-table`}>
            <TableHead>
              <TableRow>
                {cols.map((f) => (
                  <TableCell key={f.name}>{fieldLabel(f)}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((row) => (
                <TableRow key={row.id} data-testid={`${def.path}-row-${row.id}`} hover>
                  {cols.map((f, i) => {
                    const text = displayValue(f, row, refs.nameOf);
                    const href = `/ui/${def.path}/${row.id}`;
                    return (
                      <TableCell key={f.name}>
                        {i === 0 ? (
                          <MuiLink
                            href={href}
                            underline="hover"
                            onClick={(e: MouseEvent<HTMLAnchorElement>) => {
                              e.preventDefault();
                              navigate(href);
                            }}
                          >
                            {text}
                          </MuiLink>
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
        <Stack
          data-testid={`${def.path}-pagination`}
          direction="row"
          alignItems="center"
          justifyContent="flex-end"
          spacing={2}
          sx={{ mt: 2 }}
        >
          <Button disabled={page <= 1} onClick={() => goPage(page - 1)}>
            Previous
          </Button>
          <Typography className="pf-pagination-status">Page {page}</Typography>
          <Button disabled={page * PAGE_SIZE >= total} onClick={() => goPage(page + 1)}>
            Next
          </Button>
        </Stack>
      </>
    );
  }

  return (
    <PageFrame title={def.title} actions={newButton}>
      {specs.length > 0 && (
        <Paper sx={{ p: 2 }}>
          <Box component="form" role="search" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); apply(); }}>
            <Stack direction={{ xs: "column", md: "row" }} spacing={2} alignItems={{ md: "flex-end" }}>
              {specs.map((s) => (
                <TextField
                  key={s.draft}
                  id={s.testid}
                  label={s.label}
                  size="small"
                  value={drafts[s.draft] ?? ""}
                  onChange={(e) => def.draft.getState().setValue(s.draft, e.target.value)}
                  slotProps={{ htmlInput: inputProps(s.testid) }}
                />
              ))}
              <Button type="submit" variant="outlined">
                Apply
              </Button>
              <Button data-testid={`${def.path}-clear-filters`} onClick={clear}>
                Clear
              </Button>
            </Stack>
          </Box>
        </Paper>
      )}
      {body}
    </PageFrame>
  );
}

// ---------------------------------------------------------------- detail

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const qc = useQueryClient();
  const one = useOne(def.path, id);
  const refs = useRefs();
  const [notice, setNotice] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  const act = useMutation({
    mutationFn: (name: string) => api<Row>("POST", `/${def.path}/${id}/${name}`),
    onSuccess: (row) => {
      setNotice(null);
      qc.setQueryData([def.path, "one", id], row);
      void qc.invalidateQueries({ queryKey: [def.path] });
    },
    onError: (e) => setNotice(errorText(e)),
  });

  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/${def.path}/${id}`),
    onSuccess: () => {
      dialog.current?.close();
      void qc.invalidateQueries({ queryKey: [def.path] });
      navigate(`/ui/${def.path}`);
    },
    onError: (e) => {
      dialog.current?.close();
      setNotice(errorText(e));
    },
  });

  if (one.isPending) return <PageFrame title="Loading"><Loading /></PageFrame>;
  if (one.isError || !one.data) {
    return (
      <PageFrame title={def.singular}>
        <Notice testid={`${def.path}-alert`}>{errorText(one.error)}</Notice>
      </PageFrame>
    );
  }
  const row = one.data;

  return (
    <PageFrame
      title={def.titleOf(row)}
      actions={
        <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ gap: 1 }}>
          <Button variant="contained" data-testid={`${def.path}-edit`} onClick={() => navigate(`/ui/${def.path}/${id}/edit`)}>
            Edit
          </Button>
          {def.canDelete && (
            <Button color="error" data-testid={`${def.path}-delete`} onClick={() => dialog.current?.showModal()}>
              Delete
            </Button>
          )}
          {def.actions.map((a) => (
            <Button
              key={a.name}
              variant="outlined"
              data-testid={`${def.path}-action-${a.name}`}
              disabled={act.isPending}
              onClick={() => act.mutate(a.name)}
            >
              {a.label}
            </Button>
          ))}
        </Stack>
      }
    >
      {notice && <Notice testid={`${def.path}-alert`}>{notice}</Notice>}
      <Paper sx={{ p: 3 }}>
        <Box
          component="dl"
          data-testid={`${def.path}-detail`}
          sx={{ m: 0, display: "grid", gridTemplateColumns: "max-content 1fr", columnGap: 3, rowGap: 1.5 }}
        >
          <Box component="dt" sx={{ m: 0, color: "text.secondary" }}>
            Id
          </Box>
          <Box component="dd" sx={{ m: 0, fontWeight: 500 }}>
            {row.id}
          </Box>
          {def.fields.map((f) => (
            <Fragment key={f.name}>
              <Box component="dt" sx={{ m: 0, color: "text.secondary" }}>
                {fieldLabel(f)}
              </Box>
              <Box component="dd" sx={{ m: 0, fontWeight: 500 }}>
                {displayValue(f, row, refs.nameOf)}
              </Box>
            </Fragment>
          ))}
        </Box>
      </Paper>

      {def.canDelete && (
        <Box
          component="dialog"
          ref={dialog}
          aria-label={`Delete this ${def.singular.toLowerCase()}`}
          sx={{
            p: 3,
            border: 0,
            borderRadius: 3,
            bgcolor: "background.paper",
            color: "text.primary",
            boxShadow: 8,
            maxWidth: 420,
            "&::backdrop": { bgcolor: "rgba(0,0,0,0.4)" },
          }}
        >
          <Typography variant="h6" component="h2">
            Delete this {def.singular.toLowerCase()}?
          </Typography>
          <Typography sx={{ mt: 1 }}>This cannot be undone.</Typography>
          <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ mt: 3 }}>
            <Button onClick={() => dialog.current?.close()}>Cancel</Button>
            <Button
              variant="contained"
              color="error"
              data-testid={`${def.path}-confirm-delete`}
              disabled={del.isPending}
              onClick={() => del.mutate()}
            >
              Delete
            </Button>
          </Stack>
        </Box>
      )}
    </PageFrame>
  );
}

// ---------------------------------------------------------------- new and edit

export function FormPage({ def, id }: { def: ResourceDef; id?: string }) {
  const one = useOne(def.path, id ?? "");
  if (!id) {
    return (
      <PageFrame title={`New ${def.singular.toLowerCase()}`}>
        <FormBody def={def} />
      </PageFrame>
    );
  }
  if (one.isPending) return <PageFrame title="Loading"><Loading /></PageFrame>;
  if (one.isError || !one.data) {
    return (
      <PageFrame title={def.singular}>
        <Notice testid={`${def.path}-alert`}>{errorText(one.error)}</Notice>
      </PageFrame>
    );
  }
  return (
    <PageFrame title={`Edit ${def.singular.toLowerCase()}`}>
      <FormBody key={id} def={def} row={one.data} />
    </PageFrame>
  );
}

function FormBody({ def, row }: { def: ResourceDef; row?: Row }) {
  const qc = useQueryClient();
  const refs = useRefs();
  const [values, setValues] = useState<Record<string, string>>(() => (row ? initialValues(def, row) : {}));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      row ? api<Row>("PATCH", `/${def.path}/${row.id}`, body) : api<Row>("POST", `/${def.path}`, body),
    onSuccess: (saved) => {
      qc.setQueryData([def.path, "one", saved.id], saved);
      void qc.invalidateQueries({ queryKey: [def.path] });
      void qc.invalidateQueries({ queryKey: ["ref"] });
      navigate(`/ui/${def.path}/${saved.id}`);
    },
    onError: (e) => setFormError(errorText(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const body = buildBody(def, values, row ? "edit" : "create");
    const checked = (row ? def.patchSchema : def.createSchema).safeParse(body);
    if (!checked.success) {
      const next: Record<string, string> = {};
      for (const issue of checked.error.issues) {
        const key = issue.path.length > 0 ? String(issue.path[0]) : "";
        if (key && !(key in next)) next[key] = issue.message;
        else if (!key) setFormError(issue.message);
      }
      setErrors(next);
      return;
    }
    setErrors({});
    save.mutate(body);
  };

  const back = row ? `/ui/${def.path}/${row.id}` : `/ui/${def.path}`;

  return (
    <Paper sx={{ p: 3 }}>
      <Box component="form" noValidate onSubmit={submit}>
        <Stack spacing={2.5}>
          {formError && <Notice testid={`${def.path}-form-error`}>{formError}</Notice>}
          {def.fields.map((f) => {
            if (f.form === "both") {
              return (
                <FieldControl
                  key={f.name}
                  def={def}
                  field={f}
                  value={values[f.name] ?? ""}
                  error={errors[f.name]}
                  refs={refs.lists}
                  onChange={(v) => setValues((prev) => ({ ...prev, [f.name]: v }))}
                />
              );
            }
            if (!row) return null;
            return (
              <FieldControl
                key={f.name}
                def={def}
                field={f}
                readOnly
                value={displayValue(f, row, refs.nameOf)}
                refs={refs.lists}
              />
            );
          })}
          <Stack direction="row" spacing={1} justifyContent="flex-end">
            <Button onClick={() => navigate(back)}>Cancel</Button>
            <Button type="submit" variant="contained" data-testid={`${def.path}-submit`} disabled={save.isPending}>
              {row ? "Save" : "Create"}
            </Button>
          </Stack>
        </Stack>
      </Box>
    </Paper>
  );
}
