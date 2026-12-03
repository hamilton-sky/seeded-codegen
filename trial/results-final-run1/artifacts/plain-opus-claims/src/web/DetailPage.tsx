import { Fragment, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Box, Button, Paper, Stack, Typography } from "@mui/material";
import { api, queryClient } from "./api.ts";
import { ConfirmDialog, ErrorAlert, Loading, PageHeader, RowsTable, Value, useRefLookup } from "./components.tsx";
import {
  RESOURCES,
  actionLabel,
  displayOf,
  fieldLabel,
  type ChildDef,
  type ResourceDef,
  type Row,
} from "./resources.ts";
import { navigate } from "./router.tsx";

function ChildTable({ parent, parentId, child }: { parent: ResourceDef; parentId: string; child: ChildDef }) {
  const def = RESOURCES[child.path];
  const q = useQuery({
    queryKey: [child.path, "children", parent.path, parentId],
    queryFn: () => api<Row[]>("GET", `/${parent.path}/${parentId}/${child.path}`),
  });
  return (
    <Box component="section" sx={{ mt: 4 }}>
      <Stack direction="row" sx={{ alignItems: "center", mb: 1.5 }}>
        <Typography variant="h6" component="h2" sx={{ flex: 1 }}>
          {def.title}
        </Typography>
        <Button size="small" onClick={() => navigate(`/${child.path}/new?${child.parentField}=${encodeURIComponent(parentId)}`)}>
          Add {def.singular}
        </Button>
      </Stack>
      {q.isLoading ? (
        <Loading rows={2} />
      ) : q.isError ? (
        <ErrorAlert testId={`${child.path}-alert`} message={q.error.message} />
      ) : q.data && q.data.length > 0 ? (
        <RowsTable def={def} rows={q.data} without={child.parentField} />
      ) : (
        <Typography variant="body2" color="text.secondary">
          No {def.title.toLowerCase()} yet.
        </Typography>
      )}
    </Box>
  );
}

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const [alert, setAlert] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const key = [def.path, "detail", id];
  const q = useQuery({ queryKey: key, queryFn: () => api<Row>("GET", `/${def.path}/${id}`) });
  const refs = useRefLookup(def);

  const act = useMutation({
    mutationFn: (action: string) => api<Row>("POST", `/${def.path}/${id}/${action}`),
    onMutate: () => setAlert(null),
    onSuccess: (row) => {
      queryClient.setQueryData(key, row);
      void queryClient.invalidateQueries({
        predicate: (query) => !(query.queryKey[0] === def.path && query.queryKey[1] === "detail" && query.queryKey[2] === id),
      });
    },
    onError: (err) => setAlert(err.message),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${def.path}/${id}`),
    onMutate: () => setAlert(null),
    onSuccess: () => {
      setConfirming(false);
      queryClient.removeQueries({ queryKey: key });
      void queryClient.invalidateQueries();
      navigate(`/${def.path}`);
    },
    onError: (err) => {
      setConfirming(false);
      setAlert(err.message);
    },
  });

  if (q.isLoading || refs.isLoading) return <Loading rows={6} />;
  if (q.isError || !q.data) {
    return <ErrorAlert testId={`${def.path}-alert`} message={q.error?.message ?? "Not found"} />;
  }
  const row = q.data;

  return (
    <Box>
      <PageHeader
        title={displayOf(def, row)}
        subtitle={`${def.singular.charAt(0).toUpperCase()}${def.singular.slice(1)}`}
        actions={
          <>
            {def.canEdit && (
              <Button variant="outlined" data-testid={`${def.path}-edit`} onClick={() => navigate(`/${def.path}/${id}/edit`)}>
                Edit
              </Button>
            )}
            {def.canDelete && (
              <Button variant="outlined" color="error" data-testid={`${def.path}-delete`} onClick={() => setConfirming(true)}>
                Delete
              </Button>
            )}
          </>
        }
      />

      <ErrorAlert testId={`${def.path}-alert`} message={alert} />

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
        <Box component="dl" data-testid={`${def.path}-detail`} className="detail-list">
          <dt>Id</dt>
          <dd>{row.id}</dd>
          {def.fields.map((f) => (
            <Fragment key={f.name}>
              <dt>{fieldLabel(f)}</dt>
              <dd>
                <Value field={f} text={refs.format(f, row[f.name])} />
              </dd>
            </Fragment>
          ))}
        </Box>
      </Paper>

      {def.actions.length > 0 && (
        <Paper variant="outlined" sx={{ p: 2, mt: 2 }}>
          <Typography variant="overline" color="text.secondary">
            Move this {def.singular}
          </Typography>
          <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1, mt: 0.5 }}>
            {def.actions.map((a) => (
              <Button
                key={a}
                variant={act.isPending && act.variables === a ? "contained" : "outlined"}
                data-testid={`${def.path}-action-${a}`}
                disabled={act.isPending}
                onClick={() => act.mutate(a)}
              >
                {actionLabel(a)}
              </Button>
            ))}
          </Stack>
        </Paper>
      )}

      {def.children.map((c) => (
        <ChildTable key={c.path} parent={def} parentId={row.id} child={c} />
      ))}

      <ConfirmDialog
        open={confirming}
        title={`Delete this ${def.singular}?`}
        message={`${displayOf(def, row)} will be removed for good.`}
        confirmTestId={`${def.path}-confirm-delete`}
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => setConfirming(false)}
      />
    </Box>
  );
}
