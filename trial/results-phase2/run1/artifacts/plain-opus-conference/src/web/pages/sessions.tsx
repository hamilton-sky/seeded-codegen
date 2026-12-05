import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import {
  Box,
  Button,
  Chip,
  Grid,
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
import {
  LEVELS,
  MOVES,
  STATUSES,
  TRACKS,
  sessionCreateSchema,
  type Session,
} from "../../shared/sessions.ts";
import { fieldErrors } from "../../shared/common.ts";
import { api, ApiError, q, queryClient, refreshAll } from "../api.ts";
import { Link, navigate, useLocation } from "../router.tsx";
import {
  ChipList,
  ConfirmDialog,
  DetailList,
  ErrorAlert,
  FormField,
  FormShell,
  LinkButton,
  Loading,
  MultiSelectField,
  Page,
  Pagination,
  SelectField,
  StatusChip,
} from "../components.tsx";
import { useFormStore } from "../formStore.ts";
import { Markdown } from "../markdown.tsx";
import { EmptyState } from "./shared.tsx";

const PAGE_SIZE = 20;

/** Accepts a time with a zone as is; a time without one is read as local time. */
export function normaliseTime(value: string): string {
  const v = value.trim();
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(v)) {
    const d = new Date(v.replace(" ", "T"));
    if (!Number.isNaN(d.getTime())) return d.toISOString().replace(".000Z", "Z");
  }
  return v;
}

export function formatRange(startsAt: string, endsAt: string): string {
  const s = new Date(startsAt);
  const e = new Date(endsAt);
  const day = s.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  const t = (d: Date) => d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return `${day}, ${t(s)}–${t(e)}`;
}

function useLookups() {
  const rooms = useQuery(q.rooms());
  const speakers = useQuery(q.speakers());
  const roomName = useMemo(() => new Map((rooms.data ?? []).map((r) => [r.id, r.name])), [rooms.data]);
  const speakerName = useMemo(() => new Map((speakers.data ?? []).map((s) => [s.id, s.fullName])), [speakers.data]);
  return { rooms, speakers, roomName, speakerName };
}

/* ---------- list ---------- */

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
const emptyFilters: Filters = { q: "", roomId: "", speakerIds: "", tracks: [], level: "", status: "", from: "", to: "" };

/** Filter drafts for the sessions list: what's typed but not yet applied. */
const useFilterDraft = create<{ draft: Filters; set: (f: Partial<Filters>) => void; reset: (f: Filters) => void }>((set) => ({
  draft: emptyFilters,
  set: (f) => set((s) => ({ draft: { ...s.draft, ...f } })),
  reset: (f) => set({ draft: f }),
}));

function filtersFromQuery(query: URLSearchParams): Filters {
  return {
    q: query.get("q") ?? "",
    roomId: query.get("roomId") ?? "",
    speakerIds: query.get("speakerIds") ?? "",
    tracks: query.getAll("tracks"),
    level: query.get("level") ?? "",
    status: query.get("status") ?? "",
    from: query.get("startsAt.gte") ?? "",
    to: query.get("startsAt.lt") ?? "",
  };
}

function filtersToQuery(f: Filters, page = 1): URLSearchParams {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.roomId.trim()) p.set("roomId", f.roomId.trim());
  if (f.speakerIds.trim()) p.set("speakerIds", f.speakerIds.trim());
  for (const t of f.tracks) p.append("tracks", t);
  if (f.level.trim()) p.set("level", f.level.trim());
  if (f.status.trim()) p.set("status", f.status.trim());
  if (f.from.trim()) p.set("startsAt.gte", f.from.trim());
  if (f.to.trim()) p.set("startsAt.lt", f.to.trim());
  if (page > 1) p.set("page", String(page));
  return p;
}

function FilterText({ id, label, value, onChange, list, placeholder }: { id: string; label: string; value: string; onChange: (v: string) => void; list?: string; placeholder?: string }) {
  return (
    <TextField
      id={id}
      label={label}
      size="small"
      fullWidth
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      slotProps={{ htmlInput: { "data-testid": id, list }, inputLabel: placeholder ? { shrink: true } : undefined }}
    />
  );
}

function SessionFilters({ applied }: { applied: Filters }) {
  const { draft, set, reset } = useFilterDraft();
  const { rooms, speakers } = useLookups();
  const appliedKey = JSON.stringify(applied);
  useEffect(() => reset(applied), [appliedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Paper
      variant="outlined"
      component="form"
      role="search"
      sx={{ p: 2, mb: 3 }}
      onSubmit={(e) => {
        e.preventDefault();
        navigate(`/sessions?${filtersToQuery(draft)}`);
      }}
    >
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 6 }}>
          <TextField
            id="sessions-search"
            label="Search"
            size="small"
            fullWidth
            value={draft.q}
            onChange={(e) => set({ q: e.target.value })}
            slotProps={{ htmlInput: { "data-testid": "sessions-search", type: "search" } }}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <FilterText id="sessions-filter-roomId" label="Room" value={draft.roomId} onChange={(v) => set({ roomId: v })} list="room-options" />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <FilterText id="sessions-filter-speakerIds" label="Speakers" value={draft.speakerIds} onChange={(v) => set({ speakerIds: v })} list="speaker-options" />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <FilterText id="sessions-filter-level" label="Level" value={draft.level} onChange={(v) => set({ level: v })} list="level-options" />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <FilterText id="sessions-filter-status" label="Status" value={draft.status} onChange={(v) => set({ status: v })} list="status-options" />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <FilterText id="sessions-filter-startsAt-min" label="Starts at from" value={draft.from} onChange={(v) => set({ from: v })} placeholder="2031-09-15T09:00:00Z" />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <FilterText id="sessions-filter-startsAt-max" label="Starts at to" value={draft.to} onChange={(v) => set({ to: v })} placeholder="2031-09-16T00:00:00Z" />
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <MultiSelectField
            id="sessions-filter-tracks"
            label="Tracks"
            value={draft.tracks}
            onChange={(v) => set({ tracks: v })}
            options={TRACKS.map((t) => ({ value: t, label: t }))}
            helper="Sessions with every track picked"
          />
        </Grid>
        <Grid size={{ xs: 12, md: 6 }} sx={{ display: "flex", alignItems: "flex-end", justifyContent: "flex-end" }}>
          <Stack direction="row" spacing={1}>
            <Button
              type="button"
              color="inherit"
              data-testid="sessions-clear-filters"
              onClick={() => {
                reset(emptyFilters);
                navigate("/sessions");
              }}
            >
              Clear
            </Button>
            <Button type="submit" variant="contained">
              Apply
            </Button>
          </Stack>
        </Grid>
      </Grid>
      <datalist id="room-options">
        {(rooms.data ?? []).map((r) => (
          <option key={r.id} value={r.id} label={r.name} />
        ))}
      </datalist>
      <datalist id="speaker-options">
        {(speakers.data ?? []).map((s) => (
          <option key={s.id} value={s.id} label={s.fullName} />
        ))}
      </datalist>
      <datalist id="level-options">
        {LEVELS.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      <datalist id="status-options">
        {STATUSES.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </Paper>
  );
}

const ellipsis = { maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

export function SessionsList() {
  const { query } = useLocation();
  const applied = filtersFromQuery(query);
  const page = Math.max(1, Number.parseInt(query.get("page") ?? "1", 10) || 1);
  const api = filtersToQuery({ ...applied, from: applied.from && normaliseTime(applied.from), to: applied.to && normaliseTime(applied.to) });
  api.delete("page");
  api.set("limit", String(PAGE_SIZE));
  api.set("offset", String((page - 1) * PAGE_SIZE));
  const sessions = useQuery(q.sessions(api.toString()));
  const { rooms, speakers, roomName, speakerName } = useLookups();
  const filtered = filtersToQuery(applied).toString() !== "";
  const pages = Math.max(1, Math.ceil((sessions.data?.total ?? 0) / PAGE_SIZE));

  const goPage = (p: number) => navigate(`/sessions?${filtersToQuery(applied, p)}`);

  return (
    <Page
      title="Sessions"
      actions={
        <LinkButton to="/sessions/new" variant="contained" data-testid="sessions-new">
          New
        </LinkButton>
      }
    >
      <SessionFilters applied={applied} />
      {sessions.isPending || rooms.isPending || speakers.isPending ? (
        <Loading />
      ) : sessions.isError ? (
        <ErrorAlert testId="sessions-alert" error={sessions.error} />
      ) : sessions.data.items.length === 0 ? (
        <Box aria-busy={sessions.isPlaceholderData ? "true" : undefined}>
          <EmptyState
            testId="sessions-empty"
            message={filtered ? "No sessions match these filters." : page > 1 ? "There are no sessions on this page." : "No sessions yet. Add rooms and speakers, then create the first session."}
            action={
              filtered || page > 1 ? (
                <Button variant="outlined" onClick={() => navigate("/sessions")}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        </Box>
      ) : (
        <Box aria-busy={sessions.isPlaceholderData ? "true" : undefined} sx={{ opacity: sessions.isPlaceholderData ? 0.6 : 1, transition: "opacity .2s" }}>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            {sessions.data.total} session{sessions.data.total === 1 ? "" : "s"}, in time order
          </Typography>
          <TableContainer component={Paper} variant="outlined" data-testid="sessions-table">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Title</TableCell>
                  <TableCell>Abstract</TableCell>
                  <TableCell>Room</TableCell>
                  <TableCell>Starts at</TableCell>
                  <TableCell>Ends at</TableCell>
                  <TableCell>Level</TableCell>
                  <TableCell>Tracks</TableCell>
                  <TableCell>Speakers</TableCell>
                  <TableCell>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {sessions.data.items.map((s) => (
                  <TableRow key={s.id} data-testid={`sessions-row-${s.id}`} hover sx={s.status === "cancelled" ? { "& td": { color: "text.disabled" } } : undefined}>
                    <TableCell>
                      <Link to={`/sessions/${s.id}`}>{s.title}</Link>
                    </TableCell>
                    <TableCell sx={ellipsis} title={s.abstract ?? undefined}>
                      {s.abstract ?? ""}
                    </TableCell>
                    <TableCell>{roomName.get(s.roomId) ?? s.roomId}</TableCell>
                    <TableCell sx={{ whiteSpace: "nowrap" }}>{s.startsAt}</TableCell>
                    <TableCell sx={{ whiteSpace: "nowrap" }}>{s.endsAt}</TableCell>
                    <TableCell>{s.level}</TableCell>
                    <TableCell>
                      <ChipList items={s.tracks} />
                    </TableCell>
                    <TableCell>
                      <ChipList items={s.speakerIds.map((id) => speakerName.get(id) ?? id)} />
                    </TableCell>
                    <TableCell>
                      <StatusChip status={s.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <Pagination testId="sessions-pagination" page={page} pages={pages} onPage={goPage} />
        </Box>
      )}
    </Page>
  );
}

/* ---------- detail ---------- */

const MOVE_LABEL: Record<(typeof MOVES)[number], string> = { publish: "Publish", cancel: "Cancel", reopen: "Reopen" };
const MOVE_ALLOWED: Record<(typeof MOVES)[number], Session["status"][]> = {
  publish: ["draft"],
  cancel: ["draft", "published"],
  reopen: ["cancelled"],
};

function SessionSpeakers({ session, onError }: { session: Session; onError: (e: unknown) => void }) {
  const { speakers, speakerName } = useLookups();
  const [pick, setPick] = useState("");
  const key = q.session(session.id).queryKey;
  const link = useMutation({
    mutationFn: ({ speakerId, add }: { speakerId: string; add: boolean }) =>
      api<Session>(add ? "PUT" : "DELETE", `/sessions/${session.id}/speakers/${speakerId}`),
    onMutate: async ({ speakerId, add }) => {
      onError(null);
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData(key);
      if (previous && previous.status !== "cancelled") {
        const ids = add
          ? previous.speakerIds.includes(speakerId) || previous.speakerIds.length >= 4
            ? previous.speakerIds
            : [...previous.speakerIds, speakerId]
          : previous.speakerIds.length > 1
            ? previous.speakerIds.filter((x) => x !== speakerId)
            : previous.speakerIds;
        queryClient.setQueryData(key, { ...previous, speakerIds: ids });
      }
      return { previous };
    },
    onError: (e, _v, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
      onError(e);
    },
    onSuccess: (s) => {
      queryClient.setQueryData(key, s);
      setPick("");
    },
    onSettled: () => refreshAll(),
  });
  const candidates = (speakers.data ?? []).filter((s) => !session.speakerIds.includes(s.id));
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, mb: 3 }}>
      <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
        Speakers on this session
      </Typography>
      <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1, mb: 2 }}>
        {session.speakerIds.map((id) => (
          <Chip
            key={id}
            label={speakerName.get(id) ?? id}
            component="a"
            clickable
            href={`/ui/speakers/${id}`}
            onClick={(e: MouseEvent) => {
              e.preventDefault();
              navigate(`/speakers/${id}`);
            }}
            onDelete={link.isPending ? undefined : () => link.mutate({ speakerId: id, add: false })}
          />
        ))}
      </Stack>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { sm: "center" } }}>
        <TextField
          select
          size="small"
          id="session-add-speaker"
          label="Add speaker"
          value={pick}
          onChange={(e) => setPick(e.target.value)}
          sx={{ minWidth: 260 }}
          slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
        >
          <option value=""></option>
          {candidates.map((s) => (
            <option key={s.id} value={s.id}>
              {s.fullName}
            </option>
          ))}
        </TextField>
        <Button variant="outlined" disabled={!pick || link.isPending} onClick={() => link.mutate({ speakerId: pick, add: true })}>
          Add
        </Button>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        One to four speakers. A speaker can't be in two sessions at once.
      </Typography>
    </Paper>
  );
}

export function SessionDetail({ id }: { id: string }) {
  const session = useQuery(q.session(id));
  const { rooms, speakers, roomName, speakerName } = useLookups();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/sessions/${id}`),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["sessions", id] });
      void refreshAll();
      navigate("/sessions");
    },
    onError: setError,
    onSettled: () => setConfirm(false),
  });
  const move = useMutation({
    mutationFn: (m: string) => api<Session>("POST", `/sessions/${id}/${m}`),
    onMutate: () => setError(null),
    onSuccess: (s) => {
      queryClient.setQueryData(q.session(id).queryKey, s);
      void refreshAll();
    },
    onError: setError,
  });

  if (session.isPending || (session.isSuccess && (rooms.isPending || speakers.isPending))) return <Loading />;
  if (session.isError)
    return (
      <Page title="Session">
        <ErrorAlert testId="sessions-alert" error={session.error} />
      </Page>
    );
  const s = session.data;
  return (
    <Page
      title={s.title}
      actions={
        <>
          {MOVES.map((m) => (
            <Button
              key={m}
              data-testid={`sessions-action-${m}`}
              variant={MOVE_ALLOWED[m].includes(s.status) ? "contained" : "outlined"}
              color={m === "cancel" ? "warning" : m === "publish" ? "success" : "primary"}
              disabled={move.isPending}
              onClick={() => move.mutate(m)}
            >
              {MOVE_LABEL[m]}
            </Button>
          ))}
          <LinkButton to={`/sessions/${id}/edit`} variant="outlined" data-testid="sessions-edit">
            Edit
          </LinkButton>
          <Button variant="outlined" color="error" data-testid="sessions-delete" onClick={() => setConfirm(true)}>
            Delete
          </Button>
        </>
      }
    >
      <ErrorAlert testId="sessions-alert" error={error} />
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        {formatRange(s.startsAt, s.endsAt)} · {roomName.get(s.roomId) ?? ""}
      </Typography>
      <DetailList
        testId="sessions-detail"
        items={[
          ["Id", s.id],
          ["Title", s.title],
          ["Abstract", <Markdown text={s.abstract} />],
          ["Room", roomName.get(s.roomId) ?? s.roomId],
          ["Starts at", s.startsAt],
          ["Ends at", s.endsAt],
          ["Level", s.level],
          ["Tracks", <ChipList items={s.tracks} />],
          ["Speakers", <ChipList items={s.speakerIds.map((x) => speakerName.get(x) ?? x)} />],
          ["Status", <StatusChip status={s.status} />],
        ]}
      />
      <SessionSpeakers session={s} onError={setError} />
      <ConfirmDialog
        open={confirm}
        title="Delete this session?"
        message={`"${s.title}" will be removed from the programme. To keep it on record, cancel it instead.`}
        confirmTestId="sessions-confirm-delete"
        pending={del.isPending}
        onConfirm={() => del.mutate()}
        onClose={() => setConfirm(false)}
      />
    </Page>
  );
}

/* ---------- form ---------- */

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

export function SessionForm({ id }: { id?: string }) {
  const form = useFormStore<SessionDraft>({ title: "", abstract: "", roomId: "", startsAt: "", endsAt: "", level: "", tracks: [], speakerIds: [] });
  const existing = useQuery({ ...q.session(id ?? ""), enabled: Boolean(id) });
  const { rooms, speakers } = useLookups();
  useEffect(() => {
    const d = existing.data;
    if (d && !form.loaded)
      form.load({
        title: d.title,
        abstract: d.abstract ?? "",
        roomId: d.roomId,
        startsAt: d.startsAt,
        endsAt: d.endsAt,
        level: d.level,
        tracks: d.tracks,
        speakerIds: d.speakerIds,
      });
  }, [existing.data, form]);

  const save = useMutation({
    mutationFn: (body: unknown) => (id ? api<Session>("PATCH", `/sessions/${id}`, body) : api<Session>("POST", "/sessions", body)),
    onSuccess: (s) => {
      queryClient.setQueryData(q.session(s.id).queryKey, s);
      void refreshAll();
      navigate(`/sessions/${s.id}`);
    },
    onError: (e) => form.fail({}, e instanceof ApiError ? e.message : String(e)),
  });

  const submit = () => {
    const v = form.values;
    const body = {
      ...v,
      level: v.level || undefined,
      roomId: v.roomId || undefined,
      startsAt: v.startsAt.trim() ? normaliseTime(v.startsAt) : undefined,
      endsAt: v.endsAt.trim() ? normaliseTime(v.endsAt) : undefined,
    };
    const parsed = sessionCreateSchema.safeParse(body);
    if (!parsed.success) {
      form.fail(fieldErrors(parsed.error));
      return;
    }
    form.fail({});
    save.mutate({ ...parsed.data, abstract: parsed.data.abstract ?? null });
  };

  if ((id && (existing.isPending || (existing.data && !form.loaded))) || rooms.isPending || speakers.isPending) return <Loading />;
  if (id && existing.isError)
    return (
      <Page title="Edit session">
        <ErrorAlert testId="sessions-alert" error={existing.error} />
      </Page>
    );
  const v = form.values;
  const e = form.errors;
  return (
    <Page title={id ? "Edit session" : "New session"}>
      <ErrorAlert testId="sessions-alert" error={rooms.error ?? speakers.error} />
      {existing.data?.status === "cancelled" && (
        <Typography color="warning.main" sx={{ mb: 2 }}>
          This session is cancelled. Reopen it before changing it.
        </Typography>
      )}
      <FormShell
        path="sessions"
        onSubmit={submit}
        formError={form.formError}
        submitLabel={id ? "Save" : "Create"}
        pending={save.isPending}
        cancelTo={id ? `/sessions/${id}` : "/sessions"}
      >
        <FormField path="sessions" field="title" label="Title" required value={v.title} onChange={(x) => form.set("title", x)} error={e.title} />
        <FormField
          path="sessions"
          field="abstract"
          label="Abstract"
          multiline
          value={v.abstract}
          onChange={(x) => form.set("abstract", x)}
          error={e.abstract}
          helper={`Markdown, up to 5000 characters (${v.abstract.length}/5000). Needed before publishing.`}
        />
        <SelectField
          path="sessions"
          field="roomId"
          label="Room"
          required
          value={v.roomId}
          onChange={(x) => form.set("roomId", x)}
          error={e.roomId}
          options={(rooms.data ?? []).map((r) => ({ value: r.id, label: r.name }))}
        />
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <FormField
            path="sessions"
            field="startsAt"
            label="Starts at"
            required
            value={v.startsAt}
            onChange={(x) => form.set("startsAt", x)}
            error={e.startsAt}
            placeholder="2031-09-15T09:30:00Z"
            helper="With a zone (Z or +01:00); without one, your local time"
          />
          <FormField
            path="sessions"
            field="endsAt"
            label="Ends at"
            required
            value={v.endsAt}
            onChange={(x) => form.set("endsAt", x)}
            error={e.endsAt}
            placeholder="2031-09-15T10:30:00Z"
            helper="15 minutes to 3 hours after the start"
          />
        </Stack>
        <SelectField
          path="sessions"
          field="level"
          label="Level"
          required
          value={v.level}
          onChange={(x) => form.set("level", x)}
          error={e.level}
          options={LEVELS.map((l) => ({ value: l, label: l }))}
        />
        <MultiSelectField
          id="sessions-field-tracks"
          label="Tracks"
          required
          value={v.tracks}
          onChange={(x) => form.set("tracks", x)}
          error={e.tracks}
          helper="One to three tracks (Ctrl/⌘-click to pick several)"
          options={TRACKS.map((t) => ({ value: t, label: t }))}
        />
        <MultiSelectField
          id="sessions-field-speakerIds"
          label="Speakers"
          required
          value={v.speakerIds}
          onChange={(x) => form.set("speakerIds", x)}
          error={e.speakerIds}
          helper="One to four speakers (Ctrl/⌘-click to pick several)"
          options={(speakers.data ?? []).map((s) => ({ value: s.id, label: s.fullName }))}
        />
      </FormShell>
    </Page>
  );
}
