import { Box, Button, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from "@mui/material";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { Link } from "react-router";
import { api } from "./api";
import { cellNode, ErrorAlert, Loading, Row, useRefLists } from "./lib";
import { SESSIONS } from "./config";

const usePick = create<{ pick: string; setPick: (id: string) => void }>((set) => ({
  pick: "",
  setPick: (pick) => set({ pick }),
}));

/** On a speaker's page: the sessions they are in, with add and remove. */
export function SpeakerSessions({ speakerId }: { speakerId: string }) {
  const qc = useQueryClient();
  const lists = useRefLists();
  const pick = usePick((s) => s.pick);
  const setPick = usePick((s) => s.setPick);

  const mine = useQuery({
    queryKey: ["speakers", speakerId, "sessions"],
    queryFn: () => api<Row[]>("GET", `/speakers/${speakerId}/sessions`),
  });
  const all = useQuery({
    queryKey: ["sessions", "picker"],
    queryFn: () => api<{ items: Row[] }>("GET", "/sessions?limit=200"),
  });

  const change = useMutation({
    mutationFn: ({ sessionId, add }: { sessionId: string; add: boolean }) =>
      add
        ? api("PUT", `/sessions/${sessionId}/speakers/${speakerId}`)
        : api("DELETE", `/sessions/${sessionId}/speakers/${speakerId}`),
    onSuccess: () => qc.invalidateQueries(),
  });

  const mineIds = new Set((mine.data ?? []).map((s) => s.id));
  const candidates = (all.data?.items ?? []).filter((s) => !mineIds.has(s.id) && s.status !== "cancelled");

  return (
    <Box sx={{ mt: 4 }}>
      <Typography variant="h5" component="h2" sx={{ mb: 1 }}>
        Sessions
      </Typography>
      <ErrorAlert testid="speakers-sessions-alert" error={change.error} />

      {mine.isPending && <Loading />}
      <ErrorAlert testid="speakers-sessions-load-alert" error={mine.error} />

      {mine.isSuccess && mine.data.length === 0 && (
        <Typography data-testid="sessions-empty" color="text.secondary" sx={{ py: 1 }}>
          Not in any session yet.
        </Typography>
      )}

      {mine.isSuccess && mine.data.length > 0 && (
        <Table data-testid="sessions-table" size="small">
          <TableHead>
            <TableRow>
              <TableCell>Title</TableCell>
              <TableCell>Room</TableCell>
              <TableCell>Starts at</TableCell>
              <TableCell>Ends at</TableCell>
              <TableCell>Status</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {mine.data.map((s) => (
              <TableRow key={s.id} data-testid={`sessions-row-${s.id}`} hover>
                <TableCell>
                  <Link to={`/sessions/${s.id}`}>{s.title}</Link>
                </TableCell>
                <TableCell>{cellNode(SESSIONS.fields[2], s, lists)}</TableCell>
                <TableCell>{s.startsAt}</TableCell>
                <TableCell>{s.endsAt}</TableCell>
                <TableCell>{s.status}</TableCell>
                <TableCell>
                  <Button
                    size="small"
                    color="error"
                    data-testid={`speakers-remove-session-${s.id}`}
                    disabled={change.isPending}
                    onClick={() => change.mutate({ sessionId: s.id, add: false })}
                  >
                    Remove
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Stack direction="row" gap={1} alignItems="center" sx={{ mt: 2 }}>
        <TextField
          id="speakers-add-session-select"
          select
          label="Session"
          size="small"
          value={pick}
          onChange={(e) => setPick(e.target.value)}
          SelectProps={{ native: true }}
          sx={{ minWidth: 280 }}
          inputProps={{ "data-testid": "speakers-add-session-select" }}
        >
          <option value="" />
          {candidates.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </TextField>
        <Button
          variant="outlined"
          data-testid="speakers-add-session"
          disabled={!pick || change.isPending}
          onClick={() => {
            change.mutate({ sessionId: pick, add: true });
            setPick("");
          }}
        >
          Add to session
        </Button>
      </Stack>
    </Box>
  );
}
