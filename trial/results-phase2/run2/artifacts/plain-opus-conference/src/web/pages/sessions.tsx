import { useMutation } from "@tanstack/react-query";
import {
  Box,
  Button,
  FormControl,
  Grid,
  InputLabel,
  OutlinedInput,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { motion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";
import { create } from "zustand";
import { api, errorMessage, invalidateAll, queryClient } from "../api.ts";
import {
  Busy,
  ButtonLink,
  Chips,
  Clamp,
  ConfirmDelete,
  DetailList,
  ErrorAlert,
  FormCard,
  MultiSelect,
  Page,
  SelectInput,
  StatusChip,
  TextInput,
  TextLink,
} from "../components.tsx";
import { Markdown } from "../markdown.tsx";
import { friendlyTime, useRooms, useSession, useSessionPage, useSpeakers } from "../hooks.ts";
import { navigate, useLocation } from "../router.tsx";
import { fieldErrors } from "../../shared/common.ts";
import {
  LEVELS,
  MAX_SPEAKERS,
  STATUSES,
  TRACKS,
  sessionCreateSchema,
  type Session,
  type SessionMove,
} from "../../shared/sessions.ts";

const PAGE_SIZE = 20;
const MotionRow = motion.create(TableRow);

/** Turns what someone typed into a zoned ISO time; a time without a zone is read as local time. */
export function toZoned(text: string): string {
  const t = text.trim();
  if (!t) return t;
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(t)) return t;
  if (/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?$/.test(t)) {
    const d = new Date(t.length === 10 ? `${t}T00:00` : t.replace(" ", "T"));
    if (!Number.isNaN(d.getTime())) return d.toISOString().replace(".000Z", "Z");
  }
  return t;
}

export function SessionTable({
  sessions,
  hide,
  rowAction,
}: {
  sessions: Session[];
  hide?: "roomId" | "speakerIds";
  rowAction?: (s: Session) => ReactNode;
}) {
  const rooms = useRooms();
  const speakers = useSpeakers();
  const roomName = (id: string) => rooms.data?.find((r) => r.id === id)?.name ?? id;
  const speakerName = (id: string) => speakers.data?.find((s) => s.id === id)?.fullName ?? id;
  return (
    <TableContainer component={Paper} variant="outlined" data-testid="sessions-table">
      <Table size="small" sx={{ "& td, & th": { py: 1.25 } }}>
        <TableHead>
          <TableRow>
            <TableCell>Title</TableCell>
            <TableCell>Abstract</TableCell>
            {hide !== "roomId" ? <TableCell>Room</TableCell> : null}
            <TableCell>Starts at</TableCell>
            <TableCell>Ends at</TableCell>
            <TableCell>Level</TableCell>
            <TableCell>Tracks</TableCell>
            {hide !== "speakerIds" ? <TableCell>Speakers</TableCell> : null}
            <TableCell>Status</TableCell>
            {rowAction ? <TableCell><Box component="span" sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Actions</Box></TableCell> : null}
          </TableRow>
        </TableHead>
        <TableBody>
          {sessions.map((s, i) => (
            <MotionRow
              key={s.id}
              data-testid={`sessions-row-${s.id}`}
              hover
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: s.status === "cancelled" ? 0.6 : 1, y: 0 }}
              transition={{ delay: Math.min(i * 0.02, 0.3) }}
            >
              <TableCell sx={{ minWidth: 160 }}>
                <TextLink to={`/sessions/${s.id}`}>{s.title}</TextLink>
              </TableCell>
              <TableCell>
                <Clamp text={s.abstract} />
              </TableCell>
              {hide !== "roomId" ? <TableCell>{roomName(s.roomId)}</TableCell> : null}
              <TableCell sx={{ whiteSpace: "nowrap" }} title={friendlyTime(s.startsAt)}>{s.startsAt}</TableCell>
              <TableCell sx={{ whiteSpace: "nowrap" }} title={friendlyTime(s.endsAt)}>{s.endsAt}</TableCell>
              <TableCell>{s.level}</TableCell>
              <TableCell>
                <Chips values={s.tracks} />
              </TableCell>
              {hide !== "speakerIds" ? (
                <TableCell>
                  <Chips values={s.speakerIds.map(speakerName)} />
                </TableCell>
              ) : null}
              <TableCell>
                <StatusChip status={s.status} />
              </TableCell>
              {rowAction ? <TableCell align="right">{rowAction(s)}</TableCell> : null}
            </MotionRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

interface Filters {
  q: string;
  roomId: string;
  speakerIds: string;
  tracks: string[];
  level: string;
  status: string;
  from: string;
  to: string;
}

const EMPTY_FILTERS: Filters = { q: "", roomId: "", speakerIds: "", tracks: [], level: "", status: "", from: "", to: "" };

const useFilterDraft = create<{ draft: Filters; set: (patch: Partial<Filters>) => void; reset: (f: Filters) => void }>((set) => ({
  draft: EMPTY_FILTERS,
  set: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),
  reset: (draft) => set({ draft }),
}));

function filtersFromUrl(search: URLSearchParams): Filters {
  return {
    q: search.get("q") ?? "",
    roomId: search.get("roomId") ?? "",
    speakerIds: search.get("speakerIds") ?? "",
    tracks: search.getAll("tracks"),
    level: search.get("level") ?? "",
    status: search.get("status") ?? "",
    from: search.get("startsAt.gte") ?? "",
    to: search.get("startsAt.lt") ?? "",
  };
}

const FILTER_KEYS = ["q", "roomId", "speakerIds", "tracks", "level", "status", "startsAt.gte", "startsAt.lt"];

export function SessionList() {
  const { search } = useLocation();
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const api_ = new URLSearchParams();
  for (const key of FILTER_KEYS) for (const v of search.getAll(key)) api_.append(key, v);
  const filtered = [...api_.keys()].length > 0;
  api_.set("limit", String(PAGE_SIZE));
  api_.set("offset", String((page - 1) * PAGE_SIZE));
  const list = useSessionPage(api_.toString());
  const rooms = useRooms();
  const speakers = useSpeakers();
  const { draft, set, reset } = useFilterDraft();

  const urlKey = search.toString();
  useEffect(() => {
    reset(filtersFromUrl(new URLSearchParams(urlKey)));
  }, [urlKey, reset]);

  const go = (params: URLSearchParams) => {
    const qs = params.toString();
    navigate(`/sessions${qs ? `?${qs}` : ""}`);
  };

  const apply = () => {
    const p = new URLSearchParams();
    const room = draft.roomId.trim();
    const roomMatch = rooms.data?.find((r) => r.name.toLowerCase() === room.toLowerCase());
    const sp = draft.speakerIds.trim();
    const speakerMatch = speakers.data?.find(
      (s) => s.fullName.toLowerCase() === sp.toLowerCase() || s.email.toLowerCase() === sp.toLowerCase(),
    );
    if (draft.q.trim()) p.set("q", draft.q.trim());
    if (room) p.set("roomId", roomMatch?.id ?? room);
    if (sp) p.set("speakerIds", speakerMatch?.id ?? sp);
    for (const t of draft.tracks) p.append("tracks", t);
    if (draft.level.trim()) p.set("level", draft.level.trim().toLowerCase());
    if (draft.status.trim()) p.set("status", draft.status.trim().toLowerCase());
    if (draft.from.trim()) p.set("startsAt.gte", toZoned(draft.from));
    if (draft.to.trim()) p.set("startsAt.lt", toZoned(draft.to));
    go(p);
  };

  const clear = () => {
    reset(EMPTY_FILTERS);
    go(new URLSearchParams());
  };

  const toPage = (n: number) => {
    const p = new URLSearchParams(search);
    if (n <= 1) p.delete("page");
    else p.set("page", String(n));
    go(p);
  };

  const loading = list.isPending || rooms.isPending || speakers.isPending;
  const totalPages = list.data ? Math.max(1, Math.ceil(list.data.total / PAGE_SIZE)) : 1;

  return (
    <Page title="Sessions" actions={<ButtonLink to="/sessions/new" testId="sessions-new">New</ButtonLink>}>
      <Paper variant="outlined" sx={{ p: 2, mb: 3 }}>
        <Box
          component="form"
          role="search"
          noValidate
          onSubmit={(e: React.FormEvent) => {
            e.preventDefault();
            apply();
          }}
        >
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, md: 6 }}>
              <FilterInput id="sessions-search" label="Search" type="search" value={draft.q} onChange={(q) => set({ q })} placeholder="Words in the title or abstract" />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <FilterInput id="sessions-filter-roomId" label="Room" value={draft.roomId} onChange={(roomId) => set({ roomId })} list="sessions-room-options" placeholder="Room name or id" />
              <datalist id="sessions-room-options">
                {rooms.data?.map((r) => <option key={r.id} value={r.name} />)}
              </datalist>
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <FilterInput id="sessions-filter-speakerIds" label="Speakers" value={draft.speakerIds} onChange={(speakerIds) => set({ speakerIds })} list="sessions-speaker-options" placeholder="Speaker name or id" />
              <datalist id="sessions-speaker-options">
                {speakers.data?.map((s) => <option key={s.id} value={s.fullName} />)}
              </datalist>
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <FilterInput id="sessions-filter-level" label="Level" value={draft.level} onChange={(level) => set({ level })} list="sessions-level-options" placeholder={LEVELS.join(", ")} />
              <datalist id="sessions-level-options">
                {LEVELS.map((l) => <option key={l} value={l} />)}
              </datalist>
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <FilterInput id="sessions-filter-status" label="Status" value={draft.status} onChange={(status) => set({ status })} list="sessions-status-options" placeholder={STATUSES.join(", ")} />
              <datalist id="sessions-status-options">
                {STATUSES.map((s) => <option key={s} value={s} />)}
              </datalist>
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <FilterInput id="sessions-filter-startsAt-min" label="Starts at from" value={draft.from} onChange={(from) => set({ from })} placeholder="2031-09-15T09:00" />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <FilterInput id="sessions-filter-startsAt-max" label="Starts at to" value={draft.to} onChange={(to) => set({ to })} placeholder="2031-09-16T00:00" />
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <MultiSelect
                path="sessions"
                field="tracks"
                id="sessions-filter-tracks"
                testId="sessions-filter-tracks"
                value={draft.tracks}
                onChange={(tracks) => set({ tracks })}
                options={TRACKS.map((t) => ({ value: t, label: t }))}
                hint="Sessions with every track you pick"
              />
            </Grid>
            <Grid size={{ xs: 12, md: 6 }} sx={{ display: "flex", alignItems: "flex-start", gap: 1 }}>
              <Button type="submit" variant="contained">Apply</Button>
              <Button type="button" data-testid="sessions-clear-filters" onClick={clear}>Clear</Button>
            </Grid>
          </Grid>
        </Box>
      </Paper>

      {loading ? (
        <Busy rows={6} />
      ) : list.isError ? (
        <ErrorAlert testId="sessions-alert" message={errorMessage(list.error)} />
      ) : rooms.isError || speakers.isError ? (
        <ErrorAlert testId="sessions-alert" message={errorMessage(rooms.error ?? speakers.error)} />
      ) : list.data.items.length === 0 ? (
        <Paper variant="outlined" data-testid="sessions-empty" sx={{ p: 4, textAlign: "center" }}>
          {filtered ? (
            <>
              <Typography gutterBottom>No sessions match these filters.</Typography>
              <Button variant="outlined" onClick={clear}>Clear filters</Button>
            </>
          ) : page > 1 ? (
            <>
              <Typography gutterBottom>There is nothing on this page.</Typography>
              <Button variant="outlined" onClick={() => toPage(1)}>Back to page 1</Button>
            </>
          ) : (
            <>
              <Typography gutterBottom>No sessions yet.</Typography>
              <ButtonLink to="/sessions/new" variant="outlined">Plan the first session</ButtonLink>
            </>
          )}
        </Paper>
      ) : (
        <>
          <SessionTable sessions={list.data.items} />
          <Stack data-testid="sessions-pagination" direction="row" spacing={2} sx={{ mt: 2, alignItems: "center", justifyContent: "center" }}>
            <Button variant="outlined" disabled={page <= 1} onClick={() => toPage(page - 1)}>Previous</Button>
            <Typography className="pf-pagination-status" aria-live="polite">
              Page {page} of {totalPages}
            </Typography>
            <Button variant="outlined" disabled={page >= totalPages} onClick={() => toPage(page + 1)}>Next</Button>
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1, textAlign: "center" }}>
            {list.data.total} session{list.data.total === 1 ? "" : "s"}
          </Typography>
        </>
      )}
    </Page>
  );
}

function FilterInput({
  id,
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  list,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: "text" | "search";
  placeholder?: string;
  list?: string;
}) {
  // Reuses the form control with a free id: path/field produce `${path}-field-${field}`, so build it directly.
  return (
    <Box>
      <TextInputRaw id={id} label={label} value={value} onChange={onChange} type={type} placeholder={placeholder} list={list} />
    </Box>
  );
}

function TextInputRaw(props: { id: string; label: string; value: string; onChange: (v: string) => void; type: string; placeholder?: string; list?: string }) {
  return (
    <FormControl fullWidth size="small">
      <InputLabel htmlFor={props.id} shrink>{props.label}</InputLabel>
      <OutlinedInput
        id={props.id}
        notched
        label={props.label}
        type={props.type}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.target.value)}
        inputProps={{ "data-testid": props.id, list: props.list }}
      />
    </FormControl>
  );
}

const MOVES: { move: SessionMove; label: string; from: Session["status"][] }[] = [
  { move: "publish", label: "Publish", from: ["draft"] },
  { move: "cancel", label: "Cancel", from: ["draft", "published"] },
  { move: "reopen", label: "Reopen", from: ["cancelled"] },
];

export function SessionDetail({ id }: { id: string }) {
  const session = useSession(id);
  const rooms = useRooms();
  const speakers = useSpeakers();
  const [alert, setAlert] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [adding, setAdding] = useState("");

  const move = useMutation({
    mutationFn: (m: SessionMove) => api<Session>("POST", `/sessions/${encodeURIComponent(id)}/${m}`),
    onMutate: () => setAlert(null),
    onSuccess: (s) => {
      queryClient.setQueryData(["sessions", id], s);
      void invalidateAll();
    },
    onError: (e) => setAlert(errorMessage(e)),
  });

  const link = useMutation({
    mutationFn: ({ speakerId, add }: { speakerId: string; add: boolean }) =>
      api<Session>(add ? "PUT" : "DELETE", `/sessions/${encodeURIComponent(id)}/speakers/${encodeURIComponent(speakerId)}`),
    onMutate: async ({ speakerId, add }) => {
      setAlert(null);
      await queryClient.cancelQueries({ queryKey: ["sessions", id] });
      const previous = queryClient.getQueryData<Session>(["sessions", id]);
      if (previous) {
        const ids = add
          ? previous.speakerIds.includes(speakerId) ? previous.speakerIds : [...previous.speakerIds, speakerId]
          : previous.speakerIds.filter((s) => s !== speakerId);
        queryClient.setQueryData(["sessions", id], { ...previous, speakerIds: ids });
      }
      return { previous };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(["sessions", id], ctx.previous);
      setAlert(errorMessage(e));
    },
    onSuccess: (s) => {
      queryClient.setQueryData(["sessions", id], s);
      setAdding("");
      void invalidateAll();
    },
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/sessions/${encodeURIComponent(id)}`),
    onSuccess: async () => {
      setConfirming(false);
      queryClient.removeQueries({ queryKey: ["sessions", id] });
      navigate("/sessions");
      await invalidateAll();
    },
    onError: (e) => {
      setConfirming(false);
      setAlert(errorMessage(e));
    },
  });

  if (session.isPending || rooms.isPending || speakers.isPending) return <Page title="Session"><Busy /></Page>;
  if (session.isError) return <Page title="Session"><ErrorAlert testId="sessions-alert" message={errorMessage(session.error)} /></Page>;
  const s = session.data;
  const room = rooms.data?.find((r) => r.id === s.roomId);
  const lineup = s.speakerIds.map((sid) => speakers.data?.find((p) => p.id === sid) ?? { id: sid, fullName: sid, email: "", sessionCount: 0 });
  const addable = (speakers.data ?? []).filter((p) => !s.speakerIds.includes(p.id));
  const locked = s.status === "cancelled";

  return (
    <Page
      title={s.title}
      actions={
        <>
          {MOVES.map((m) => (
            <Button
              key={m.move}
              data-testid={`sessions-action-${m.move}`}
              variant={m.from.includes(s.status) ? "contained" : "outlined"}
              color={m.move === "cancel" ? "warning" : m.move === "publish" ? "success" : "primary"}
              disabled={move.isPending}
              onClick={() => move.mutate(m.move)}
            >
              {m.label}
            </Button>
          ))}
          <ButtonLink to={`/sessions/${s.id}/edit`} testId="sessions-edit" variant="outlined">Edit</ButtonLink>
          <Button color="error" variant="outlined" data-testid="sessions-delete" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        </>
      }
    >
      <ErrorAlert testId="sessions-alert" message={alert} />
      <DetailList
        testId="sessions-detail"
        items={[
          ["Id", s.id],
          ["Title", s.title],
          ["Abstract", <Markdown source={s.abstract} />],
          ["Room", room ? <TextLink to={`/rooms/${room.id}`}>{room.name}</TextLink> : s.roomId],
          ["Starts at", s.startsAt],
          ["Ends at", s.endsAt],
          ["Level", s.level],
          ["Tracks", <Chips values={s.tracks} />],
          ["Speakers", <Chips values={lineup.map((p) => p.fullName)} />],
          ["Status", <StatusChip status={s.status} />],
        ]}
      />

      <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
        Speakers
      </Typography>
      <TableContainer component={Paper} variant="outlined" data-testid="speakers-table" sx={{ mb: 2 }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Full name</TableCell>
              <TableCell>Email</TableCell>
              <TableCell>Session count</TableCell>
              <TableCell align="right">Remove</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {lineup.map((p) => (
              <TableRow key={p.id} data-testid={`speakers-row-${p.id}`}>
                <TableCell><TextLink to={`/speakers/${p.id}`}>{p.fullName}</TextLink></TableCell>
                <TableCell>{p.email}</TableCell>
                <TableCell>{p.sessionCount}</TableCell>
                <TableCell align="right">
                  <Button size="small" color="error" disabled={locked || link.isPending || s.speakerIds.length <= 1} onClick={() => link.mutate({ speakerId: p.id, add: false })}>
                    Remove
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {!locked && s.speakerIds.length < MAX_SPEAKERS ? (
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ maxWidth: 560, alignItems: { sm: "flex-start" } }}>
          <SelectInput
            path="session-speaker"
            field="add"
            label="Add a speaker"
            value={adding}
            onChange={setAdding}
            options={addable.map((p) => ({ value: p.id, label: p.fullName }))}
          />
          <Button variant="outlined" disabled={!adding || link.isPending} onClick={() => link.mutate({ speakerId: adding, add: true })} sx={{ height: 56, flexShrink: 0 }}>
            Add speaker
          </Button>
        </Stack>
      ) : (
        <Typography variant="body2" color="text.secondary">
          {locked ? "Reopen this session to change its speakers." : `A session has at most ${MAX_SPEAKERS} speakers.`}
        </Typography>
      )}
      <ConfirmDelete path="sessions" open={confirming} what={`session "${s.title}"`} busy={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setConfirming(false)} />
    </Page>
  );
}

interface SessionDraft {
  title: string;
  abstract: string;
  roomId: string;
  startsAt: string;
  endsAt: string;
  level: string;
  tracks: string[];
  speakerIds: string[];
}

const EMPTY_SESSION: SessionDraft = { title: "", abstract: "", roomId: "", startsAt: "", endsAt: "", level: "", tracks: [], speakerIds: [] };

/** The half-done new-session form survives moving to another page and back. */
const useNewSessionDraft = create<{ draft: SessionDraft; setDraft: (d: SessionDraft) => void }>((set) => ({
  draft: EMPTY_SESSION,
  setDraft: (draft) => set({ draft }),
}));

export function SessionForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const session = useSession(id ?? "");
  const rooms = useRooms();
  const speakers = useSpeakers();
  const stored = useNewSessionDraft();
  const [editDraft, setEditDraft] = useState<SessionDraft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (editing && session.data && !editDraft) {
      const s = session.data;
      setEditDraft({ title: s.title, abstract: s.abstract ?? "", roomId: s.roomId, startsAt: s.startsAt, endsAt: s.endsAt, level: s.level, tracks: s.tracks, speakerIds: s.speakerIds });
    }
  }, [editing, session.data, editDraft]);

  const draft = editing ? editDraft : stored.draft;
  const setDraft = (d: SessionDraft) => (editing ? setEditDraft(d) : stored.setDraft(d));

  const save = useMutation({
    mutationFn: (body: unknown) =>
      editing ? api<Session>("PATCH", `/sessions/${encodeURIComponent(id)}`, body) : api<Session>("POST", "/sessions", body),
    onSuccess: async (saved) => {
      queryClient.setQueryData(["sessions", saved.id], saved);
      if (!editing) stored.setDraft(EMPTY_SESSION);
      navigate(`/sessions/${saved.id}`);
      await invalidateAll();
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const title = editing ? "Edit session" : "New session";
  if (editing && session.isError) return <Page title={title}><ErrorAlert testId="sessions-alert" message={errorMessage(session.error)} /></Page>;
  if (!draft) return <Page title={title}><Busy /></Page>;

  const submit = () => {
    setFormError(null);
    const body = {
      title: draft.title,
      abstract: draft.abstract,
      roomId: draft.roomId,
      startsAt: toZoned(draft.startsAt),
      endsAt: toZoned(draft.endsAt),
      level: draft.level || undefined,
      tracks: draft.tracks,
      speakerIds: draft.speakerIds,
    };
    const parsed = sessionCreateSchema.safeParse(body);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate({ ...parsed.data, abstract: parsed.data.abstract ?? null });
  };

  const field = <K extends keyof SessionDraft>(key: K) => (value: SessionDraft[K]) => setDraft({ ...draft, [key]: value });

  return (
    <Page title={title}>
      <FormCard path="sessions" onSubmit={submit} formError={formError} submitLabel={editing ? "Save" : "Create"} busy={save.isPending} cancelTo={editing ? `/sessions/${id}` : "/sessions"}>
        <TextInput path="sessions" field="title" value={draft.title} error={errors.title} onChange={field("title")} />
        <TextInput path="sessions" field="abstract" multiline value={draft.abstract} error={errors.abstract} onChange={field("abstract")} hint="Markdown. It can wait while you draft, but a session needs one to be published." />
        <SelectInput path="sessions" field="roomId" label="Room" value={draft.roomId} error={errors.roomId} onChange={field("roomId")} options={(rooms.data ?? []).map((r) => ({ value: r.id, label: r.name }))} />
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <TextInput path="sessions" field="startsAt" value={draft.startsAt} error={errors.startsAt} onChange={field("startsAt")} placeholder="2031-09-15T09:30:00Z" hint="With a zone (Z or +01:00); without one it is your local time" />
          <TextInput path="sessions" field="endsAt" value={draft.endsAt} error={errors.endsAt} onChange={field("endsAt")} placeholder="2031-09-15T10:30:00Z" hint="15 minutes to 3 hours after the start" />
        </Stack>
        <SelectInput path="sessions" field="level" value={draft.level} error={errors.level} onChange={field("level")} options={LEVELS.map((l) => ({ value: l, label: l }))} />
        <MultiSelect path="sessions" field="tracks" value={draft.tracks} error={errors.tracks} onChange={field("tracks")} options={TRACKS.map((t) => ({ value: t, label: t }))} hint="One to three tracks; hold Ctrl (or ⌘) to pick several" />
        <MultiSelect path="sessions" field="speakerIds" label="Speakers" value={draft.speakerIds} error={errors.speakerIds} onChange={field("speakerIds")} options={(speakers.data ?? []).map((p) => ({ value: p.id, label: p.fullName }))} hint="One to four speakers; hold Ctrl (or ⌘) to pick several" />
      </FormCard>
    </Page>
  );
}
