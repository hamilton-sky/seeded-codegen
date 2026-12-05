import { Fragment, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Box, Button, Divider, Stack, Typography } from "@mui/material";
import { api, errorMessage } from "./api.ts";
import type { Row } from "./api.ts";
import { Busy, CellValue, ConfirmDialog, DataTable, PageHeader, Surface } from "./common.tsx";
import { Markdown } from "./Markdown.tsx";
import { navigate } from "./router.tsx";
import { displayValue, resources, useRefOptions } from "./resources.ts";
import type { ResourceDef } from "./resources.ts";

function ProposalReviews({ id }: { id: string }) {
  const def = resources.reviews;
  const list = useQuery({
    queryKey: ["reviews", "byProposal", id],
    queryFn: () => api<Row[]>("GET", `/proposals/${id}/reviews`),
  });
  return (
    <Box sx={{ mt: 4 }}>
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", mb: 1.5 }}>
        <Typography variant="h6" component="h2">
          Reviews
        </Typography>
        <Button size="small" variant="outlined" onClick={() => navigate(`/reviews/new?proposalId=${encodeURIComponent(id)}`)}>
          Score this application
        </Button>
      </Stack>
      {list.isPending ? (
        <Busy rows={2} />
      ) : list.isError ? (
        <Alert severity="error">{errorMessage(list.error)}</Alert>
      ) : list.data.length === 0 ? (
        <Typography color="text.secondary">No scores yet.</Typography>
      ) : (
        <DataTable def={def} rows={list.data} omitField="proposalId" />
      )}
    </Box>
  );
}

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const qc = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const detailKey = [def.path, "detail", id];

  const detail = useQuery({ queryKey: detailKey, queryFn: () => api<Row>("GET", `/${def.path}/${id}`) });
  const refField = def.fields.find((f) => f.kind === "ref");
  const refs = useRefOptions(refField?.ref);
  const refLabels = useMemo(() => new Map((refs.data ?? []).map((o) => [o.id, o.label])), [refs.data]);

  const action = useMutation({
    mutationFn: (name: string) => api<Row>("POST", `/${def.path}/${id}/${name}`),
    onSuccess: async (row) => {
      setActionError(null);
      qc.setQueryData(detailKey, row);
      await qc.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === def.path && q.queryKey[1] === "detail" && q.queryKey[2] === id),
      });
    },
    onError: (err) => setActionError(errorMessage(err)),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${def.path}/${id}`),
    onSuccess: async () => {
      setConfirming(false);
      qc.removeQueries({ queryKey: detailKey });
      navigate(`/${def.path}`);
      await qc.invalidateQueries();
    },
    onError: (err) => {
      setConfirming(false);
      setActionError(errorMessage(err));
    },
  });

  if (detail.isPending) return <Busy rows={6} />;
  if (detail.isError) {
    return (
      <>
        <PageHeader title={`${def.singular[0]!.toUpperCase()}${def.singular.slice(1)}`} />
        <Alert severity="error" data-testid={`${def.path}-alert`}>
          {errorMessage(detail.error)}
        </Alert>
      </>
    );
  }
  const row = detail.data;
  const title = def.displayField ? displayValue(def, row) : `${def.singular[0]!.toUpperCase()}${def.singular.slice(1)}`;

  return (
    <>
      <PageHeader
        title={title}
        subtitle={def.plural}
        actions={
          <>
            <Button variant="outlined" data-testid={`${def.path}-edit`} onClick={() => navigate(`/${def.path}/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="outlined" color="error" data-testid={`${def.path}-delete`} onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        }
      />
      {actionError ? (
        <Alert severity="error" data-testid={`${def.path}-alert`} sx={{ mb: 2 }} onClose={() => setActionError(null)}>
          {actionError}
        </Alert>
      ) : null}
      {def.actions.length > 0 ? (
        <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1, mb: 2 }}>
          {def.actions.map((a) => (
            <Button
              key={a.name}
              variant={a.name === "fund" ? "contained" : "outlined"}
              data-testid={`${def.path}-action-${a.name}`}
              disabled={action.isPending}
              onClick={() => action.mutate(a.name)}
            >
              {a.label}
            </Button>
          ))}
        </Stack>
      ) : null}
      <Surface>
        <Box
          component="dl"
          data-testid={`${def.path}-detail`}
          sx={{
            m: 0,
            display: "grid",
            gridTemplateColumns: { xs: "1fr", sm: "minmax(150px, max-content) 1fr" },
            columnGap: 3,
            rowGap: { xs: 0.5, sm: 1.5 },
            "& dt": { color: "text.secondary", fontWeight: 600, mt: { xs: 1, sm: 0 } },
            "& dd": { m: 0, minWidth: 0, overflowWrap: "anywhere" },
          }}
        >
          <dt>Id</dt>
          <dd>{row.id}</dd>
          {def.fields.map((f) => (
            <Fragment key={f.name}>
              <dt>{f.label}</dt>
              <dd>
                {f.markdown && typeof row[f.name] === "string" ? (
                  <Markdown source={row[f.name] as string} />
                ) : (
                  <CellValue field={f} value={row[f.name]} refLabels={refLabels} />
                )}
              </dd>
            </Fragment>
          ))}
        </Box>
      </Surface>
      {def.path === "proposals" ? (
        <>
          <Divider sx={{ mt: 4, opacity: 0 }} />
          <ProposalReviews id={id} />
        </>
      ) : null}
      <ConfirmDialog
        open={confirming}
        title={`Delete this ${def.singular}?`}
        message="This can't be undone."
        confirmTestId={`${def.path}-confirm-delete`}
        busy={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}
