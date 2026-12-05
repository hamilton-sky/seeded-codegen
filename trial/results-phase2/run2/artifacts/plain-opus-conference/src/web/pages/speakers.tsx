import { useMutation } from "@tanstack/react-query";
import { Button, Link as MuiLink, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { api, errorMessage, invalidateAll, queryClient } from "../api.ts";
import { Busy, ButtonLink, Clamp, ConfirmDelete, DetailList, ErrorAlert, FormCard, Page, SelectInput, TextInput, TextLink } from "../components.tsx";
import { Markdown } from "../markdown.tsx";
import { useSessionPage, useSpeaker, useSpeakerSessions, useSpeakers } from "../hooks.ts";
import { navigate } from "../router.tsx";
import { fieldErrors } from "../../shared/common.ts";
import { speakerCreateSchema, type Speaker } from "../../shared/speakers.ts";
import type { Session } from "../../shared/sessions.ts";
import { SessionTable } from "./sessions.tsx";

const MotionRow = motion.create(TableRow);

function Website({ url }: { url: string | null }) {
  if (!url) return null;
  return (
    <MuiLink href={url} target="_blank" rel="noreferrer noopener">
      {url}
    </MuiLink>
  );
}

export function SpeakerList() {
  const speakers = useSpeakers();
  return (
    <Page title="Speakers" actions={<ButtonLink to="/speakers/new" testId="speakers-new">New</ButtonLink>}>
      {speakers.isPending ? (
        <Busy />
      ) : speakers.isError ? (
        <ErrorAlert testId="speakers-alert" message={errorMessage(speakers.error)} />
      ) : speakers.data.length === 0 ? (
        <Paper variant="outlined" data-testid="speakers-empty" sx={{ p: 4, textAlign: "center" }}>
          <Typography gutterBottom>No speakers yet.</Typography>
          <ButtonLink to="/speakers/new" variant="outlined">Add the first speaker</ButtonLink>
        </Paper>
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
              {speakers.data.map((s, i) => (
                <MotionRow
                  key={s.id}
                  data-testid={`speakers-row-${s.id}`}
                  hover
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: Math.min(i * 0.02, 0.3) }}
                >
                  <TableCell>
                    <TextLink to={`/speakers/${s.id}`}>{s.fullName}</TextLink>
                  </TableCell>
                  <TableCell>{s.email}</TableCell>
                  <TableCell>
                    <Clamp text={s.bio} />
                  </TableCell>
                  <TableCell>
                    <Website url={s.website} />
                  </TableCell>
                  <TableCell align="right">{s.sessionCount}</TableCell>
                </MotionRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Page>
  );
}

/** Which session is picked in the "add to a session" control, per speaker page. */
const usePick = create<{ pick: Record<string, string>; setPick: (speakerId: string, sessionId: string) => void }>((set) => ({
  pick: {},
  setPick: (speakerId, sessionId) => set((s) => ({ pick: { ...s.pick, [speakerId]: sessionId } })),
}));

export function SpeakerDetail({ id }: { id: string }) {
  const speaker = useSpeaker(id);
  const theirs = useSpeakerSessions(id);
  const all = useSessionPage("limit=1000");
  const [alert, setAlert] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const { pick, setPick } = usePick();
  const picked = pick[id] ?? "";

  const link = useMutation({
    mutationFn: ({ sessionId, add }: { sessionId: string; add: boolean }) =>
      api<Session>(add ? "PUT" : "DELETE", `/sessions/${encodeURIComponent(sessionId)}/speakers/${encodeURIComponent(id)}`),
    onMutate: async ({ sessionId, add }) => {
      setAlert(null);
      const key = ["sessions", "of-speaker", id];
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<Session[]>(key);
      if (previous && !add) queryClient.setQueryData(key, previous.filter((s) => s.id !== sessionId));
      return { previous };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(["sessions", "of-speaker", id], ctx.previous);
      setAlert(errorMessage(e));
    },
    onSuccess: (s) => {
      queryClient.setQueryData(["sessions", s.id], s);
      setPick(id, "");
    },
    onSettled: () => void invalidateAll(),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/speakers/${encodeURIComponent(id)}`),
    onSuccess: async () => {
      setConfirming(false);
      queryClient.removeQueries({ queryKey: ["speakers", id] });
      navigate("/speakers");
      await invalidateAll();
    },
    onError: (e) => {
      setConfirming(false);
      setAlert(errorMessage(e));
    },
  });

  if (speaker.isPending) return <Page title="Speaker"><Busy /></Page>;
  if (speaker.isError) return <Page title="Speaker"><ErrorAlert testId="speakers-alert" message={errorMessage(speaker.error)} /></Page>;
  const s = speaker.data;
  const mine = theirs.data ?? [];
  const candidates = (all.data?.items ?? []).filter((x) => x.status !== "cancelled" && !x.speakerIds.includes(id));

  return (
    <Page
      title={s.fullName}
      actions={
        <>
          <ButtonLink to={`/speakers/${s.id}/edit`} testId="speakers-edit">Edit</ButtonLink>
          <Button color="error" variant="outlined" data-testid="speakers-delete" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        </>
      }
    >
      <ErrorAlert testId="speakers-alert" message={alert} />
      <DetailList
        testId="speakers-detail"
        items={[
          ["Id", s.id],
          ["Full name", s.fullName],
          ["Email", s.email],
          ["Bio", <Markdown source={s.bio} />],
          ["Website", <Website url={s.website} />],
          ["Session count", String(s.sessionCount)],
        ]}
      />
      <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
        Sessions
      </Typography>
      {theirs.isPending ? null : theirs.isError ? (
        <Typography color="error">{errorMessage(theirs.error)}</Typography>
      ) : mine.length === 0 ? (
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          Not in any session yet.
        </Typography>
      ) : (
        <SessionTable
          sessions={mine}
          hide="speakerIds"
          rowAction={(x) => (
            <Button
              size="small"
              color="error"
              disabled={link.isPending || x.status === "cancelled"}
              onClick={() => link.mutate({ sessionId: x.id, add: false })}
            >
              Remove
            </Button>
          )}
        />
      )}
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mt: 2, maxWidth: 640, alignItems: { sm: "flex-start" } }}>
        <SelectInput
          path="speaker-session"
          field="add"
          label="Add to a session"
          value={picked}
          onChange={(v) => setPick(id, v)}
          options={candidates.map((x) => ({ value: x.id, label: `${x.title} (${x.startsAt})` }))}
        />
        <Button variant="outlined" disabled={!picked || link.isPending} onClick={() => link.mutate({ sessionId: picked, add: true })} sx={{ height: 56, flexShrink: 0 }}>
          Add to session
        </Button>
      </Stack>
      <ConfirmDelete path="speakers" open={confirming} what={`speaker "${s.fullName}"`} busy={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setConfirming(false)} />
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
  const editing = id !== undefined;
  const speaker = useSpeaker(id ?? "");
  const [draft, setDraft] = useState<SpeakerDraft | null>(editing ? null : { fullName: "", email: "", bio: "", website: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (editing && speaker.data && !draft) {
      const s = speaker.data;
      setDraft({ fullName: s.fullName, email: s.email, bio: s.bio ?? "", website: s.website ?? "" });
    }
  }, [editing, speaker.data, draft]);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      editing ? api<Speaker>("PATCH", `/speakers/${encodeURIComponent(id)}`, body) : api<Speaker>("POST", "/speakers", body),
    onSuccess: async (saved) => {
      queryClient.setQueryData(["speakers", saved.id], saved);
      navigate(`/speakers/${saved.id}`);
      await invalidateAll();
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const title = editing ? "Edit speaker" : "New speaker";
  if (editing && speaker.isError) return <Page title={title}><ErrorAlert testId="speakers-alert" message={errorMessage(speaker.error)} /></Page>;
  if (!draft) return <Page title={title}><Busy /></Page>;

  const submit = () => {
    setFormError(null);
    const parsed = speakerCreateSchema.safeParse(draft);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate({ ...parsed.data, bio: parsed.data.bio ?? null, website: parsed.data.website ?? null });
  };
  const field = (key: keyof SpeakerDraft) => (value: string) => setDraft({ ...draft, [key]: value });

  return (
    <Page title={title}>
      <FormCard path="speakers" onSubmit={submit} formError={formError} submitLabel={editing ? "Save" : "Create"} busy={save.isPending} cancelTo={editing ? `/speakers/${id}` : "/speakers"}>
        <TextInput path="speakers" field="fullName" value={draft.fullName} error={errors.fullName} onChange={field("fullName")} />
        <TextInput path="speakers" field="email" type="email" value={draft.email} error={errors.email} onChange={field("email")} />
        <TextInput path="speakers" field="bio" multiline value={draft.bio} error={errors.bio} onChange={field("bio")} hint="Optional. Markdown, up to 3000 characters." />
        <TextInput path="speakers" field="website" value={draft.website} error={errors.website} onChange={field("website")} placeholder="https://" hint="Optional. Starts with http:// or https://" />
      </FormCard>
    </Page>
  );
}
