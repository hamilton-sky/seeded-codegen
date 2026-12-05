import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { LEVELS, STATUSES, TRACKS, checkTimes, sessionCreateSchema } from "../../shared/sessions.ts";
import type { Page, Session } from "../../shared/sessions.ts";
import type { Room } from "../../shared/rooms.ts";
import type { Speaker } from "../../shared/speakers.ts";
import { api, errorMessage, fieldErrors, queryClient } from "../api.ts";
import {
  Busy,
  Chips,
  ConfirmDelete,
  DataTable,
  DetailList,
  ErrorAlert,
  FormCard,
  LinkButton,
  Markdown,
  MultiSelectInput,
  PageHeader,
  SelectInput,
  TextInput,
} from "../components.tsx";
import type { Column } from "../components.tsx";
import { RouterLink, navigate, useLocation } from "../router.tsx";
import { emptySessionFilters, useSessionFilterStore, useSessionPageStore } from "../stores.ts";
import type { SessionFilters } from "../stores.ts";
import { useRooms } from "./rooms.tsx";
import { useSpeakers } from "./speakers.tsx";

const PAGE_SIZE = 20;

const statusColor = (s: string) => (s === "published" ? "success" : s === "cancelled" ? "default" : "warning");

export function sessionColumns(rooms: Room[], speakers: Speaker[], withSpeakers: boolean): Column<Session>[] {
  const roomName = (id: string) => rooms.find((r) => r.id === id)?.name ?? id;
  const speakerName = (id: string) => speakers.find((s) => s.id === id)?.fullName ?? id;
  const cols: Column<Session>[] = [
    { label: "Title", render: (s) => <RouterLink to={`/ui/sessions/${s.id}`}>{s.title}</RouterLink> },
    { label: "Abstract", render: (s) => s.abstract ?? "", clip: true },
    { label: "Room", render: (s) => roomName(s.roomId) },
    { label: "Starts at", render: (s) => s.startsAt },
    { label: "Ends at", render: (s) => s.endsAt },
    { label: "Level", render: (s) => s.level },
    { label: "Tracks", render: (s) => <Chips values={s.tracks} /> },
  ];
  if (withSpeakers) cols.push({ label: "Speakers", render: (s) => <Chips values={s.speakerIds.map(speakerName)} /> });
  cols.push({ label: "Status", render: (s) => s.status });
  return cols;
}

function parseFilters(search: URLSearchParams): SessionFilters {
  return {
    q: search.get("q") ?? "",
    roomId: search.get("roomId") ?? "",
    speakerIds: search.get("speakerIds") ?? "",
    tracks: search.getAll("tracks"),
    level: search.get("level") ?? "",
    status: search.get("status") ?? "",
    startsFrom: search.get("startsAt.gte") ?? "",
    startsBefore: search.get("startsAt.lt") ?? "",
  };
}

function filterParams(f: SessionFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.roomId.trim()) p.set("roomId", f.roomId.trim());
  if (f.speakerIds.trim()) p.set("speakerIds", f.speakerIds.trim());
  for (const t of f.tracks) p.append("tracks", t);
  if (f.level.trim()) p.set("level", f.level.trim());
  if (f.status.trim()) p.set("status", f.status.trim());
  if (f.startsFrom.trim()) p.set("startsAt.gte", f.startsFrom.trim());
  if (f.startsBefore.trim()) p.set("startsAt.lt", f.startsBefore.trim());
  return p;
}

function FilterText({ id, label, value, onChange, type = "text" }: { id: string; label: string; value: string; onChange: (v: string) => void; type?: string }) {
  return (
    <TextField
      id={id}
      label={label}
      type={type}
      size="small"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      fullWidth
      slotProps={{ htmlInput: { "data-testid": id } }}
    />
  );
}

export function SessionsList() {
  const { search, href } = useLocation();
  const applied = parseFilters(search);
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const draft = useSessionFilterStore((s) => s.draft);
  const setDraft = useSessionFilterStore((s) => s.set);
  const resetDraft = useSessionFilterStore((s) => s.reset);
  useEffect(() => {
    resetDraft(parseFilters(new URL(href, window.location.origin).searchParams));
  }, [href, resetDraft]);

  const params = filterParams(applied);
  const hasFilters = params.toString() !== "";
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String((page - 1) * PAGE_SIZE));
  const apiQuery = params.toString();
  const list = useQuery({
    queryKey: ["sessions", "list", apiQuery],
    queryFn: () => api<Page<Session>>("GET", `/sessions?${apiQuery}`),
    placeholderData: keepPreviousData,
  });
  const rooms = useRooms();
  const speakers = useSpeakers();

  const go = (f: SessionFilters, p: number) => {
    const q = filterParams(f);
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    navigate(s ? `/ui/sessions?${s}` : "/ui/sessions");
  };
  const clear = () => {
    resetDraft(emptySessionFilters);
    navigate("/ui/sessions");
  };
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / PAGE_SIZE)) : 1;
  const loading = list.isPending || (list.isPlaceholderData && list.isFetching);

  return (
    <>
      <PageHeader title="Sessions" actions={<LinkButton to="/ui/sessions/new" testId="sessions-new">New</LinkButton>} />
      <Paper variant="outlined" sx={{ p: 2, mb: 3 }}>
        <form
          role="search"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            go(draft, 1);
          }}
        >
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "repeat(4, 1fr)" } }}>
            <Box sx={{ gridColumn: { sm: "1 / -1" } }}>
              <FilterText id="sessions-search" label="Search" type="search" value={draft.q} onChange={(v) => setDraft({ q: v })} />
            </Box>
            <FilterText id="sessions-filter-roomId" label="Room" value={draft.roomId} onChange={(v) => setDraft({ roomId: v })} />
            <FilterText id="sessions-filter-speakerIds" label="Speakers" value={draft.speakerIds} onChange={(v) => setDraft({ speakerIds: v })} />
            <FilterText id="sessions-filter-level" label="Level" value={draft.level} onChange={(v) => setDraft({ level: v })} />
            <FilterText id="sessions-filter-status" label="Status" value={draft.status} onChange={(v) => setDraft({ status: v })} />
            <FilterText id="sessions-filter-startsAt-min" label="Starts at from" value={draft.startsFrom} onChange={(v) => setDraft({ startsFrom: v })} />
            <FilterText id="sessions-filter-startsAt-max" label="Starts at to" value={draft.startsBefore} onChange={(v) => setDraft({ startsBefore: v })} />
            <Box sx={{ gridColumn: { md: "span 2" } }}>
              <MultiSelectInput
                path="sessions"
                field="tracks"
                idOverride="sessions-filter-tracks"
                label="Tracks"
                value={draft.tracks}
                onChange={(v) => setDraft({ tracks: v })}
                options={TRACKS.map((t) => ({ value: t, label: t }))}
              />
            </Box>
          </Box>
          <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
            <Button type="submit" variant="contained">
              Apply
            </Button>
            <Button type="button" onClick={clear} data-testid="sessions-clear-filters">
              Clear
            </Button>
          </Stack>
        </form>
      </Paper>
      {list.isError ? (
        <ErrorAlert testId="sessions-alert" message={errorMessage(list.error)} />
      ) : loading || !list.data ? (
        <Busy />
      ) : list.data.items.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center" }} data-testid="sessions-empty">
          {hasFilters ? (
            <>
              <Typography sx={{ mb: 2 }}>No sessions match these filters.</Typography>
              <Button variant="outlined" onClick={clear}>
                Clear filters
              </Button>
            </>
          ) : page > 1 ? (
            <>
              <Typography sx={{ mb: 2 }}>There are no sessions on this page.</Typography>
              <Button variant="outlined" onClick={() => go(applied, 1)}>
                First page
              </Button>
            </>
          ) : (
            <>
              <Typography sx={{ mb: 2 }}>No sessions yet.</Typography>
              <LinkButton to="/ui/sessions/new" variant="outlined">Add a session</LinkButton>
            </>
          )}
        </Paper>
      ) : (
        <>
          <DataTable path="sessions" rows={list.data.items} columns={sessionColumns(rooms.data ?? [], speakers.data ?? [], true)} />
          <Stack
            direction="row"
            spacing={2}
            data-testid="sessions-pagination"
            sx={{ mt: 2, alignItems: "center", justifyContent: "center" }}
          >
            <Button disabled={page <= 1} onClick={() => go(applied, page - 1)}>
              Previous
            </Button>
            <Typography className="pf-pagination-status">{`Page ${page} of ${pages}`}</Typography>
            <Typography variant="body2" color="text.secondary">{`${list.data.total} sessions`}</Typography>
            <Button disabled={page >= pages} onClick={() => go(applied, page + 1)}>
              Next
            </Button>
          </Stack>
        </>
      )}
    </>
  );
}

const ACTIONS = [
  { action: "publish", label: "Publish" },
  { action: "cancel", label: "Cancel" },
  { action: "reopen", label: "Reopen" },
] as const;

export function SessionDetail({ id }: { id: string }) {
  const path = `/sessions/${encodeURIComponent(id)}`;
  const session = useQuery({ queryKey: ["sessions", id], queryFn: () => api<Session>("GET", path) });
  const rooms = useRooms();
  const speakers = useSpeakers();
  const pick = useSessionPageStore((s) => s.pick);
  const setPick = useSessionPageStore((s) => s.setPick);
  const [confirm, setConfirm] = useState(false);
  const afterChange = (s: Session) => {
    queryClient.setQueryData(["sessions", id], s);
    void queryClient.invalidateQueries({ predicate: (q) => !(q.queryKey[0] === "sessions" && q.queryKey[1] === id) });
  };
  const move = useMutation({
    mutationFn: (action: string) => api<Session>("POST", `${path}/${action}`),
    onSuccess: afterChange,
  });
  const link = useMutation({
    mutationFn: (v: { speakerId: string; add: boolean }) =>
      api<Session>(v.add ? "PUT" : "DELETE", `${path}/speakers/${encodeURIComponent(v.speakerId)}`),
    onSuccess: (s) => {
      setPick("");
      afterChange(s);
    },
  });
  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", path),
    onSuccess: () => {
      setConfirm(false);
      queryClient.removeQueries({ queryKey: ["sessions", id] });
      void queryClient.invalidateQueries();
      navigate("/ui/sessions");
    },
    onError: () => setConfirm(false),
  });

  if (session.isPending) return <Busy />;
  if (session.isError) return <ErrorAlert testId="sessions-alert" message={errorMessage(session.error)} />;
  const s = session.data;
  const roomName = rooms.data?.find((r) => r.id === s.roomId)?.name ?? s.roomId;
  const speakerName = (sid: string) => speakers.data?.find((x) => x.id === sid)?.fullName ?? sid;
  const lastError = [move, link, remove].find((m) => m.isError)?.error;
  const candidates = (speakers.data ?? []).filter((x) => !s.speakerIds.includes(x.id));
  return (
    <>
      <PageHeader
        title={
          <>
            {s.title}{" "}
            <Chip label={s.status} color={statusColor(s.status)} size="small" sx={{ verticalAlign: "middle", ml: 1 }} />
          </>
        }
        actions={
          <>
            {ACTIONS.map((a) => (
              <Button
                key={a.action}
                variant="outlined"
                data-testid={`sessions-action-${a.action}`}
                disabled={move.isPending}
                onClick={() => {
                  link.reset();
                  remove.reset();
                  move.mutate(a.action);
                }}
              >
                {a.label}
              </Button>
            ))}
            <LinkButton to={`/ui/sessions/${s.id}/edit`} testId="sessions-edit">Edit</LinkButton>
            <Button variant="outlined" color="error" data-testid="sessions-delete" onClick={() => setConfirm(true)}>
              Delete
            </Button>
          </>
        }
      />
      <ErrorAlert testId="sessions-alert" message={lastError ? errorMessage(lastError) : null} />
      <DetailList
        testId="sessions-detail"
        items={[
          ["Id", s.id],
          ["Title", s.title],
          ["Abstract", s.abstract ? <Markdown text={s.abstract} /> : ""],
          ["Room", roomName],
          ["Starts at", s.startsAt],
          ["Ends at", s.endsAt],
          ["Level", s.level],
          ["Tracks", <Chips values={s.tracks} />],
          ["Speakers", <Chips values={s.speakerIds.map(speakerName)} />],
          ["Status", s.status],
        ]}
      />
      <Typography variant="h5" component="h2" sx={{ mb: 2 }}>
        Speakers
      </Typography>
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack spacing={1} sx={{ mb: 2 }}>
          {s.speakerIds.map((sid) => (
            <Stack key={sid} direction="row" spacing={2} sx={{ alignItems: "center" }}>
              <Box sx={{ flexGrow: 1 }}>
                <RouterLink to={`/ui/speakers/${sid}`}>{speakerName(sid)}</RouterLink>
              </Box>
              <Button
                size="small"
                color="error"
                disabled={link.isPending}
                onClick={() => {
                  move.reset();
                  link.mutate({ speakerId: sid, add: false });
                }}
              >
                Remove
              </Button>
            </Stack>
          ))}
        </Stack>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ alignItems: { sm: "flex-end" } }}>
          <Box sx={{ flexGrow: 1 }}>
            <SelectInput
              path="sessions"
              field="addSpeaker"
              label="Add speaker"
              value={pick}
              onChange={setPick}
              options={candidates.map((c) => ({ value: c.id, label: c.fullName }))}
            />
          </Box>
          <Button
            variant="contained"
            disabled={!pick || link.isPending}
            onClick={() => {
              move.reset();
              link.mutate({ speakerId: pick, add: true });
            }}
          >
            Add speaker
          </Button>
        </Stack>
      </Paper>
      <ConfirmDelete
        path="sessions"
        open={confirm}
        name={s.title}
        busy={remove.isPending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}

export function SessionForm({ id }: { id?: string }) {
  const session = useQuery({
    queryKey: ["sessions", id],
    queryFn: () => api<Session>("GET", `/sessions/${encodeURIComponent(id ?? "")}`),
    enabled: Boolean(id),
  });
  if (id && session.isPending) return <Busy />;
  if (id && session.isError) return <ErrorAlert testId="sessions-alert" message={errorMessage(session.error)} />;
  return <SessionFormInner key={id ?? "new"} session={id ? session.data : undefined} />;
}

function normalizeTime(value: string): string {
  const v = value.trim();
  return /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(v) ? `${v}Z` : v;
}

function SessionFormInner({ session }: { session?: Session }) {
  const rooms = useRooms();
  const speakers = useSpeakers();
  const [title, setTitle] = useState(session?.title ?? "");
  const [abstract, setAbstract] = useState(session?.abstract ?? "");
  const [roomId, setRoomId] = useState(session?.roomId ?? "");
  const [startsAt, setStartsAt] = useState(session?.startsAt ?? "");
  const [endsAt, setEndsAt] = useState(session?.endsAt ?? "");
  const [level, setLevel] = useState<string>(session?.level ?? "");
  const [tracks, setTracks] = useState<string[]>(session?.tracks ?? []);
  const [speakerIds, setSpeakerIds] = useState<string[]>(session?.speakerIds ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: unknown) =>
      session
        ? api<Session>("PATCH", `/sessions/${encodeURIComponent(session.id)}`, body)
        : api<Session>("POST", "/sessions", body),
    onSuccess: (saved) => {
      queryClient.setQueryData(["sessions", saved.id], saved);
      void queryClient.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === "sessions" && q.queryKey[1] === saved.id),
      });
      navigate(`/ui/sessions/${saved.id}`);
    },
  });
  const submit = () => {
    const values = {
      title,
      abstract: abstract.trim() ? abstract : null,
      roomId,
      startsAt: normalizeTime(startsAt),
      endsAt: normalizeTime(endsAt),
      level,
      tracks,
      speakerIds,
    };
    const checked = fieldErrors(sessionCreateSchema, values);
    const errs: Record<string, string> = checked.errors ? { ...checked.errors } : {};
    if (!errs.startsAt && !errs.endsAt) {
      const t = checkTimes(new Date(values.startsAt), new Date(values.endsAt));
      if (t) errs.endsAt = t;
    }
    if (Object.keys(errs).length || !checked.data) {
      setErrors(errs);
      return;
    }
    setErrors({});
    save.mutate(checked.data);
  };
  const help = "A date-time with a zone, like 2031-09-15T09:30:00Z (UTC when none is given)";
  return (
    <>
      <PageHeader title={session ? `Edit ${session.title}` : "New session"} />
      <Box sx={{ maxWidth: 760 }}>
        <FormCard
          path="sessions"
          submitLabel={session ? "Save" : "Create"}
          formError={save.isError ? errorMessage(save.error) : errors._form ?? null}
          busy={save.isPending}
          onSubmit={submit}
          onCancel={() => navigate(session ? `/ui/sessions/${session.id}` : "/ui/sessions")}
        >
          <TextInput path="sessions" field="title" label="Title" value={title} onChange={setTitle} error={errors.title} />
          <TextInput
            path="sessions"
            field="abstract"
            label="Abstract"
            multiline
            value={abstract}
            onChange={setAbstract}
            error={errors.abstract}
            helper="Markdown, up to 5000 characters. Needed before publishing."
          />
          <SelectInput
            path="sessions"
            field="roomId"
            label="Room"
            value={roomId}
            onChange={setRoomId}
            error={errors.roomId}
            options={(rooms.data ?? []).map((r) => ({ value: r.id, label: r.name }))}
          />
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
            <TextInput path="sessions" field="startsAt" label="Starts at" value={startsAt} onChange={setStartsAt} error={errors.startsAt} helper={help} />
            <TextInput path="sessions" field="endsAt" label="Ends at" value={endsAt} onChange={setEndsAt} error={errors.endsAt} helper={help} />
          </Box>
          <SelectInput
            path="sessions"
            field="level"
            label="Level"
            value={level}
            onChange={setLevel}
            error={errors.level}
            options={LEVELS.map((l) => ({ value: l, label: l }))}
          />
          <MultiSelectInput
            path="sessions"
            field="tracks"
            label="Tracks"
            value={tracks}
            onChange={setTracks}
            error={errors.tracks}
            options={TRACKS.map((t) => ({ value: t, label: t }))}
          />
          <MultiSelectInput
            path="sessions"
            field="speakerIds"
            label="Speakers"
            value={speakerIds}
            onChange={setSpeakerIds}
            error={errors.speakerIds}
            options={(speakers.data ?? []).map((s) => ({ value: s.id, label: s.fullName }))}
          />
        </FormCard>
      </Box>
    </>
  );
}

export const SESSION_STATUSES = STATUSES;
