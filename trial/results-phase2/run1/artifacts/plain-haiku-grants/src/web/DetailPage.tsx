import { Fragment, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import ReactMarkdown from "react-markdown";
import { Alert, Box, Button, Paper, Skeleton, Stack, Typography } from "@mui/material";
import { api, queryClient } from "./api.ts";
import { navigate, navProps } from "./router.tsx";
import { DataTable } from "./ListPage.tsx";
import { displayName, useRefNames, valueText, type Row } from "./data.ts";
import { PROPOSAL_ACTIONS, RESOURCES, refPaths, type FieldDef, type ResourceDef } from "./resources.ts";

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const p = def.path;
  const [confirming, setConfirming] = useState(false);
  const detail = useQuery({
    queryKey: [p, "one", id],
    queryFn: () => api<Row>("GET", `${p}/${id}`),
  });
  const names = useRefNames(refPaths(def));
  const reviews = useQuery({
    queryKey: [p, id, "reviews"],
    queryFn: () => api<Row[]>("GET", `${p}/${id}/reviews`),
    enabled: p === "proposals" && detail.isSuccess,
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `${p}/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries();
      navigate(`/ui/${p}`);
    },
    onSettled: () => setConfirming(false),
  });

  const move = useMutation({
    mutationFn: (action: string) => api<Row>("POST", `${p}/${id}/${action}`),
    onSuccess: (row) => {
      queryClient.setQueryData([p, "one", id], row);
      queryClient.invalidateQueries();
    },
  });

  if (detail.isPending) {
    return (
      <Paper aria-busy="true" sx={{ p: 2 }}>
        <Skeleton />
        <Skeleton />
        <Skeleton />
      </Paper>
    );
  }
  if (detail.isError) {
    return (
      <Alert severity="error" data-testid={`${p}-alert`}>
        {detail.error.message}
      </Alert>
    );
  }

  const row = detail.data;
  const message = remove.error?.message ?? move.error?.message;
  const status = String(row.status ?? "");
  const actions = p === "proposals" ? PROPOSAL_ACTIONS.filter((a) => a.from.includes(status)) : [];
  const detailFields: FieldDef[] = def.fields;
  const childFields = RESOURCES.reviews.fields.filter((f) => f.name !== "proposalId");

  return (
    <Stack gap={2}>
      <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
        <Typography variant="h4" component="h1">
          {displayName(def, row)}
        </Typography>
        <Stack direction="row" gap={1}>
          {def.allowEdit && (
            <Button variant="outlined" data-testid={`${p}-edit`} {...navProps(`/ui/${p}/${id}/edit`)}>
              Edit
            </Button>
          )}
          {def.allowDelete && (
            <Button variant="outlined" color="error" data-testid={`${p}-delete`} onClick={() => setConfirming(true)}>
              Delete
            </Button>
          )}
        </Stack>
      </Stack>

      {message && (
        <Alert severity="error" data-testid={`${p}-alert`}>
          {message}
        </Alert>
      )}

      {actions.length > 0 && (
        <Stack direction="row" gap={1} sx={{ flexWrap: "wrap" }}>
          {actions.map((action) => (
            <Button
              key={action.move}
              variant="contained"
              data-testid={`${p}-action-${action.move}`}
              disabled={move.isPending}
              onClick={() => move.mutate(action.move)}
            >
              {action.label}
            </Button>
          ))}
          {status === "in-review" && (
            <Button variant="outlined" data-testid="proposals-score" {...navProps(`/ui/reviews/new?proposalId=${id}`)}>
              Score this application
            </Button>
          )}
        </Stack>
      )}

      <Paper sx={{ p: 2 }}>
        <Box
          component="dl"
          data-testid={`${p}-detail`}
          sx={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: 1.25, columnGap: 3, m: 0 }}
        >
          <Box component="dt" sx={{ fontWeight: 600 }}>
            Id
          </Box>
          <Box component="dd" sx={{ m: 0, wordBreak: "break-all" }}>
            {row.id}
          </Box>
          {detailFields.map((f) => (
            <Fragment key={f.name}>
              <Box component="dt" sx={{ fontWeight: 600 }}>
                {f.label}
              </Box>
              <Box component="dd" sx={{ m: 0, overflowWrap: "anywhere" }}>
                {f.name === "summary" ? (
                  <ReactMarkdown>{String(row[f.name] ?? "")}</ReactMarkdown>
                ) : (
                  valueText(f, row[f.name], names)
                )}
              </Box>
            </Fragment>
          ))}
        </Box>
      </Paper>

      {p === "proposals" && (
        <Stack gap={1}>
          <Typography variant="h6" component="h2">
            Scores
          </Typography>
          {reviews.isPending && (
            <Paper aria-busy="true" sx={{ p: 2 }}>
              <Skeleton />
            </Paper>
          )}
          {reviews.isError && <Alert severity="error">{reviews.error.message}</Alert>}
          {reviews.isSuccess && reviews.data.length === 0 && (
            <Alert severity="info" data-testid="reviews-empty">
              No scores yet.
            </Alert>
          )}
          {reviews.isSuccess && reviews.data.length > 0 && (
            <DataTable def={RESOURCES.reviews} rows={reviews.data} fields={childFields} names={{}} />
          )}
        </Stack>
      )}

      {confirming && (
        <Box
          component="dialog"
          open
          aria-label={`Delete this ${def.singular.toLowerCase()}`}
          sx={{
            position: "fixed",
            inset: 0,
            m: "auto",
            height: "fit-content",
            width: "min(420px, 90vw)",
            p: 3,
            borderRadius: 2,
            border: 0,
            bgcolor: "background.paper",
            color: "text.primary",
            boxShadow: 8,
            zIndex: 1300,
          }}
        >
          <Typography variant="h6" component="h2">
            Delete this {def.singular.toLowerCase()}?
          </Typography>
          <Typography sx={{ mt: 1, mb: 2 }}>This cannot be undone.</Typography>
          <Stack direction="row" gap={1} sx={{ justifyContent: "flex-end" }}>
            <Button onClick={() => setConfirming(false)}>Cancel</Button>
            <Button
              variant="contained"
              color="error"
              data-testid={`${p}-confirm-delete`}
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Delete
            </Button>
          </Stack>
        </Box>
      )}
    </Stack>
  );
}
