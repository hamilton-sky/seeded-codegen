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
} from "@mui/material";
import { api } from "../api.ts";
import { roomsQuery } from "../queries.ts";
import { invalidateAll } from "../queryClient.ts";
import { roomCreateSchema } from "../../shared/rooms.ts";
import type { Room } from "../../shared/types.ts";
import {
  AlertBox,
  Busy,
  ConfirmDialog,
  DetailList,
  EmptyState,
  PageFrame,
  TextInput,
  errorsFrom,
  messageOf,
} from "../ui.tsx";

export function RoomsList() {
  const query = useQuery(roomsQuery);
  const rows = query.data?.items ?? [];
  return (
    <PageFrame
      title="Rooms"
      actions={
        <Button variant="contained" component={RouterLink} to="/rooms/new" data-testid="rooms-new">
          New
        </Button>
      }
    >
      {query.isPending ? <Busy /> : null}
      <AlertBox testId="rooms-alert" error={query.error} />
      {!query.isPending && !query.error ? (
        rows.length === 0 ? (
          <EmptyState testId="rooms-empty">No rooms yet.</EmptyState>
        ) : (
          <TableContainer>
            <Table data-testid="rooms-table" size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Name</TableCell>
                  <TableCell>Capacity</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id} data-testid={`rooms-row-${r.id}`}>
                    <TableCell>
                      <Link component={RouterLink} to={`/rooms/${r.id}`}>
                        {r.name}
                      </Link>
                    </TableCell>
                    <TableCell>{r.capacity}</TableCell>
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

export function RoomDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);

  const room = useQuery({
    queryKey: ["rooms", "item", id],
    queryFn: () => api<Room>("GET", `/rooms/${id}`),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/rooms/${id}`),
    onSuccess: () => {
      invalidateAll();
      navigate("/rooms");
    },
    onError: () => setConfirming(false),
  });

  if (room.isPending) {
    return (
      <PageFrame title="Room">
        <Busy />
      </PageFrame>
    );
  }
  if (room.error || !room.data) {
    return (
      <PageFrame title="Room">
        <AlertBox testId="rooms-alert" error={room.error ?? new Error("Room not found")} />
      </PageFrame>
    );
  }

  const r = room.data;
  return (
    <PageFrame
      title={r.name}
      actions={
        <>
          <Button variant="outlined" component={RouterLink} to={`/rooms/${id}/edit`} data-testid="rooms-edit">
            Edit
          </Button>
          <Button variant="outlined" color="error" data-testid="rooms-delete" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        </>
      }
    >
      <AlertBox testId="rooms-alert" error={remove.error} />
      <DetailList
        testId="rooms-detail"
        rows={[
          ["Id", r.id],
          ["Name", r.name],
          ["Capacity", String(r.capacity)],
        ]}
      />
      <ConfirmDialog
        open={confirming}
        title="Delete this room?"
        message="A room that has sessions cannot be removed."
        testId="rooms-confirm-delete"
        busy={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => remove.mutate()}
      />
    </PageFrame>
  );
}

interface RoomValues {
  name: string;
  capacity: string;
}

function RoomFormView({ mode, initial }: { mode: "new" | "edit"; initial?: Room }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [values, setValues] = useState<RoomValues>(() => ({
    name: initial?.name ?? "",
    capacity: initial ? String(initial.capacity) : "",
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      mode === "new"
        ? api<Room>("POST", "/rooms", body)
        : api<Room>("PATCH", `/rooms/${initial?.id ?? ""}`, body),
    onSuccess: (row) => {
      qc.setQueryData(["rooms", "item", row.id], row);
      invalidateAll();
      navigate(`/rooms/${row.id}`);
    },
    onError: (e) => setFormError(messageOf(e)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    // Digits go to the schema as a number; anything else stays text, so the
    // schema reports it as a wrong type.
    const text = values.capacity.trim();
    const capacity =
      text === "" ? undefined : /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text;
    const parsed = roomCreateSchema.safeParse({ name: values.name, capacity });
    if (!parsed.success) {
      setErrors(errorsFrom(parsed.error.issues));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  const topError = formError ?? errors[""] ?? null;
  const set = (patch: Partial<RoomValues>) => setValues((v) => ({ ...v, ...patch }));

  return (
    <PageFrame title={mode === "new" ? "New room" : `Edit ${initial?.name ?? ""}`}>
      <Box component="form" onSubmit={submit} noValidate>
        <Stack spacing={2} sx={{ maxWidth: 640 }}>
          {topError ? <AlertBox testId="rooms-form-error" error={topError} /> : null}
          <TextInput id="rooms-field-name" label="Name" value={values.name} error={errors.name} onChange={(v) => set({ name: v })} />
          <TextInput id="rooms-field-capacity" label="Capacity" value={values.capacity} error={errors.capacity} onChange={(v) => set({ capacity: v })} />
          <Box>
            <Button type="submit" variant="contained" data-testid="rooms-submit" disabled={save.isPending}>
              {mode === "new" ? "Create" : "Save"}
            </Button>
          </Box>
        </Stack>
      </Box>
    </PageFrame>
  );
}

export function RoomNewPage() {
  return <RoomFormView mode="new" />;
}

export function RoomEditPage() {
  const { id = "" } = useParams();
  const room = useQuery({
    queryKey: ["rooms", "item", id],
    queryFn: () => api<Room>("GET", `/rooms/${id}`),
  });
  if (room.isPending) {
    return (
      <PageFrame title="Edit room">
        <Busy />
      </PageFrame>
    );
  }
  if (room.error || !room.data) {
    return (
      <PageFrame title="Edit room">
        <AlertBox testId="rooms-alert" error={room.error ?? new Error("Room not found")} />
      </PageFrame>
    );
  }
  return <RoomFormView mode="edit" initial={room.data} />;
}
