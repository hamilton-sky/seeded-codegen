import { useState, type FormEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, Button, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import { speakerCreate } from "../../shared/speakers.ts";
import { api } from "../api.ts";
import {
  Busy,
  ConfirmDialog,
  DetailList,
  ErrorAlert,
  LinkCell,
  Markdown,
  Pager,
  PageShell,
  Stack,
  TextInput,
  fieldErrorsOf,
} from "../components.tsx";
import { ALL, itemOptions, listOptions, speakerSessionsOptions, type Session, type Speaker } from "../queries.ts";
import { useSpeakerSessionPick } from "../stores.ts";

const PAGE_SIZE = 20;

export function SpeakersList() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const page = Math.max(1, Number(params.get("page") ?? "1") || 1);
  const query = useQuery(listOptions<Speaker>("speakers", `limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`));

  return (
    <PageShell
      title="Speakers"
      actions={
        <Button variant="contained" data-testid="speakers-new" onClick={() => navigate("/speakers/new")}>
          New
        </Button>
      }
    >
      {query.isPending ? (
        <Box aria-busy="true">
          <Busy />
        </Box>
      ) : query.isError ? (
        <ErrorAlert testid="speakers-alert" message={query.error.message} />
      ) : query.data.items.length === 0 ? (
        <Typography data-testid="speakers-empty" color="text.secondary">
          No speakers yet.
        </Typography>
      ) : (
        <>
          <TableContainer component={Paper} variant="outlined">
            <Table data-testid="speakers-table">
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
                {query.data.items.map((s) => (
                  <TableRow key={s.id} data-testid={`speakers-row-${s.id}`}>
                    <TableCell>
                      <LinkCell to={`/speakers/${s.id}`}>{s.fullName}</LinkCell>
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
          <Pager testid="speakers-pagination" total={query.data.total} pageSize={PAGE_SIZE} />
        </>
      )}
    </PageShell>
  );
}

/** The form for a new speaker (no `speaker`) or for changing one. */
function SpeakerForm({ speaker }: { speaker?: Speaker }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [values, setValues] = useState({
    fullName: speaker?.fullName ?? "",
    email: speaker?.email ?? "",
    bio: speaker?.bio ?? "",
    website: speaker?.website ?? "",
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (payload: unknown) =>
      speaker
        ? api<Speaker>("PATCH", `/speakers/${speaker.id}`, payload)
        : api<Speaker>("POST", "/speakers", payload),
    onSuccess: (saved) => {
      void qc.invalidateQueries();
      navigate(`/speakers/${saved.id}`);
    },
    onError: (err) => setFormError(err.message),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const payload = {
      fullName: values.fullName,
      email: values.email,
      bio: values.bio || null,
      website: values.website || null,
    };
    const parsed = speakerCreate.safeParse(payload);
    if (!parsed.success) {
      const errors = fieldErrorsOf(parsed.error);
      setFieldErrors(errors.fields);
      setFormError(errors.form);
      return;
    }
    setFieldErrors({});
    setFormError(null);
    save.mutate(parsed.data);
  };

  const set = (key: keyof typeof values) => (v: string) => setValues((s) => ({ ...s, [key]: v }));

  return (
    <Box component="form" noValidate onSubmit={submit} sx={{ maxWidth: 720 }}>
      <Stack spacing={2}>
        {formError && <ErrorAlert testid="speakers-form-error" message={formError} />}
        <TextInput testid="speakers-field-fullName" label="Full name" value={values.fullName} onChange={set("fullName")} error={fieldErrors.fullName} />
        <TextInput testid="speakers-field-email" label="Email" type="email" value={values.email} onChange={set("email")} error={fieldErrors.email} />
        <TextInput testid="speakers-field-bio" label="Bio" value={values.bio} onChange={set("bio")} error={fieldErrors.bio} hint="Markdown. Up to 3000 characters." />
        <TextInput testid="speakers-field-website" label="Website" value={values.website} onChange={set("website")} error={fieldErrors.website} hint="Starts with http:// or https://" />
        <Stack direction="row" spacing={1}>
          <Button type="submit" variant="contained" data-testid="speakers-submit" disabled={save.isPending}>
            {speaker ? "Save" : "Create"}
          </Button>
          <Button onClick={() => navigate(speaker ? `/speakers/${speaker.id}` : "/speakers")}>Cancel</Button>
        </Stack>
      </Stack>
    </Box>
  );
}

export function SpeakerNew() {
  return (
    <PageShell title="New speaker">
      <SpeakerForm />
    </PageShell>
  );
}

export function SpeakerEdit() {
  const { id = "" } = useParams();
  const query = useQuery(itemOptions<Speaker>("speakers", id));
  return (
    <PageShell title="Edit speaker">
      {query.isPending ? (
        <Box aria-busy="true"><Busy /></Box>
      ) : query.isError ? (
        <ErrorAlert testid="speakers-alert" message={query.error.message} />
      ) : (
        <SpeakerForm key={query.data.id} speaker={query.data} />
      )}
    </PageShell>
  );
}

export function SpeakerDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const speaker = useQuery(itemOptions<Speaker>("speakers", id));
  const sessions = useQuery(speakerSessionsOptions(id));
  const allSessions = useQuery(listOptions<Session>("sessions", ALL));
  const pick = useSpeakerSessionPick();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/speakers/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries();
      navigate("/speakers");
    },
    onError: (err) => {
      setConfirmOpen(false);
      setActionError(err.message);
    },
  });

  const addToSession = useMutation({
    mutationFn: (sessionId: string) => api<Session>("PUT", `/sessions/${sessionId}/speakers/${id}`),
    onSuccess: () => {
      setActionError(null);
      pick.setSessionId("");
      void qc.invalidateQueries();
    },
    onError: (err) => setActionError(err.message),
  });

  const removeFromSession = useMutation({
    mutationFn: (sessionId: string) => api<Session>("DELETE", `/sessions/${sessionId}/speakers/${id}`),
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries();
    },
    onError: (err) => setActionError(err.message),
  });

  const sessionsNotYetIn = (allSessions.data?.items ?? []).filter(
    (s) => !s.speakerIds.includes(id) && s.status !== "cancelled",
  );
  const shownError = actionError ?? (speaker.isError ? speaker.error.message : null);

  return (
    <PageShell
      title="Speaker"
      actions={
        speaker.data && (
          <>
            <Button data-testid="speakers-edit" variant="outlined" onClick={() => navigate(`/speakers/${id}/edit`)}>
              Edit
            </Button>
            <Button data-testid="speakers-delete" color="error" variant="outlined" onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </>
        )
      }
    >
      {shownError && <ErrorAlert testid="speakers-alert" message={shownError} />}
      {speaker.isPending ? (
        <Box aria-busy="true"><Busy /></Box>
      ) : speaker.isError ? null : (
        <>
          <DetailList
            testid="speakers-detail"
            rows={[
              { label: "Id", value: speaker.data.id },
              { label: "Full name", value: speaker.data.fullName },
              { label: "Email", value: speaker.data.email },
              { label: "Bio", value: <Markdown text={speaker.data.bio} /> },
              { label: "Website", value: speaker.data.website ?? "" },
              { label: "Session count", value: speaker.data.sessionCount },
            ]}
          />

          <Typography variant="h6" component="h2" sx={{ mt: 4, mb: 1 }}>
            Sessions
          </Typography>
          {sessions.isError ? null : (
            <TableContainer component={Paper} variant="outlined">
              <Table data-testid="speakers-sessions-table" size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Title</TableCell>
                    <TableCell>Starts at</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(sessions.data?.items ?? []).map((s) => (
                    <TableRow key={s.id} data-testid={`speakers-session-row-${s.id}`}>
                      <TableCell>
                        <LinkCell to={`/sessions/${s.id}`}>{s.title}</LinkCell>
                      </TableCell>
                      <TableCell>{s.startsAt}</TableCell>
                      <TableCell>{s.status}</TableCell>
                      <TableCell align="right">
                        <Button
                          size="small"
                          color="error"
                          data-testid={`speakers-remove-session-${s.id}`}
                          disabled={removeFromSession.isPending}
                          onClick={() => removeFromSession.mutate(s.id)}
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

          <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }} mt={2}>
            <select
              data-testid="speakers-add-session-select"
              aria-label="Session to add this speaker to"
              value={pick.sessionId}
              onChange={(e) => pick.setSessionId(e.target.value)}
              style={{ padding: 8, minWidth: 280, font: "inherit" }}
            >
              <option value="">Choose a session</option>
              {sessionsNotYetIn.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
            <Button
              data-testid="speakers-add-session-button"
              variant="contained"
              disabled={!pick.sessionId || addToSession.isPending}
              onClick={() => addToSession.mutate(pick.sessionId)}
            >
              Add to session
            </Button>
          </Stack>

          <ConfirmDialog
            open={confirmOpen}
            title="Delete this speaker?"
            onClose={() => setConfirmOpen(false)}
            onConfirm={() => remove.mutate()}
            confirmTestId="speakers-confirm-delete"
            pending={remove.isPending}
          />
        </>
      )}
    </PageShell>
  );
}
