import { Fragment, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Box, Button, Link, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import ReactMarkdown from "react-markdown";
import { motion } from "motion/react";
import { LoadingBlock, ErrorAlert, errorText, labelSx } from "../components.tsx";
import { api } from "../lib/api.ts";
import { linkProps, navigate } from "../lib/router.ts";
import {
  RESOURCES,
  columnsOf,
  fetchList,
  fieldLabel,
  formatValue,
  refPaths,
  useLookups,
  type ResourceDef,
  type Row,
} from "../lib/resources.ts";

export function ResourceDetail({ def, id }: { def: ResourceDef; id: string }) {
  const qc = useQueryClient();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const row = useQuery({
    queryKey: ["row", def.path, id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
  });
  const { lookups } = useLookups(refPaths(def));

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${def.path}/${id}`),
    onSuccess: async () => {
      await qc.invalidateQueries();
      navigate(`/${def.path}`);
    },
    onError: () => {
      dialogRef.current?.close();
    },
  });

  // A move answers with the row; show that row as it now stands.
  const act = useMutation({
    mutationFn: (name: string) => api<Row>("POST", `/${def.path}/${id}/${name}`),
    onSuccess: (data) => {
      qc.setQueryData(["row", def.path, id], data);
      void qc.invalidateQueries();
    },
  });

  if (row.isError) return <ErrorAlert testId={`${def.path}-alert`} message={errorText(row.error)} />;
  if (row.isPending || !row.data) return <LoadingBlock />;

  const data = row.data;
  const failure = row.error ?? remove.error ?? act.error;
  const title = def.display ? String(data[def.display] ?? id) : `${def.singular} ${id}`;

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
      <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 2, mb: 2 }}>
        <Box>
          <Typography variant="h4" component="h1">
            {title}
          </Typography>
          <Link {...linkProps(`/${def.path}`)} sx={{ fontSize: 14 }}>
            Back to {def.plural.toLowerCase()}
          </Link>
        </Box>
        <Stack direction="row" gap={1}>
          <Button variant="outlined" data-testid={`${def.path}-edit`} {...linkProps(`/${def.path}/${id}/edit`)}>
            Edit
          </Button>
          <Button color="error" variant="outlined" data-testid={`${def.path}-delete`} onClick={() => dialogRef.current?.showModal()}>
            Delete
          </Button>
        </Stack>
      </Stack>

      {failure && <ErrorAlert testId={`${def.path}-alert`} message={errorText(failure)} />}

      {def.actions.length > 0 && (
        <Stack direction="row" gap={1} sx={{ mb: 2, flexWrap: "wrap" }}>
          {def.actions.map((name) => (
            <Button
              key={name}
              variant="contained"
              disabled={act.isPending}
              data-testid={`${def.path}-action-${name}`}
              onClick={() => act.mutate(name)}
            >
              {name.charAt(0).toUpperCase() + name.slice(1)}
            </Button>
          ))}
        </Stack>
      )}

      <Paper sx={{ p: 3 }}>
        <Box
          component="dl"
          data-testid={`${def.path}-detail`}
          sx={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: 1.5, m: 0 }}
        >
          <Box component="dt" sx={labelSx}>
            Id
          </Box>
          <Box component="dd" sx={{ m: 0 }}>
            {id}
          </Box>
          {def.fields.map((f) => (
            <Fragment key={f.name}>
              <Box component="dt" sx={labelSx}>
                {fieldLabel(f)}
              </Box>
              <Box component="dd" sx={{ m: 0, overflowWrap: "anywhere" }}>
                {f.markdown ? <ReactMarkdown>{String(data[f.name] ?? "")}</ReactMarkdown> : formatValue(f, data, lookups)}
              </Box>
            </Fragment>
          ))}
        </Box>
      </Paper>

      {def.children.map((child) => (
        <ChildTable key={child.path} childPath={child.path} refField={child.refField} parentId={id} />
      ))}

      <dialog ref={dialogRef} className="confirm-dialog" aria-label={`Delete this ${def.singular.toLowerCase()}`}>
        <Typography variant="h6" component="p" sx={{ mb: 1 }}>
          Delete this {def.singular.toLowerCase()}?
        </Typography>
        <Typography variant="body2">This cannot be undone.</Typography>
        <Stack direction="row" gap={1} sx={{ justifyContent: "flex-end", mt: 3 }}>
          <Button onClick={() => dialogRef.current?.close()}>Cancel</Button>
          <Button
            color="error"
            variant="contained"
            data-testid={`${def.path}-confirm-delete`}
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Delete
          </Button>
        </Stack>
      </dialog>
    </motion.div>
  );
}

// The rows of a child resource that refer to this row, shown in a table on the parent's page.
function ChildTable({ childPath, refField, parentId }: { childPath: string; refField: string; parentId: string }) {
  const child = RESOURCES[childPath];
  const childRows = useQuery({
    queryKey: ["list", childPath, ""],
    queryFn: async () => (await fetchList(child, "")).rows,
  });
  const { lookups } = useLookups(refPaths(child));
  const mine = (childRows.data ?? []).filter((r) => String(r[refField]) === parentId);
  const columns = columnsOf(child).filter((f) => f.name !== refField);

  return (
    <Box sx={{ mt: 3 }}>
      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
        {child.plural}
      </Typography>
      {childRows.isError ? (
        <Alert severity="error" data-testid={`${childPath}-alert`}>
          {errorText(childRows.error)}
        </Alert>
      ) : childRows.isPending ? (
        <LoadingBlock />
      ) : mine.length === 0 ? (
        <Typography data-testid={`${childPath}-empty`}>None yet.</Typography>
      ) : (
        <TableContainer component={Paper}>
          <Table size="small" data-testid={`${childPath}-table`}>
            <TableHead>
              <TableRow>
                {columns.map((f) => (
                  <TableCell key={f.name}>{fieldLabel(f)}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {mine.map((r) => (
                <TableRow key={String(r.id)} data-testid={`${childPath}-row-${String(r.id)}`}>
                  {columns.map((f) => (
                    <TableCell key={f.name}>{formatValue(f, r, lookups)}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Box>
  );
}
