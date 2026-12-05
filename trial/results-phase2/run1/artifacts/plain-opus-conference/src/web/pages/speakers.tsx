import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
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
import { speakerCreateSchema, type Speaker } from "../../shared/speakers.ts";
import type { Session } from "../../shared/sessions.ts";
import { fieldErrors } from "../../shared/common.ts";
import { api, ApiError, q, queryClient, refreshAll } from "../api.ts";
import { Link, navigate } from "../router.tsx";
import { ChipList, ConfirmDialog, DetailList, ErrorAlert, FormField, FormShell, LinkButton, Loading, Page, StatusChip } from "../components.tsx";
import { useFormStore } from "../formStore.ts";
import { Markdown } from "../markdown.tsx";
import { EmptyState } from "./shared.tsx";
import { formatRange } from "./sessions.tsx";

const ellipsis = { maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

export function SpeakersList() {
  const speakers = useQuery(q.speakers());
  return (
    <Page
      title="Speakers"
      actions={
        <LinkButton to="/speakers/new" variant="contained" data-testid="speakers-new">
          New
        </LinkButton>
      }
    >
      {speakers.isPending ? (
        <Loading />
      ) : speakers.isError ? (
        <ErrorAlert testId="speakers-alert" error={speakers.error} />
      ) : speakers.data.length === 0 ? (
        <EmptyState testId="speakers-empty" message="No speakers yet. Add the first one to start building the programme." />
      ) : (
        <TableContainer component={Paper} variant="outlined" data-testid="speakers-table">
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Full name</TableCell>
                <TableCell>Email</TableCell>
                <TableCell>Bio</TableCell>
                <TableCell>Website</TableCell>
                <TableCell align="right">Session count</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {speakers.data.map((s) => (
                <TableRow key={s.id} data-testid={`speakers-row-${s.id}`} hover>
                  <TableCell>
                    <Link to={`/speakers/${s.id}`}>{s.fullName}</Link>
                  </TableCell>
                  <TableCell>{s.email}</TableCell>
                  <TableCell sx={ellipsis} title={s.bio ?? undefined}>
                    {s.bio ?? ""}
                  </TableCell>
                  <TableCell sx={ellipsis}>{s.website ?? ""}</TableCell>
                  <TableCell align="right">{s.sessionCount}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Page>
  );
}

function SpeakerSessions({ speaker, onError }: { speaker: Speaker; onError: (e: unknown) => void }) {
  const sessions = useQuery(q.speakerSessions(speaker.id));
  const rooms = useQuery(q.rooms());
  const all = useQuery(q.sessions("limit=1000"));
  const [pick, setPick] = useState("");
  const link = useMutation({
    mutationFn: ({ sessionId, add }: { sessionId: string; add: boolean }) =>
      api<Session>(add ? "PUT" : "DELETE", `/sessions/${sessionId}/speakers/${speaker.id}`),
    onMutate: () => onError(null),
    onSuccess: (s) => {
      queryClient.setQueryData(q.session(s.id).queryKey, s);
      setPick("");
    },
    onError,
    onSettled: () => refreshAll(),
  });

  if (sessions.isPending || rooms.isPending) return <Loading rows={2} />;
  if (sessions.isError) return <ErrorAlert testId="sessions-alert" error={sessions.error} />;
  const roomName = new Map((rooms.data ?? []).map((r) => [r.id, r.name]));
  const mine = new Set(sessions.data.map((s) => s.id));
  const candidates = (all.data?.items ?? []).filter((s) => !mine.has(s.id) && s.status !== "cancelled");

  return (
    <Box>
      <Typography variant="h5" component="h2" sx={{ mb: 2 }}>
        Sessions
      </Typography>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mb: 2, alignItems: { sm: "center" } }}>
        <TextField
          select
          size="small"
          id="speaker-add-session"
          label="Add to session"
          value={pick}
          onChange={(e) => setPick(e.target.value)}
          sx={{ minWidth: 320 }}
          slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
        >
          <option value=""></option>
          {candidates.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title} ({formatRange(s.startsAt, s.endsAt)})
            </option>
          ))}
        </TextField>
        <Button variant="outlined" disabled={!pick || link.isPending} onClick={() => link.mutate({ sessionId: pick, add: true })}>
          Add
        </Button>
      </Stack>
      {sessions.data.length === 0 ? (
        <EmptyState testId="sessions-empty" message="This speaker is not in any session yet." />
      ) : (
        <TableContainer component={Paper} variant="outlined" data-testid="sessions-table">
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Title</TableCell>
                <TableCell>Room</TableCell>
                <TableCell>Starts at</TableCell>
                <TableCell>Ends at</TableCell>
                <TableCell>Level</TableCell>
                <TableCell>Tracks</TableCell>
                <TableCell>Status</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {sessions.data.map((s) => (
                <TableRow key={s.id} data-testid={`sessions-row-${s.id}`} hover>
                  <TableCell>
                    <Link to={`/sessions/${s.id}`}>{s.title}</Link>
                  </TableCell>
                  <TableCell>{roomName.get(s.roomId) ?? s.roomId}</TableCell>
                  <TableCell>{s.startsAt}</TableCell>
                  <TableCell>{s.endsAt}</TableCell>
                  <TableCell>{s.level}</TableCell>
                  <TableCell>
                    <ChipList items={s.tracks} />
                  </TableCell>
                  <TableCell>
                    <StatusChip status={s.status} />
                  </TableCell>
                  <TableCell align="right">
                    <Button size="small" color="error" disabled={link.isPending} onClick={() => link.mutate({ sessionId: s.id, add: false })}>
                      Remove
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Box>
  );
}

export function SpeakerDetail({ id }: { id: string }) {
  const speaker = useQuery(q.speaker(id));
  const [confirm, setConfirm] = useState(false);
  const [linkError, setLinkError] = useState<unknown>(null);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/speakers/${id}`),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["speakers", id] });
      void refreshAll();
      navigate("/speakers");
    },
    onSettled: () => setConfirm(false),
  });
  if (speaker.isPending) return <Loading />;
  if (speaker.isError)
    return (
      <Page title="Speaker">
        <ErrorAlert testId="speakers-alert" error={speaker.error} />
      </Page>
    );
  const s = speaker.data;
  return (
    <Page
      title={s.fullName}
      actions={
        <>
          <LinkButton to={`/speakers/${id}/edit`} variant="contained" data-testid="speakers-edit">
            Edit
          </LinkButton>
          <Button variant="outlined" color="error" data-testid="speakers-delete" onClick={() => setConfirm(true)}>
            Delete
          </Button>
        </>
      }
    >
      <ErrorAlert testId="speakers-alert" error={del.error ?? linkError} />
      <DetailList
        testId="speakers-detail"
        items={[
          ["Id", s.id],
          ["Full name", s.fullName],
          ["Email", s.email],
          ["Bio", <Markdown text={s.bio} />],
          [
            "Website",
            s.website ? (
              <MuiLink href={s.website} target="_blank" rel="noopener noreferrer">
                {s.website}
              </MuiLink>
            ) : null,
          ],
          ["Session count", s.sessionCount],
        ]}
      />
      <SpeakerSessions speaker={s} onError={setLinkError} />
      <ConfirmDialog
        open={confirm}
        title="Delete this speaker?"
        message={`${s.fullName} will be taken off their sessions and removed. A speaker who is the last one on a session that isn't cancelled can't be removed.`}
        confirmTestId="speakers-confirm-delete"
        pending={del.isPending}
        onConfirm={() => del.mutate()}
        onClose={() => setConfirm(false)}
      />
    </Page>
  );
}

interface SpeakerDraft {
  fullName: string;
  email: string;
  bio: string;
  website: string;
}

export function SpeakerForm({ id }: { id?: string }) {
  const form = useFormStore<SpeakerDraft>({ fullName: "", email: "", bio: "", website: "" });
  const existing = useQuery({ ...q.speaker(id ?? ""), enabled: Boolean(id) });
  useEffect(() => {
    const d = existing.data;
    if (d && !form.loaded) form.load({ fullName: d.fullName, email: d.email, bio: d.bio ?? "", website: d.website ?? "" });
  }, [existing.data, form]);

  const save = useMutation({
    mutationFn: (body: unknown) => (id ? api<Speaker>("PATCH", `/speakers/${id}`, body) : api<Speaker>("POST", "/speakers", body)),
    onSuccess: (s) => {
      queryClient.setQueryData(q.speaker(s.id).queryKey, s);
      void refreshAll();
      navigate(`/speakers/${s.id}`);
    },
    onError: (e) => form.fail({}, e instanceof ApiError ? e.message : String(e)),
  });

  const submit = () => {
    const parsed = speakerCreateSchema.safeParse(form.values);
    if (!parsed.success) {
      form.fail(fieldErrors(parsed.error));
      return;
    }
    form.fail({});
    save.mutate({ ...parsed.data, bio: parsed.data.bio ?? null, website: parsed.data.website ?? null });
  };

  if (id && (existing.isPending || (existing.data && !form.loaded))) return <Loading />;
  if (id && existing.isError)
    return (
      <Page title="Edit speaker">
        <ErrorAlert testId="speakers-alert" error={existing.error} />
      </Page>
    );
  const v = form.values;
  return (
    <Page title={id ? "Edit speaker" : "New speaker"}>
      <FormShell
        path="speakers"
        onSubmit={submit}
        formError={form.formError}
        submitLabel={id ? "Save" : "Create"}
        pending={save.isPending}
        cancelTo={id ? `/speakers/${id}` : "/speakers"}
      >
        <FormField path="speakers" field="fullName" label="Full name" required value={v.fullName} onChange={(x) => form.set("fullName", x)} error={form.errors.fullName} />
        <FormField path="speakers" field="email" label="Email" type="email" required value={v.email} onChange={(x) => form.set("email", x)} error={form.errors.email} />
        <FormField
          path="speakers"
          field="bio"
          label="Bio"
          multiline
          value={v.bio}
          onChange={(x) => form.set("bio", x)}
          error={form.errors.bio}
          helper={`Markdown, up to 3000 characters (${v.bio.length}/3000)`}
        />
        <FormField
          path="speakers"
          field="website"
          label="Website"
          value={v.website}
          onChange={(x) => form.set("website", x)}
          error={form.errors.website}
          helper="Starts with http:// or https://"
        />
      </FormShell>
    </Page>
  );
}
