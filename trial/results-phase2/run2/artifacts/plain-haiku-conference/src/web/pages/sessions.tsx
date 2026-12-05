import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from "react-router";
import {
  Alert,
  Box,
  Button,
  Chip,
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
import { roomsQuery, speakersQuery } from "../queries.ts";
import { invalidateAll } from "../queryClient.ts";
import { LEVELS, STATUSES, TRACKS } from "../../shared/common.ts";
import { sessionCreateSchema } from "../../shared/sessions.ts";
import type { Page, Session } from "../../shared/types.ts";
import {
  AlertBox,
  Busy,
  ConfirmDialog,
  DetailList,
  EmptyState,
  MultiSelectInput,
  PageFrame,
  SelectInput,
  TextInput,
  errorsFrom,
  messageOf,
} from "../ui.tsx";
import {
  filtersToParams,
  paramsToFilters,
  useSessionFilters,
} from "../filters.ts";

const PAGE_SIZE = 20;

// The query string for GET /sessions, built from the filters applied in the URL.
function buildQuery(applied: string, page: number): string {
  const src = new URLSearchParams(applied);
  const out = new URLSearchParams();
  for (const key of ["q", "roomId", "speakerIds", "level", "status"]) {
    const value = src.get(key);
    if (value) out.set(key, value);
  }
  for (const track of src.getAll("tracks")) out.append("tracks", track);
  const from = src.get("from");
  if (from) out.set("startsAt.gte", from);
  const to = src.get("to");
  if (to) out.set("startsAt.lt", to);
  out.set("limit", String(PAGE_SIZE));
  out.set("offset", String((page - 1) * PAGE_SIZE));
  return out.toString();
}

export function SessionsList() {
  const [params, setParams] = useSearchParams();
  const filters = useSessionFilters();
  const rooms = useQuery(roomsQuery);
  const speakers = useQuery(speakersQuery);

  const applied = params.toString();
  const page = Math.max(1, Number(params.get("page")) || 1);
  const hasFilters = [...params.keys()].some((key) => key !== "page");

  // The draft form follows the URL, so a freshly opened filtered page shows its filters.
  useEffect(() => {
    useSessionFilters.setState(paramsToFilters(new URLSearchParams(applied)));
  }, [applied]);

  const query = buildQuery(applied, page);
  const list = useQuery({
    queryKey: ["sessions", "list", query],
    queryFn: () => api<Page<Session>>("GET", `/sessions?${query}`),
  });

  const roomNames = new Map((rooms.data?.items ?? []).map((r) => [r.id, r.name] as const));
  const speakerNames = new Map((speakers.data?.items ?? []).map((s) => [s.id, s.fullName] as const));
  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    setParams(filtersToParams(useSessionFilters.getState()));
  }

  function clearFilters() {
    useSessionFilters.getState().reset();
    setParams(new URLSearchParams());
  }

  function goTo(next: number) {
    const target = new URLSearchParams(params);
    target.set("page", String(next));
    setParams(target);
  }

  return (
    <PageFrame
      title="Sessions"
      actions={
        <Button variant="contained" component={RouterLink} to="/sessions/new" data-testid="sessions-new">
          New
        </Button>
      }
    >
      <Box component="form" role="search" onSubmit={applyFilters} sx={{ mb: 3 }}>
        <Stack spacing={2}>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" }, gap: 2 }}>
            <TextInput
              id="sessions-search"
              label="Search"
              type="search"
              value={filters.q}
              onChange={(v) => filters.patch({ q: v })}
            />
            <SelectInput id="sessions-filter-roomId" label="Room" value={filters.roomId} onChange={(v) => filters.patch({ roomId: v })}>
              <option value="">Any</option>
              {(rooms.data?.items ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </SelectInput>
            <SelectInput id="sessions-filter-speakerIds" label="Speaker" value={filters.speakerIds} onChange={(v) => filters.patch({ speakerIds: v })}>
              <option value="">Any</option>
              {(speakers.data?.items ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName}
                </option>
              ))}
            </SelectInput>
            <MultiSelectInput id="sessions-filter-tracks" label="Tracks" values={filters.tracks} onChange={(v) => filters.patch({ tracks: v })}>
              {TRACKS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </MultiSelectInput>
            <SelectInput id="sessions-filter-level" label="Level" value={filters.level} onChange={(v) => filters.patch({ level: v })}>
              <option value="">Any</option>
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </SelectInput>
            <SelectInput id="sessions-filter-status" label="Status" value={filters.status} onChange={(v) => filters.patch({ status: v })}>
              <option value="">Any</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </SelectInput>
            <TextInput
              id="sessions-filter-startsAt-min"
              label="Starts at from"
              value={filters.from}
              placeholder="2031-09-15T09:00:00Z"
              onChange={(v) => filters.patch({ from: v })}
            />
            <TextInput
              id="sessions-filter-startsAt-max"
              label="Starts at to"
              value={filters.to}
              placeholder="2031-09-15T18:00:00Z"
              onChange={(v) => filters.patch({ to: v })}
            />
          </Box>
          <Stack direction="row" spacing={1}>
            <Button type="submit" variant="contained">
              Apply
            </Button>
            <Button type="button" data-testid="sessions-clear-filters" onClick={clearFilters}>
              Clear
            </Button>
          </Stack>
        </Stack>
      </Box>

      {list.isPending ? <Busy /> : null}
      <AlertBox testId="sessions-alert" error={list.error} />
      {!list.isPending && !list.error ? (
        <>
          {items.length === 0 ? (
            <EmptyState testId="sessions-empty">
              {hasFilters ? "No sessions match these filters." : "No sessions yet."}
              {hasFilters ? (
                <Box sx={{ mt: 1 }}>
                  <Button onClick={clearFilters}>Clear filters</Button>
                </Box>
              ) : null}
            </EmptyState>
          ) : (
            <TableContainer>
              <Table data-testid="sessions-table" size="small">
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
                  {items.map((s) => (
                    <TableRow key={s.id} data-testid={`sessions-row-${s.id}`}>
                      <TableCell>
                        <Link component={RouterLink} to={`/sessions/${s.id}`}>
                          {s.title}
                        </Link>
                      </TableCell>
                      <TableCell sx={{ maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {s.abstract ?? ""}
                      </TableCell>
                      <TableCell>{roomNames.get(s.roomId) ?? ""}</TableCell>
                      <TableCell>{s.startsAt}</TableCell>
                      <TableCell>{s.endsAt}</TableCell>
                      <TableCell>{s.level}</TableCell>
                      <TableCell>
                        {s.tracks.map((t) => (
                          <Chip key={t} label={t} size="small" sx={{ mr: 0.5, mb: 0.5 }} />
                        ))}
                      </TableCell>
                      <TableCell>
                        {s.speakerIds.map((sid) => (
                          <Chip key={sid} label={speakerNames.get(sid) ?? sid} size="small" sx={{ mr: 0.5, mb: 0.5 }} />
                        ))}
                      </TableCell>
                      <TableCell>{s.status}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
          <Box
            data-testid="sessions-pagination"
            sx={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 2, mt: 2 }}
          >
            <Button disabled={page <= 1} onClick={() => goTo(page - 1)}>
              Previous
            </Button>
            <Typography className="pf-pagination-status">{`Page ${page}`}</Typography>
            <Button disabled={page * PAGE_SIZE >= total} onClick={() => goTo(page + 1)}>
              Next
            </Button>
          </Box>
        </>
      ) : null}
    </PageFrame>
  );
}

export function SessionDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);

  const session = useQuery({
    queryKey: ["sessions", "item", id],
    queryFn: () => api<Session>("GET", `/sessions/${id}`),
  });
  const rooms = useQuery(roomsQuery);
  const speakers = useQuery(speakersQuery);

  const act = useMutation({
    mutationFn: (action: string) => api<Session>("POST", `/sessions/${id}/${action}`),
    onSuccess: (row) => {
      qc.setQueryData(["sessions", "item", id], row);
      invalidateAll();
    },
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/sessions/${id}`),
    onSuccess: () => {
      invalidateAll();
      navigate("/sessions");
    },
    onError: () => setConfirming(false),
  });

  if (session.isPending) {
    return (
      <PageFrame title="Session">
        <Busy />
      </PageFrame>
    );
  }
  if (session.error || !session.data) {
    return (
      <PageFrame title="Session">
        <AlertBox testId="sessions-alert" error={session.error ?? new Error("Session not found")} />
      </PageFrame>
    );
  }

  const s = session.data;
  const error = act.error ?? remove.error;
  const roomName = new Map((rooms.data?.items ?? []).map((r) => [r.id, r.name] as const));
  const speakerName = new Map((speakers.data?.items ?? []).map((x) => [x.id, x.fullName] as const));

  return (
    <PageFrame
      title={s.title}
      actions={
        <>
          {s.status === "draft" ? (
            <Button variant="contained" data-testid="sessions-action-publish" disabled={act.isPending} onClick={() => act.mutate("publish")}>
              Publish
            </Button>
          ) : null}
          {s.status !== "cancelled" ? (
            <Button variant="outlined" data-testid="sessions-action-cancel" disabled={act.isPending} onClick={() => act.mutate("cancel")}>
              Cancel
            </Button>
          ) : null}
          {s.status === "cancelled" ? (
            <Button variant="outlined" data-testid="sessions-action-reopen" disabled={act.isPending} onClick={() => act.mutate("reopen")}>
              Reopen
            </Button>
          ) : null}
          <Button variant="outlined" component={RouterLink} to={`/sessions/${id}/edit`} data-testid="sessions-edit">
            Edit
          </Button>
          <Button variant="outlined" color="error" data-testid="sessions-delete" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        </>
      }
    >
      <AlertBox testId="sessions-alert" error={error} />
      <DetailList
        testId="sessions-detail"
        rows={[
          ["Id", s.id],
          ["Title", s.title],
          ["Abstract", s.abstract ? <ReactMarkdown>{s.abstract}</ReactMarkdown> : null],
          ["Room", roomName.get(s.roomId) ?? ""],
          ["Starts at", s.startsAt],
          ["Ends at", s.endsAt],
          ["Level", s.level],
          ["Tracks", s.tracks.join(", ")],
          [
            "Speaker",
            <Stack key="speakers" direction="row" gap={0.5} flexWrap="wrap">
              {s.speakerIds.map((sid) => (
                <Chip key={sid} label={speakerName.get(sid) ?? sid} size="small" />
              ))}
            </Stack>,
          ],
          ["Status", s.status],
        ]}
      />
      {s.status === "cancelled" ? (
        <Alert severity="info" sx={{ mt: 3 }}>
          This session is cancelled. Reopen it to change it again.
        </Alert>
      ) : null}
      <ConfirmDialog
        open={confirming}
        title="Delete this session?"
        message="The session is removed for good."
        testId="sessions-confirm-delete"
        busy={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => remove.mutate()}
      />
    </PageFrame>
  );
}

interface SessionValues {
  title: string;
  abstract: string;
  roomId: string;
  startsAt: string;
  endsAt: string;
  level: string;
  tracks: string[];
  speakerIds: string[];
}

function valuesOf(s?: Session): SessionValues {
  if (!s) {
    return { title: "", abstract: "", roomId: "", startsAt: "", endsAt: "", level: "", tracks: [], speakerIds: [] };
  }
  return {
    title: s.title,
    abstract: s.abstract ?? "",
    roomId: s.roomId,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    level: s.level,
    tracks: s.tracks,
    speakerIds: s.speakerIds,
  };
}

function SessionFormView({ mode, initial }: { mode: "new" | "edit"; initial?: Session }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const rooms = useQuery(roomsQuery);
  const speakers = useQuery(speakersQuery);
  const [values, setValues] = useState<SessionValues>(() => valuesOf(initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      mode === "new"
        ? api<Session>("POST", "/sessions", body)
        : api<Session>("PATCH", `/sessions/${initial?.id ?? ""}`, body),
    onSuccess: (row) => {
      qc.setQueryData(["sessions", "item", row.id], row);
      invalidateAll();
      navigate(`/sessions/${row.id}`);
    },
    onError: (e) => setFormError(messageOf(e)),
  });

  // Wait for the room and speaker options, so the selects show the saved values.
  if (rooms.isPending || speakers.isPending) {
    return (
      <PageFrame title={mode === "new" ? "New session" : "Edit session"}>
        <Busy />
      </PageFrame>
    );
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const parsed = sessionCreateSchema.safeParse({
      title: values.title,
      abstract: values.abstract.trim() === "" ? null : values.abstract,
      roomId: values.roomId || undefined,
      startsAt: values.startsAt,
      endsAt: values.endsAt,
      level: values.level || undefined,
      tracks: values.tracks,
      speakerIds: values.speakerIds,
    });
    if (!parsed.success) {
      setErrors(errorsFrom(parsed.error.issues));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  const topError = formError ?? errors[""] ?? null;
  const set = (patch: Partial<SessionValues>) => setValues((v) => ({ ...v, ...patch }));

  return (
    <PageFrame title={mode === "new" ? "New session" : `Edit ${initial?.title ?? ""}`}>
      <Box component="form" onSubmit={submit} noValidate>
        <Stack spacing={2} sx={{ maxWidth: 720 }}>
          {topError ? <AlertBox testId="sessions-form-error" error={topError} /> : null}
          <TextInput id="sessions-field-title" label="Title" value={values.title} error={errors.title} onChange={(v) => set({ title: v })} />
          <TextInput id="sessions-field-abstract" label="Abstract" value={values.abstract} error={errors.abstract} onChange={(v) => set({ abstract: v })} />
          <SelectInput id="sessions-field-roomId" label="Room" value={values.roomId} error={errors.roomId} onChange={(v) => set({ roomId: v })}>
            <option value="">Choose a room</option>
            {(rooms.data?.items ?? []).map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </SelectInput>
          <TextInput
            id="sessions-field-startsAt"
            label="Starts at"
            value={values.startsAt}
            placeholder="2031-09-15T09:30:00Z"
            error={errors.startsAt}
            onChange={(v) => set({ startsAt: v })}
          />
          <TextInput
            id="sessions-field-endsAt"
            label="Ends at"
            value={values.endsAt}
            placeholder="2031-09-15T10:30:00Z"
            error={errors.endsAt}
            onChange={(v) => set({ endsAt: v })}
          />
          <SelectInput id="sessions-field-level" label="Level" value={values.level} error={errors.level} onChange={(v) => set({ level: v })}>
            <option value="">Choose a level</option>
            {LEVELS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </SelectInput>
          <MultiSelectInput id="sessions-field-tracks" label="Tracks" values={values.tracks} error={errors.tracks} onChange={(v) => set({ tracks: v })}>
            {TRACKS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </MultiSelectInput>
          <MultiSelectInput id="sessions-field-speakerIds" label="Speaker" values={values.speakerIds} error={errors.speakerIds} onChange={(v) => set({ speakerIds: v })}>
            {(speakers.data?.items ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName}
              </option>
            ))}
          </MultiSelectInput>
          {mode === "edit" && initial ? (
            <Stack spacing={0.5}>
              <Box component="label" htmlFor="sessions-field-status" sx={{ typography: "subtitle2", color: "text.secondary" }}>
                Status
              </Box>
              <Typography id="sessions-field-status" data-testid="sessions-field-status">
                {initial.status}
              </Typography>
            </Stack>
          ) : null}
          <Box>
            <Button type="submit" variant="contained" data-testid="sessions-submit" disabled={save.isPending}>
              {mode === "new" ? "Create" : "Save"}
            </Button>
          </Box>
        </Stack>
      </Box>
    </PageFrame>
  );
}

export function SessionNewPage() {
  return <SessionFormView mode="new" />;
}

export function SessionEditPage() {
  const { id = "" } = useParams();
  const session = useQuery({
    queryKey: ["sessions", "item", id],
    queryFn: () => api<Session>("GET", `/sessions/${id}`),
  });
  if (session.isPending) {
    return (
      <PageFrame title="Edit session">
        <Busy />
      </PageFrame>
    );
  }
  if (session.error || !session.data) {
    return (
      <PageFrame title="Edit session">
        <AlertBox testId="sessions-alert" error={session.error ?? new Error("Session not found")} />
      </PageFrame>
    );
  }
  return <SessionFormView mode="edit" initial={session.data} />;
}
