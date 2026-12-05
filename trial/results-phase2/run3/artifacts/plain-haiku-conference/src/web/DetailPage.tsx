import { Box, Button, Paper, Stack, Typography } from "@mui/material";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Markdown from "react-markdown";
import { useRef, useEffect, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import { api } from "./api";
import type { Resource, Field } from "./config";
import { SpeakerSessions } from "./SpeakerSessions";
import { cellNode, ErrorAlert, Loading, Row, useRefLists } from "./lib";

function detailValue(field: Field, row: Row, lists: ReturnType<typeof useRefLists>): ReactNode {
  const v = row[field.name];
  if ((field.name === "bio" || field.name === "abstract") && v) {
    return (
      <Box sx={{ "& p": { mt: 0 } }}>
        <Markdown>{v}</Markdown>
      </Box>
    );
  }
  return cellNode(field, row, lists);
}

function ConfirmDelete({
  open,
  testid,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  testid: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog ref={ref} onClose={onCancel} style={{ border: "none", background: "transparent", padding: 0 }}>
      <Paper sx={{ p: 3, minWidth: 300 }}>
        <Typography sx={{ mb: 2 }}>Delete this item? This cannot be undone.</Typography>
        <Stack direction="row" gap={1} justifyContent="flex-end">
          <Button onClick={onCancel}>Cancel</Button>
          <Button color="error" variant="contained" data-testid={testid} disabled={busy} onClick={onConfirm}>
            Delete
          </Button>
        </Stack>
      </Paper>
    </dialog>
  );
}

export function DetailPage({ res }: { res: Resource }) {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const lists = useRefLists();
  const [confirming, setConfirming] = useState(false);

  const query = useQuery({
    queryKey: [res.path, id],
    queryFn: () => api<Row>("GET", `/${res.path}/${id}`),
  });

  const remove = useMutation({
    mutationFn: () => api("DELETE", `/${res.path}/${id}`),
    onSuccess: async () => {
      await qc.invalidateQueries();
      navigate(`/${res.path}`);
    },
    onError: () => setConfirming(false),
  });

  const act = useMutation({
    mutationFn: (action: string) => api<Row>("POST", `/${res.path}/${id}/${action}`),
    onSuccess: (row) => {
      qc.setQueryData([res.path, id], row);
      void qc.invalidateQueries();
    },
  });

  if (query.isPending) return <Loading />;
  if (query.error) return <ErrorAlert testid={`${res.path}-alert`} error={query.error} />;
  const row = query.data;

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }} flexWrap="wrap" gap={1}>
        <Typography variant="h4" component="h1">
          {row.fullName ?? row.name ?? row.title}
        </Typography>
        <Stack direction="row" gap={1}>
          <Button variant="outlined" data-testid={`${res.path}-edit`} onClick={() => navigate(`/${res.path}/${id}/edit`)}>
            Edit
          </Button>
          <Button color="error" variant="outlined" data-testid={`${res.path}-delete`} onClick={() => setConfirming(true)}>
            Delete
          </Button>
        </Stack>
      </Stack>

      <ErrorAlert testid={`${res.path}-alert`} error={remove.error ?? act.error} />

      {query.data && (
        <Box
          component="dl"
          data-testid={`${res.path}-detail`}
          sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "max-content 1fr" }, gap: 1.5, columnGap: 3 }}
        >
          <Typography component="dt" color="text.secondary">
            Id
          </Typography>
          <Typography component="dd" sx={{ m: 0, wordBreak: "break-all" }}>
            {row.id}
          </Typography>
          {res.fields.map((f) => (
            <Box key={f.name} sx={{ display: "contents" }}>
              <Typography component="dt" color="text.secondary">
                {f.label}
              </Typography>
              <Typography component="dd" sx={{ m: 0 }}>
                {detailValue(f, row, lists)}
              </Typography>
            </Box>
          ))}
        </Box>
      )}

      {res.actions && (
        <Stack direction="row" gap={1} sx={{ mt: 3 }} flexWrap="wrap">
          {res.actions
            .filter((a) => a.show(row))
            .map((a) => (
              <Button
                key={a.name}
                variant="contained"
                data-testid={`${res.path}-action-${a.name}`}
                disabled={act.isPending}
                onClick={() => act.mutate(a.name)}
              >
                {a.label}
              </Button>
            ))}
        </Stack>
      )}

      {res.path === "speakers" && <SpeakerSessions speakerId={id} />}

      <ConfirmDelete
        open={confirming}
        testid={`${res.path}-confirm-delete`}
        busy={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => remove.mutate()}
      />
    </Box>
  );
}
