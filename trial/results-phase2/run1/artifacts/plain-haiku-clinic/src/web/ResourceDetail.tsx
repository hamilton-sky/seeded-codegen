import { Fragment, useRef, useState } from "react";
import { Link as RouterLink, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Box, Button, Paper, Skeleton, Stack, Typography } from "@mui/material";
import { api, messageOf, type Row } from "./api.ts";
import { cellText, labelOf } from "./format.ts";
import { useRefOptions } from "./hooks.ts";
import type { ResourceConfig } from "./resources.ts";

export function ResourceDetail({ config }: { config: ResourceConfig }) {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const refOptions = useRefOptions(config.refs);
  const dialog = useRef<HTMLDialogElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const rowKey = ["row", config.path, id];

  const row = useQuery({
    queryKey: rowKey,
    queryFn: () => api<Row>(`/${config.path}/${id}`),
  });

  const action = useMutation({
    mutationFn: (name: string) => api<Row>(`/${config.path}/${id}/${name}`, { method: "POST" }),
    onSuccess: (updated) => {
      setNotice(null);
      queryClient.setQueryData(rowKey, updated);
      void queryClient.invalidateQueries({ queryKey: ["list", config.path] });
    },
    onError: (error) => setNotice(messageOf(error)),
  });

  const remove = useMutation({
    mutationFn: () => api<void>(`/${config.path}/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["list", config.path] });
      navigate(`/${config.path}`);
    },
    onError: (error) => {
      dialog.current?.close();
      setNotice(messageOf(error));
    },
  });

  if (row.isPending) {
    return (
      <Box aria-busy="true">
        <Skeleton variant="rounded" height={220} />
      </Box>
    );
  }

  const data = row.data;
  const message = notice ?? (row.error ? messageOf(row.error) : null);
  const heading = (data?.fullName as string | undefined) ?? labelOf({}, config.singular);

  const pairs: [string, string][] = [
    ["Id", id],
    ...(data ? config.detail.map((name): [string, string] => [labelOf(config.refs, name), cellText(name, data[name], refOptions)]) : []),
  ];

  return (
    <Stack spacing={2.5}>
      <Typography variant="h4" component="h1">
        {heading}
      </Typography>

      {message && (
        <Alert severity="error" data-testid={`${config.path}-alert`}>
          {message}
        </Alert>
      )}

      {data && (
        <>
          <Paper sx={{ p: 3 }}>
            <Box
              component="dl"
              data-testid={`${config.path}-detail`}
              sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "180px 1fr" }, gap: 1.5, m: 0 }}
            >
              {pairs.map(([label, value]) => (
                <Fragment key={label}>
                  <Box component="dt" sx={{ fontWeight: 600, color: "text.secondary" }}>
                    {label}
                  </Box>
                  <Box component="dd" sx={{ m: 0, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                    {value}
                  </Box>
                </Fragment>
              ))}
            </Box>
          </Paper>

          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {config.fields.length > 0 && (
              <Button variant="contained" component={RouterLink} to={`/${config.path}/${id}/edit`} data-testid={`${config.path}-edit`}>
                Edit
              </Button>
            )}
            {config.canDelete && (
              <Button color="error" data-testid={`${config.path}-delete`} onClick={() => dialog.current?.showModal()}>
                Delete
              </Button>
            )}
          </Stack>

          {config.actions.length > 0 && (
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              {config.actions.map((a) => (
                <Button
                  key={a.name}
                  variant="outlined"
                  data-testid={`${config.path}-action-${a.name}`}
                  disabled={action.isPending}
                  onClick={() => action.mutate(a.name)}
                >
                  {a.label}
                </Button>
              ))}
            </Stack>
          )}
        </>
      )}

      <dialog ref={dialog} aria-labelledby="confirm-delete-title" style={{ padding: 0, border: "none", background: "transparent" }}>
        <Paper sx={{ p: 3, minWidth: 280 }}>
          <Typography id="confirm-delete-title" sx={{ mb: 2 }}>
            Delete this {config.singular}?
          </Typography>
          <Stack direction="row" spacing={1}>
            <Button onClick={() => dialog.current?.close()}>Cancel</Button>
            <Button
              color="error"
              variant="contained"
              data-testid={`${config.path}-confirm-delete`}
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Delete
            </Button>
          </Stack>
        </Paper>
      </dialog>
    </Stack>
  );
}
