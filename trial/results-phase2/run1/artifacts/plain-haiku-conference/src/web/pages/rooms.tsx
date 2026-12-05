import { useState, type FormEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, Button, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import { roomCreate } from "../../shared/rooms.ts";
import { api } from "../api.ts";
import {
  Busy,
  ConfirmDialog,
  DetailList,
  ErrorAlert,
  LinkCell,
  PageShell,
  Pager,
  Stack,
  TextInput,
  fieldErrorsOf,
} from "../components.tsx";
import { itemOptions, listOptions, type Room } from "../queries.ts";

const PAGE_SIZE = 20;

export function RoomsList() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const page = Math.max(1, Number(params.get("page") ?? "1") || 1);
  const query = useQuery(listOptions<Room>("rooms", `limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`));

  return (
    <PageShell
      title="Rooms"
      actions={
        <Button variant="contained" data-testid="rooms-new" onClick={() => navigate("/rooms/new")}>
          New
        </Button>
      }
    >
      {query.isPending ? (
        <Box aria-busy="true">
          <Busy />
        </Box>
      ) : query.isError ? (
        <ErrorAlert testid="rooms-alert" message={query.error.message} />
      ) : query.data.items.length === 0 ? (
        <Typography data-testid="rooms-empty" color="text.secondary">
          No rooms yet.
        </Typography>
      ) : (
        <>
          <TableContainer component={Paper} variant="outlined">
            <Table data-testid="rooms-table">
              <TableHead>
                <TableRow>
                  <TableCell>Name</TableCell>
                  <TableCell>Capacity</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {query.data.items.map((r) => (
                  <TableRow key={r.id} data-testid={`rooms-row-${r.id}`}>
                    <TableCell>
                      <LinkCell to={`/rooms/${r.id}`}>{r.name}</LinkCell>
                    </TableCell>
                    <TableCell>{r.capacity}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <Pager testid="rooms-pagination" total={query.data.total} pageSize={PAGE_SIZE} />
        </>
      )}
    </PageShell>
  );
}

function RoomForm({ room }: { room?: Room }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState(room?.name ?? "");
  const [capacity, setCapacity] = useState(room ? String(room.capacity) : "");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (payload: unknown) =>
      room ? api<Room>("PATCH", `/rooms/${room.id}`, payload) : api<Room>("POST", "/rooms", payload),
    onSuccess: (saved) => {
      void qc.invalidateQueries();
      navigate(`/rooms/${saved.id}`);
    },
    onError: (err) => setFormError(err.message),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    // A capacity typed as text such as "12abc" is sent as typed, so the schema reports it.
    const payload = { name, capacity: /^\s*-?\d+\s*$/.test(capacity) ? Number(capacity) : capacity };
    const parsed = roomCreate.safeParse(payload);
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

  return (
    <Box component="form" noValidate onSubmit={submit} sx={{ maxWidth: 720 }}>
      <Stack spacing={2}>
        {formError && <ErrorAlert testid="rooms-form-error" message={formError} />}
        <TextInput testid="rooms-field-name" label="Name" value={name} onChange={setName} error={fieldErrors.name} />
        <TextInput
          testid="rooms-field-capacity"
          label="Capacity"
          value={capacity}
          onChange={setCapacity}
          error={fieldErrors.capacity}
          hint="Seats, 10 to 2000"
        />
        <Stack direction="row" spacing={1}>
          <Button type="submit" variant="contained" data-testid="rooms-submit" disabled={save.isPending}>
            {room ? "Save" : "Create"}
          </Button>
          <Button onClick={() => navigate(room ? `/rooms/${room.id}` : "/rooms")}>Cancel</Button>
        </Stack>
      </Stack>
    </Box>
  );
}

export function RoomNew() {
  return (
    <PageShell title="New room">
      <RoomForm />
    </PageShell>
  );
}

export function RoomEdit() {
  const { id = "" } = useParams();
  const query = useQuery(itemOptions<Room>("rooms", id));
  return (
    <PageShell title="Edit room">
      {query.isPending ? (
        <Box aria-busy="true">
          <Busy />
        </Box>
      ) : query.isError ? (
        <ErrorAlert testid="rooms-alert" message={query.error.message} />
      ) : (
        <RoomForm key={query.data.id} room={query.data} />
      )}
    </PageShell>
  );
}

export function RoomDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const query = useQuery(itemOptions<Room>("rooms", id));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/rooms/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries();
      navigate("/rooms");
    },
    onError: (err) => {
      setConfirmOpen(false);
      setActionError(err.message);
    },
  });

  const shownError = actionError ?? (query.isError ? query.error.message : null);

  return (
    <PageShell
      title="Room"
      actions={
        query.data && (
          <>
            <Button data-testid="rooms-edit" variant="outlined" onClick={() => navigate(`/rooms/${id}/edit`)}>
              Edit
            </Button>
            <Button data-testid="rooms-delete" color="error" variant="outlined" onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </>
        )
      }
    >
      {shownError && <ErrorAlert testid="rooms-alert" message={shownError} />}
      {query.isPending ? (
        <Box aria-busy="true">
          <Busy />
        </Box>
      ) : query.isError ? null : (
        <>
          <DetailList
            testid="rooms-detail"
            rows={[
              { label: "Id", value: query.data.id },
              { label: "Name", value: query.data.name },
              { label: "Capacity", value: query.data.capacity },
            ]}
          />
          <ConfirmDialog
            open={confirmOpen}
            title="Delete this room?"
            onClose={() => setConfirmOpen(false)}
            onConfirm={() => remove.mutate()}
            confirmTestId="rooms-confirm-delete"
            pending={remove.isPending}
          />
        </>
      )}
    </PageShell>
  );
}
