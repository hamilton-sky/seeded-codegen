import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { PROPOSAL_MOVES } from "../../shared/proposals.ts";
import { api, errorText, useSession } from "../api.ts";
import { displayOf, formatValue, humanize, labelOf, resourceByPath, type ResourceDef } from "../resources.ts";
import { linkProps, navigate } from "../router.tsx";
import { Busy, ConfirmDialog, DetailList, ErrorAlert, Markdown, PageHeader, Reveal, RowsTable, useRefNames } from "../ui.tsx";

type Row = Record<string, unknown>;

const STATUS_COLOR: Record<string, "default" | "info" | "warning" | "success" | "error" | "secondary"> = {
  draft: "default",
  submitted: "info",
  "in-review": "warning",
  funded: "success",
  declined: "error",
  withdrawn: "secondary",
};

function ProposalReviews({ proposalId, status }: { proposalId: string; status: string }) {
  const reviewsDef = resourceByPath.reviews;
  const role = useSession((s) => s.role);
  const query = useQuery({
    queryKey: ["reviews", "of", proposalId],
    queryFn: () => api<Row[]>("GET", `/proposals/${proposalId}/reviews`),
  });
  return (
    <Box sx={{ mt: 4 }}>
      <Stack direction="row" sx={{ mb: 1.5, alignItems: "center", justifyContent: "space-between" }}>
        <Typography variant="h6" component="h2">
          Reviews
        </Typography>
        {status === "in-review" && role === "reviewer" && (
          <Button variant="outlined" size="small" {...linkProps(`/reviews/new?proposalId=${proposalId}`)}>
            Score this application
          </Button>
        )}
      </Stack>
      {query.isPending ? (
        <Busy rows={2} />
      ) : query.isError ? (
        <ErrorAlert testid="reviews-alert" message={errorText(query.error)} />
      ) : query.data.length === 0 ? (
        <Typography color="text.secondary" data-testid="reviews-empty">
          No scores yet.
        </Typography>
      ) : (
        <RowsTable def={reviewsDef} rows={query.data} fields={reviewsDef.fields.filter((f) => f.name !== "proposalId")} />
      )}
    </Box>
  );
}

export function DetailPage({ def, id }: { def: ResourceDef; id: string }) {
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const refs = useRefNames(def.fields);

  const query = useQuery({
    queryKey: [def.path, "one", id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/${def.path}/${id}`),
    onSuccess: () => {
      setConfirming(false);
      qc.removeQueries({ queryKey: [def.path, "one", id] });
      qc.invalidateQueries();
      navigate(`/${def.path}`);
    },
    onError: (e) => {
      setConfirming(false);
      setActionError(errorText(e));
    },
  });

  const move = useMutation({
    mutationFn: (action: string) => api<Row>("POST", `/${def.path}/${id}/${action}`),
    onMutate: () => setActionError(null),
    onSuccess: (row) => {
      qc.setQueryData([def.path, "one", id], row);
      qc.invalidateQueries({ predicate: (q) => !(q.queryKey[0] === def.path && q.queryKey[1] === "one") });
    },
    onError: (e) => setActionError(errorText(e)),
  });

  if (query.isPending) return <Busy rows={6} />;
  if (query.isError)
    return (
      <Reveal>
        <PageHeader title={humanize(def.singular)} />
        <ErrorAlert testid={`${def.path}-alert`} message={errorText(query.error)} />
        <Button {...linkProps(`/${def.path}`)}>Back to {def.title.toLowerCase()}</Button>
      </Reveal>
    );

  const row = query.data;
  const items = [
    { label: "Id", value: String(row.id) },
    ...def.fields.map((f) => {
      const v = row[f.name];
      let value: React.ReactNode = formatValue(f, v, f.ref ? refs[f.ref] : undefined);
      if (f.markdown && typeof v === "string") value = <Markdown source={v} />;
      return { label: labelOf(f), value };
    }),
  ];
  const isProposal = def.path === "proposals";

  return (
    <Reveal>
      <PageHeader
        title={displayOf(def, row)}
        intro={`${humanize(def.singular)} details`}
        actions={
          <>
            <Button variant="outlined" data-testid={`${def.path}-edit`} {...linkProps(`/${def.path}/${id}/edit`)}>
              Edit
            </Button>
            <Button
              variant="outlined"
              color="error"
              data-testid={`${def.path}-delete`}
              onClick={() => {
                setActionError(null);
                setConfirming(true);
              }}
            >
              Delete
            </Button>
          </>
        }
      />
      <ErrorAlert testid={`${def.path}-alert`} message={actionError} />
      {isProposal && (
        <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
          <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1, alignItems: "center" }}>
            <Chip label={String(row.status)} color={STATUS_COLOR[String(row.status)] ?? "default"} sx={{ mr: 1 }} />
            {PROPOSAL_MOVES.map((action) => (
              <Button
                key={action}
                size="small"
                variant={action === "fund" ? "contained" : "outlined"}
                color={action === "decline" || action === "withdraw" ? "warning" : "primary"}
                data-testid={`${def.path}-action-${action}`}
                disabled={move.isPending}
                onClick={() => move.mutate(action)}
              >
                {humanize(action)}
              </Button>
            ))}
          </Stack>
        </Paper>
      )}
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
        <DetailList testid={`${def.path}-detail`} items={items} />
      </Paper>
      {isProposal && <ProposalReviews proposalId={id} status={String(row.status)} />}
      <ConfirmDialog
        open={confirming}
        title={`Delete this ${def.singular}?`}
        message={`"${displayOf(def, row)}" will be removed. This cannot be undone.`}
        confirmTestid={`${def.path}-confirm-delete`}
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </Reveal>
  );
}
