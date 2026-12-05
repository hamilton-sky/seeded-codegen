import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box,
  Button,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { LEVELS, TRACKS } from "../../shared/constants.ts";
import { sessionCreate } from "../../shared/sessions.ts";
import { api } from "../api.ts";
import {
  Busy,
  Chips,
  ConfirmDialog,
  DetailList,
  ErrorAlert,
  LinkCell,
  Markdown,
  MultiSelectInput,
  PageShell,
  Pager,
  SelectInput,
  Stack,
  TextInput,
  fieldErrorsOf,
} from "../components.tsx";
import { ALL, itemOptions, listOptions, type Page, type Room, type Session, type Speaker } from "../queries.ts";
import { emptySessionFilters, useSessionFilterDraft, type SessionFilters } from "../stores.ts";

const PAGE_SIZE = 20;

const LEVEL_OPTIONS = LEVELS.map((v) => ({ value: v, label: v }));
const TRACK_OPTIONS = TRACKS.map((v) => ({ value: v, label: v }));

/** The filters the URL holds, read into the form's draft shape. */
function filtersFromParams(p: URLSearchParams): SessionFilters {
  return {
    q: p.get("q") ?? "",
    roomId: p.get("roomId") ?? "",
    speakerIds: p.get("speakerIds") ?? "",
    tracks: p.getAll("tracks"),
    level: p.get("level") ?? "",
    status: p.get("status") ?? "",
    from: p.get("from") ?? "",
    to: p.get("to") ?? "",
  };
}

/** The draft as URL parameters (what Apply writes). */
function paramsFromFilters(d: SessionFilters): string {
  const p = new URLSearchParams();
  if (d.q.trim()) p.set("q", d.q.trim());
  if (d.roomId) p.set("roomId", d.roomId);
  if (d.speakerIds) p.set("speakerIds", d.speakerIds);
  for (const t of d.tracks) p.append("tracks", t);
  if (d.level) p.set("level", d.level);
  if (d.status) p.set("status", d.status);
  if (d.from.trim()) p.set("from", d.from.trim());
  if (d.to.trim()) p.set("to", d.to.trim());
  return p.toString();
}

/** The URL parameters as the API's query string, with the page as offset. */
function apiQuery(p: URLSearchParams): string {
  const out = new URLSearchParams();
  const q = p.get("q")?.trim();
  if (q) out.set("q", q);
  for (const key of ["roomId", "speakerIds", "level", "status"]) {
    const value = p.get(key);
    if (value) out.set(key, value);
  }
  for (const t of p.getAll("tracks")) out.append("tracks", t);
  const from = p.get("from")?.trim();
  if (from) out.set("startsAt.gte", from);
  const to = p.get("to")?.trim();
  if (to) out.set("startsAt.lt", to);
  const page = Math.max(1, Number(p.get("page") ?? "1") || 1);
  out.set("limit", String(PAGE_SIZE));
  out.set("offset", String((page - 1) * PAGE_SIZE));
  return out.toString();
}

const hasFilters = (p: URLSearchParams) =>
  ["q", "roomId", "speakerIds", "tracks", "level", "status", "from", "to"].some((k) => p.has(k));

export function SessionsList() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const qs = params.toString();
  const draft = useSessionFilterDraft((s) => s.draft);
  const setDraft = useSessionFilterDraft((s) => s.setDraft);
  const replaceDraft = useSessionFilterDraft((s) => s.replaceDraft);

  useEffect(() => {
    replaceDraft(filtersFromParams(new URLSearchParams(qs)));
  }, [qs, replaceDraft]);

  const sessions = useQuery(listOptions<Session>("sessions", apiQuery(new URLSearchParams(qs))));
  const rooms = useQuery(listOptions<Room>("rooms", ALL));
  const speakers = useQuery(listOptions<Speaker>("speakers", ALL));

  const roomName = new Map((rooms.data?.items ?? []).map((r) => [r.id, r.name]));
  const speakerName = new Map((speakers.data?.items ?? []).map((s) => [s.id, s.fullName]));

  const apply = (e: FormEvent) => {
    e.preventDefault();
    const next = paramsFromFilters(draft);
    navigate(`/sessions${next ? `?${next}` : ""}`);
  };

  const clear = () => {
    replaceDraft(emptySessionFilters);
    navigate("/sessions");
  };

  return (
    <PageShell
      title="Sessions"
      actions={
        <Button variant="contained" data-testid="sessions-new" onClick={() => navigate("/sessions/new")}>
          New
        </Button>
      }
    >
      <Box component="form" role="search" noValidate onSubmit={apply} sx={{ mb: 3 }}>
        <Stack spacing={2}>
          <TextField
            id="sessions-search"
            type="search"
            label="Search"
            fullWidth
            value={draft.q}
            onChange={(e) => setDraft({ q: e.target.value })}
            slotProps={{ htmlInput: { "data-testid": "sessions-search" } as React.InputHTMLAttributes<HTMLInputElement> }}
            helperText="Words from the title or abstract, in any order"
          />
          <Stack direction={{ xs: "column", md: "row" }} spacing={2} flexWrap="wrap">
            <Box sx={{ minWidth: 200, flex: 1 }}>
              <SelectInput
                testid="sessions-filter-roomId"
                label="Room"
                value={draft.roomId}
                onChange={(v) => setDraft({ roomId: v })}
                options={(rooms.data?.items ?? []).map((r) => ({ value: r.id, label: r.name }))}
              />
            </Box>
            <Box sx={{ minWidth: 200, flex: 1 }}>
              <SelectInput
                testid="sessions-filter-speakerIds"
                label="Speaker"
                value={draft.speakerIds}
                onChange={(v) => setDraft({ speakerIds: v })}
                options={(speakers.data?.items ?? []).map((s) => ({ value: s.id, label: s.fullName }))}
              />
            </Box>
            <Box sx={{ minWidth: 200, flex: 1 }}>
              <MultiSelectInput
                testid="sessions-filter-tracks"
                label="Tracks"
                values={draft.tracks}
                onChange={(v) => setDraft({ tracks: v })}
                options={TRACK_OPTIONS}
                hint="Pick every track a session must have"
              />
            </Box>
            <Box sx={{ minWidth: 160, flex: 1 }}>
              <SelectInput
                testid="sessions-filter-level"
                label="Level"
                value={draft.level}
                onChange={(v) => setDraft({ level: v })}
                options={LEVEL_OPTIONS}
              />
            </Box>
            <Box sx={{ minWidth: 160, flex: 1 }}>
              <SelectInput
                testid="sessions-filter-status"
                label="Status"
                value={draft.status}
                onChange={(v) => setDraft({ status: v })}
                options={["draft", "published", "cancelled"].map((v) => ({ value: v, label: v }))}
              />
            </Box>
          </Stack>
          <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
            <Box sx={{ flex: 1 }}>
              <TextInput
                testid="sessions-filter-startsAt-min"
                label="Starts at from"
                value={draft.from}
                onChange={(v) => setDraft({ from: v })}
                hint="With a zone, like 2031-09-15T09:00:00Z"
              />
            </Box>
            <Box sx={{ flex: 1 }}>
              <TextInput
                testid="sessions-filter-startsAt-max"
                label="Starts at to"
                value={draft.to}
                onChange={(v) => setDraft({ to: v })}
                hint="Not including this moment"
              />
            </Box>
          </Stack>
          <Stack direction="row" spacing={1}>
            <Button type="submit" variant="contained">
              Apply
            </Button>
            <Button data-testid="sessions-clear-filters" onClick={clear}>
              Clear
            </Button>
          </Stack>
        </Stack>
      </Box>

      {sessions.isPending ? (
        <Box aria-busy="true">
          <Busy />
        </Box>
      ) : sessions.isError ? (
        <ErrorAlert testid="sessions-alert" message={sessions.error.message} />
      ) : sessions.data.items.length === 0 ? (
        <Stack alignItems="flex-start" spacing={1}>
          <Typography data-testid="sessions-empty" color="text.secondary">
            {hasFilters(new URLSearchParams(qs)) ? "No sessions match these filters." : "No sessions yet."}
          </Typography>
          {hasFilters(new URLSearchParams(qs)) && (
            <Button onClick={clear}>Clear filters</Button>
          )}
        </Stack>
      ) : (
        <>
          <TableContainer component={Paper} variant="outlined">
            <Table data-testid="sessions-table">
              <TableHead>
                <TableRow>
                  <TableCell>Title</TableCell>
                  <TableCell>Abstract</TableCell>
                  <TableCell>Room</TableCell>
                  <TableCell>Starts at</TableCell>
                  <TableCell>Ends at</TableCell>
                  <TableCell>Level</TableCell>
                  <TableCell>Tracks</TableCell>
                  <TableCell>Speaker</TableCell>
                  <TableCell>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {sessions.data.items.map((s) => (
                  <TableRow key={s.id} data-testid={`sessions-row-${s.id}`}>
                    <TableCell>
                      <LinkCell to={`/sessions/${s.id}`}>{s.title}</LinkCell>
                    </TableCell>
                    <TableCell sx={{ maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {s.abstract ?? ""}
                    </TableCell>
                    <TableCell>{roomName.get(s.roomId) ?? s.roomId}</TableCell>
                    <TableCell>{s.startsAt}</TableCell>
                    <TableCell>{s.endsAt}</TableCell>
                    <TableCell>{s.level}</TableCell>
                    <TableCell>{s.tracks.join(", ")}</TableCell>
                    <TableCell>
                      <Chips names={s.speakerIds.map((id) => speakerName.get(id) ?? id)} />
                    </TableCell>
                    <TableCell>{s.status}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <Pager testid="sessions-pagination" total={sessions.data.total} pageSize={PAGE_SIZE} />
        </>
      )}
    </PageShell>
  );
}

/** The form for a new session (no `session`) or for changing one. */
function SessionForm({ session }: { session?: Session }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const rooms = useQuery(listOptions<Room>("rooms", ALL));
  const speakers = useQuery(listOptions<Speaker>("speakers", ALL));

  const [values, setValues] = useState({
    title: session?.title ?? "",
    abstract: session?.abstract ?? "",
    roomId: session?.roomId ?? "",
    startsAt: session?.startsAt ?? "",
    endsAt: session?.endsAt ?? "",
    level: session?.level ?? "",
    tracks: session?.tracks ?? [],
    speakerIds: session?.speakerIds ?? [],
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (payload: unknown) =>
      session
        ? api<Session>("PATCH", `/sessions/${session.id}`, payload)
        : api<Session>("POST", "/sessions", payload),
    onSuccess: (saved) => {
      void qc.invalidateQueries();
      navigate(`/sessions/${saved.id}`);
    },
    onError: (err) => setFormError(err.message),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const payload = {
      title: values.title,
      abstract: values.abstract || null,
      roomId: values.roomId,
      startsAt: values.startsAt,
      endsAt: values.endsAt,
      level: values.level,
      tracks: values.tracks,
      speakerIds: values.speakerIds,
    };
    const parsed = sessionCreate.safeParse(payload);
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

  const set = <K extends keyof typeof values>(key: K) => (v: (typeof values)[K]) =>
    setValues((s) => ({ ...s, [key]: v }));
  const err = (key: string) => fieldErrors[key];

  return (
    <Box component="form" noValidate onSubmit={submit} sx={{ maxWidth: 800 }}>
      <Stack spacing={2}>
        {formError && <ErrorAlert testid="sessions-form-error" message={formError} />}
        <TextInput testid="sessions-field-title" label="Title" value={values.title} onChange={set("title")} error={err("title")} />
        <TextInput testid="sessions-field-abstract" label="Abstract" value={values.abstract} onChange={set("abstract")} error={err("abstract")} hint="Markdown. Needed before the session can be published." />
        <SelectInput
          testid="sessions-field-roomId"
          label="Room"
          value={values.roomId}
          onChange={set("roomId")}
          error={err("roomId")}
          options={(rooms.data?.items ?? []).map((r) => ({ value: r.id, label: r.name }))}
        />
        <TextInput testid="sessions-field-startsAt" label="Starts at" value={values.startsAt} onChange={set("startsAt")} error={err("startsAt")} placeholder="2031-09-15T09:30:00Z" hint="Date and time with a zone, like Z or +01:00" />
        <TextInput testid="sessions-field-endsAt" label="Ends at" value={values.endsAt} onChange={set("endsAt")} error={err("endsAt")} placeholder="2031-09-15T10:30:00Z" hint="15 minutes to 3 hours after the start" />
        <SelectInput testid="sessions-field-level" label="Level" value={values.level} onChange={set("level")} error={err("level")} options={LEVEL_OPTIONS} />
        <MultiSelectInput testid="sessions-field-tracks" label="Tracks" values={values.tracks} onChange={set("tracks")} error={err("tracks")} options={TRACK_OPTIONS} hint="One to three" />
        <MultiSelectInput
          testid="sessions-field-speakerIds"
          label="Speaker"
          values={values.speakerIds}
          onChange={set("speakerIds")}
          error={err("speakerIds")}
          options={(speakers.data?.items ?? []).map((s) => ({ value: s.id, label: s.fullName }))}
          hint="One to four"
        />
        <Stack direction="row" spacing={1}>
          <Button type="submit" variant="contained" data-testid="sessions-submit" disabled={save.isPending}>
            {session ? "Save" : "Create"}
          </Button>
          <Button onClick={() => navigate(session ? `/sessions/${session.id}` : "/sessions")}>Cancel</Button>
        </Stack>
      </Stack>
    </Box>
  );
}

export function SessionNew() {
  return (
    <PageShell title="New session">
      <SessionForm />
    </PageShell>
  );
}

export function SessionEdit() {
  const { id = "" } = useParams();
  const query = useQuery(itemOptions<Session>("sessions", id));
  return (
    <PageShell title="Edit session">
      {query.isPending ? (
        <Box aria-busy="true">
          <Busy />
        </Box>
      ) : query.isError ? (
        <ErrorAlert testid="sessions-alert" message={query.error.message} />
      ) : (
        <SessionForm key={query.data.id} session={query.data} />
      )}
    </PageShell>
  );
}

export function SessionDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const query = useQuery(itemOptions<Session>("sessions", id));
  const rooms = useQuery(listOptions<Room>("rooms", ALL));
  const speakers = useQuery(listOptions<Speaker>("speakers", ALL));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const move = useMutation({
    mutationFn: (action: string) => api<Session>("POST", `/sessions/${id}/${action}`),
    onSuccess: (updated) => {
      setActionError(null);
      qc.setQueryData(itemOptions<Session>("sessions", id).queryKey, updated);
      void qc.invalidateQueries();
    },
    onError: (err) => setActionError(err.message),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/sessions/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries();
      navigate("/sessions");
    },
    onError: (err) => {
      setConfirmOpen(false);
      setActionError(err.message);
    },
  });

  const s = query.data;
  const roomName = (roomId: string) => (rooms.data?.items ?? []).find((r) => r.id === roomId)?.name ?? roomId;
  const speakerNames = (ids: string[]) =>
    ids.map((sid) => (speakers.data?.items ?? []).find((x) => x.id === sid)?.fullName ?? sid);
  const shownError = actionError ?? (query.isError ? query.error.message : null);

  const moves: { action: string; label: string }[] = [];
  if (s?.status === "draft") moves.push({ action: "publish", label: "Publish" });
  if (s && s.status !== "cancelled") moves.push({ action: "cancel", label: "Cancel" });
  if (s?.status === "cancelled") moves.push({ action: "reopen", label: "Reopen" });

  return (
    <PageShell
      title="Session"
      actions={
        s && (
          <>
            {moves.map((m) => (
              <Button
                key={m.action}
                data-testid={`sessions-action-${m.action}`}
                variant={m.action === "cancel" ? "outlined" : "contained"}
                color={m.action === "cancel" ? "warning" : "primary"}
                disabled={move.isPending}
                onClick={() => move.mutate(m.action)}
              >
                {m.label}
              </Button>
            ))}
            {s.status !== "cancelled" && (
              <Button data-testid="sessions-edit" variant="outlined" onClick={() => navigate(`/sessions/${id}/edit`)}>
                Edit
              </Button>
            )}
            <Button data-testid="sessions-delete" color="error" variant="outlined" onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </>
        )
      }
    >
      {shownError && <ErrorAlert testid="sessions-alert" message={shownError} />}
      {query.isPending ? (
        <Box aria-busy="true">
          <Busy />
        </Box>
      ) : query.isError || !s ? null : (
        <>
          <DetailList
            testid="sessions-detail"
            rows={[
              { label: "Id", value: s.id },
              { label: "Title", value: s.title },
              { label: "Abstract", value: <Markdown text={s.abstract} /> },
              { label: "Room", value: roomName(s.roomId) },
              { label: "Starts at", value: s.startsAt },
              { label: "Ends at", value: s.endsAt },
              { label: "Level", value: s.level },
              { label: "Tracks", value: s.tracks.join(", ") },
              { label: "Speaker", value: <Chips names={speakerNames(s.speakerIds)} /> },
              { label: "Status", value: s.status },
            ]}
          />
          <ConfirmDialog
            open={confirmOpen}
            title="Delete this session?"
            onClose={() => setConfirmOpen(false)}
            onConfirm={() => remove.mutate()}
            confirmTestId="sessions-confirm-delete"
            pending={remove.isPending}
          />
        </>
      )}
    </PageShell>
  );
}
