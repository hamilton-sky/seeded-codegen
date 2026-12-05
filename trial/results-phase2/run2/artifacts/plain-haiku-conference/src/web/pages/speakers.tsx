import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link as RouterLink, useNavigate, useParams } from "react-router";
import {
  Box,
  Button,
  Link,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import ReactMarkdown from "react-markdown";
import { api } from "../api.ts";
import { allSessionsQuery, roomsQuery, speakersQuery } from "../queries.ts";
import { invalidateAll } from "../queryClient.ts";
import { speakerCreateSchema } from "../../shared/speakers.ts";
import type { Page, Session, Speaker } from "../../shared/types.ts";
import {
  AlertBox,
  Busy,
  ConfirmDialog,
  DetailList,
  EmptyState,
  Field,
  PageFrame,
  SelectInput,
  TextInput,
  errorsFrom,
  messageOf,
} from "../ui.tsx";

export function SpeakersList() {
  const query = useQuery(speakersQuery);
  const rows = query.data?.items ?? [];
  return (
    <PageFrame
      title="Speakers"
      actions={
        <Button variant="contained" component={RouterLink} to="/speakers/new" data-testid="speakers-new">
          New
        </Button>
      }
    >
      {query.isPending ? <Busy /> : null}
      <AlertBox testId="speakers-alert" error={query.error} />
      {!query.isPending && !query.error ? (
        rows.length === 0 ? (
          <EmptyState testId="speakers-empty">No speakers yet.</EmptyState>
        ) : (
          <TableContainer>
            <Table data-testid="speakers-table" size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Full name</TableCell>
                  <TableCell>Email</TableCell>
                  <TableCell>Bio</TableCell>
                  <TableCell>Website</TableCell>
                  <TableCell>Session count</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((s) => (
                  <TableRow key={s.id} data-testid={`speakers-row-${s.id}`}>
                    <TableCell>
                      <Link component={RouterLink} to={`/speakers/${s.id}`}>
                        {s.fullName}
                      </Link>
                    </TableCell>
                    <TableCell>{s.email}</TableCell>
                    <TableCell sx={{ maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {s.bio ?? ""}
                    </TableCell>
                    <TableCell>{s.website ?? ""}</TableCell>
                    <TableCell>{s.sessionCount}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )
      ) : null}
    </PageFrame>
  );
}

export function SpeakerDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [pick, setPick] = useState("");

  const speaker = useQuery({
    queryKey: ["speakers", "item", id],
    queryFn: () => api<Speaker>("GET", `/speakers/${id}`),
  });
  const sessions = useQuery({
    queryKey: ["speakers", "item", id, "sessions"],
    queryFn: () => api<Page<Session>>("GET", `/speakers/${id}/sessions`),
  });
  const allSessions = useQuery(allSessionsQuery);
  const rooms = useQuery(roomsQuery);

  const link = useMutation({
    mutationFn: (sessionId: string) => api<Session>("PUT", `/sessions/${sessionId}/speakers/${id}`),
    onSuccess: () => {
      setPick("");
      invalidateAll();
    },
  });
  const unlink = useMutation({
    mutationFn: (sessionId: string) => api<Session>("DELETE", `/sessions/${sessionId}/speakers/${id}`),
    onSuccess: () => invalidateAll(),
  });
  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/speakers/${id}`),
    onSuccess: () => {
      invalidateAll();
      navigate("/speakers");
    },
    onError: () => setConfirming(false),
  });

  if (speaker.isPending) {
    return (
      <PageFrame title="Speaker">
        <Busy />
      </PageFrame>
    );
  }
  if (speaker.error || !speaker.data) {
    return (
      <PageFrame title="Speaker">
        <AlertBox testId="speakers-alert" error={speaker.error ?? new Error("Speaker not found")} />
      </PageFrame>
    );
  }

  const s = speaker.data;
  const error = link.error ?? unlink.error ?? remove.error;
  const roomName = new Map((rooms.data?.items ?? []).map((r) => [r.id, r.name] as const));
  const sessionRows = sessions.data?.items ?? [];
  const candidates = (allSessions.data?.items ?? []).filter(
    (x) => x.status !== "cancelled" && !x.speakerIds.includes(id),
  );

  return (
    <PageFrame
      title={s.fullName}
      actions={
        <>
          <Button variant="outlined" component={RouterLink} to={`/speakers/${id}/edit`} data-testid="speakers-edit">
            Edit
          </Button>
          <Button variant="outlined" color="error" data-testid="speakers-delete" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        </>
      }
    >
      <AlertBox testId="speakers-alert" error={error} />
      <DetailList
        testId="speakers-detail"
        rows={[
          ["Id", s.id],
          ["Full name", s.fullName],
          ["Email", s.email],
          ["Bio", s.bio ? <ReactMarkdown>{s.bio}</ReactMarkdown> : null],
          [
            "Website",
            s.website ? (
              <Link href={s.website} target="_blank" rel="noreferrer">
                {s.website}
              </Link>
            ) : null,
          ],
          ["Session count", String(s.sessionCount)],
        ]}
      />

      <Typography variant="h6" component="h2" sx={{ mt: 4, mb: 1 }}>
        Sessions
      </Typography>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mb: 2 }}>
        <Box sx={{ flexGrow: 1 }}>
          <SelectInput id="speakers-add-session-select" label="Add to a session" value={pick} onChange={setPick}>
            <option value="">Choose a session</option>
            {candidates.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title}
              </option>
            ))}
          </SelectInput>
        </Box>
        <Button
          variant="contained"
          data-testid="speakers-add-session"
          disabled={pick === "" || link.isPending}
          onClick={() => link.mutate(pick)}
          sx={{ alignSelf: { sm: "flex-end" } }}
        >
          Add to session
        </Button>
      </Stack>

      {sessionRows.length === 0 ? (
        <Typography color="text.secondary">This speaker has no sessions yet.</Typography>
      ) : (
        <TableContainer>
          <Table data-testid="sessions-table" size="small">
            <TableHead>
              <TableRow>
                <TableCell>Title</TableCell>
                <TableCell>Starts at</TableCell>
                <TableCell>Ends at</TableCell>
                <TableCell>Room</TableCell>
                <TableCell>Level</TableCell>
                <TableCell>Tracks</TableCell>
                <TableCell>Status</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {sessionRows.map((x) => (
                <TableRow key={x.id} data-testid={`sessions-row-${x.id}`}>
                  <TableCell>
                    <Link component={RouterLink} to={`/sessions/${x.id}`}>
                      {x.title}
                    </Link>
                  </TableCell>
                  <TableCell>{x.startsAt}</TableCell>
                  <TableCell>{x.endsAt}</TableCell>
                  <TableCell>{roomName.get(x.roomId) ?? ""}</TableCell>
                  <TableCell>{x.level}</TableCell>
                  <TableCell>{x.tracks.join(", ")}</TableCell>
                  <TableCell>{x.status}</TableCell>
                  <TableCell>
                    <Button
                      size="small"
                      data-testid={`speakers-remove-session-${x.id}`}
                      disabled={unlink.isPending}
                      onClick={() => unlink.mutate(x.id)}
                    >
                      Remove
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <ConfirmDialog
        open={confirming}
        title="Delete this speaker?"
        message="They are taken off their sessions. Refused if that would leave a session with no speaker."
        testId="speakers-confirm-delete"
        busy={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => remove.mutate()}
      />
    </PageFrame>
  );
}

interface SpeakerValues {
  fullName: string;
  email: string;
  bio: string;
  website: string;
}

function SpeakerFormView({ mode, initial }: { mode: "new" | "edit"; initial?: Speaker }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [values, setValues] = useState<SpeakerValues>(() => ({
    fullName: initial?.fullName ?? "",
    email: initial?.email ?? "",
    bio: initial?.bio ?? "",
    website: initial?.website ?? "",
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      mode === "new"
        ? api<Speaker>("POST", "/speakers", body)
        : api<Speaker>("PATCH", `/speakers/${initial?.id ?? ""}`, body),
    onSuccess: (row) => {
      qc.setQueryData(["speakers", "item", row.id], row);
      invalidateAll();
      navigate(`/speakers/${row.id}`);
    },
    onError: (e) => setFormError(messageOf(e)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const parsed = speakerCreateSchema.safeParse({
      fullName: values.fullName,
      email: values.email,
      bio: values.bio.trim() === "" ? null : values.bio,
      website: values.website.trim() === "" ? null : values.website.trim(),
    });
    if (!parsed.success) {
      setErrors(errorsFrom(parsed.error.issues));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  const topError = formError ?? errors[""] ?? null;
  const set = (patch: Partial<SpeakerValues>) => setValues((v) => ({ ...v, ...patch }));

  return (
    <PageFrame title={mode === "new" ? "New speaker" : `Edit ${initial?.fullName ?? ""}`}>
      <Box component="form" onSubmit={submit} noValidate>
        <Stack spacing={2} sx={{ maxWidth: 640 }}>
          {topError ? (
            <AlertBox testId="speakers-form-error" error={topError} />
          ) : null}
          <TextInput id="speakers-field-fullName" label="Full name" value={values.fullName} error={errors.fullName} onChange={(v) => set({ fullName: v })} />
          <TextInput id="speakers-field-email" label="Email" type="email" value={values.email} error={errors.email} onChange={(v) => set({ email: v })} />
          <TextInput id="speakers-field-bio" label="Bio" value={values.bio} error={errors.bio} onChange={(v) => set({ bio: v })} />
          <TextInput id="speakers-field-website" label="Website" value={values.website} error={errors.website} onChange={(v) => set({ website: v })} />
          {mode === "edit" && initial ? (
            <Field id="speakers-field-sessionCount" label="Session count">
              <Typography id="speakers-field-sessionCount" data-testid="speakers-field-sessionCount">
                {String(initial.sessionCount)}
              </Typography>
            </Field>
          ) : null}
          <Box>
            <Button type="submit" variant="contained" data-testid="speakers-submit" disabled={save.isPending}>
              {mode === "new" ? "Create" : "Save"}
            </Button>
          </Box>
        </Stack>
      </Box>
    </PageFrame>
  );
}

export function SpeakerNewPage() {
  return <SpeakerFormView mode="new" />;
}

export function SpeakerEditPage() {
  const { id = "" } = useParams();
  const speaker = useQuery({
    queryKey: ["speakers", "item", id],
    queryFn: () => api<Speaker>("GET", `/speakers/${id}`),
  });
  if (speaker.isPending) {
    return (
      <PageFrame title="Edit speaker">
        <Busy />
      </PageFrame>
    );
  }
  if (speaker.error || !speaker.data) {
    return (
      <PageFrame title="Edit speaker">
        <AlertBox testId="speakers-alert" error={speaker.error ?? new Error("Speaker not found")} />
      </PageFrame>
    );
  }
  return <SpeakerFormView mode="edit" initial={speaker.data} />;
}
