import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import { roomCreateSchema, type Room } from "../../shared/rooms.ts";
import { fieldErrors } from "../../shared/common.ts";
import { api, ApiError, q, queryClient, refreshAll } from "../api.ts";
import { Link, navigate } from "../router.tsx";
import { ConfirmDialog, DetailList, ErrorAlert, FormField, FormShell, LinkButton, Loading, Page } from "../components.tsx";
import { useFormStore } from "../formStore.ts";
import { EmptyState } from "./shared.tsx";

export function RoomsList() {
  const rooms = useQuery(q.rooms());
  return (
    <Page
      title="Rooms"
      actions={
        <LinkButton to="/rooms/new" variant="contained" data-testid="rooms-new">
          New
        </LinkButton>
      }
    >
      {rooms.isPending ? (
        <Loading />
      ) : rooms.isError ? (
        <ErrorAlert testId="rooms-alert" error={rooms.error} />
      ) : rooms.data.length === 0 ? (
        <EmptyState testId="rooms-empty" message="No rooms yet. Add the rooms of the venue to start building the programme." />
      ) : (
        <TableContainer component={Paper} variant="outlined" data-testid="rooms-table">
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell align="right">Capacity</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rooms.data.map((r) => (
                <TableRow key={r.id} data-testid={`rooms-row-${r.id}`} hover>
                  <TableCell>
                    <Link to={`/rooms/${r.id}`}>{r.name}</Link>
                  </TableCell>
                  <TableCell align="right">{r.capacity}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Page>
  );
}

export function RoomDetail({ id }: { id: string }) {
  const room = useQuery(q.room(id));
  const [confirm, setConfirm] = useState(false);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/rooms/${id}`),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["rooms", id] });
      void refreshAll();
      navigate("/rooms");
    },
    onSettled: () => setConfirm(false),
  });
  if (room.isPending) return <Loading />;
  if (room.isError)
    return (
      <Page title="Room">
        <ErrorAlert testId="rooms-alert" error={room.error} />
      </Page>
    );
  const r = room.data;
  return (
    <Page
      title={r.name}
      actions={
        <>
          <LinkButton to={`/rooms/${id}/edit`} variant="contained" data-testid="rooms-edit">
            Edit
          </LinkButton>
          <Button variant="outlined" color="error" data-testid="rooms-delete" onClick={() => setConfirm(true)}>
            Delete
          </Button>
        </>
      }
    >
      <ErrorAlert testId="rooms-alert" error={del.error} />
      <DetailList
        testId="rooms-detail"
        items={[
          ["Id", r.id],
          ["Name", r.name],
          ["Capacity", r.capacity],
        ]}
      />
      <ConfirmDialog
        open={confirm}
        title="Delete this room?"
        message={`${r.name} will be removed. A room that still has sessions can't be removed.`}
        confirmTestId="rooms-confirm-delete"
        pending={del.isPending}
        onConfirm={() => del.mutate()}
        onClose={() => setConfirm(false)}
      />
    </Page>
  );
}

interface RoomDraft {
  name: string;
  capacity: string;
}

export function RoomForm({ id }: { id?: string }) {
  const form = useFormStore<RoomDraft>({ name: "", capacity: "" });
  const existing = useQuery({ ...q.room(id ?? ""), enabled: Boolean(id) });
  useEffect(() => {
    if (existing.data && !form.loaded) form.load({ name: existing.data.name, capacity: String(existing.data.capacity) });
  }, [existing.data, form]);

  const save = useMutation({
    mutationFn: (body: unknown) => (id ? api<Room>("PATCH", `/rooms/${id}`, body) : api<Room>("POST", "/rooms", body)),
    onSuccess: (room) => {
      queryClient.setQueryData(q.room(room.id).queryKey, room);
      void refreshAll();
      navigate(`/rooms/${room.id}`);
    },
    onError: (e) => form.fail({}, e instanceof ApiError ? e.message : String(e)),
  });

  const submit = () => {
    const raw = form.values.capacity.trim();
    const body = { name: form.values.name, capacity: raw === "" ? undefined : /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw };
    const parsed = roomCreateSchema.safeParse(body);
    if (!parsed.success) {
      const errs = fieldErrors(parsed.error);
      if (body.capacity === undefined) errs.capacity = "is required";
      form.fail(errs);
      return;
    }
    form.fail({});
    save.mutate(parsed.data);
  };

  if (id && (existing.isPending || (existing.data && !form.loaded))) return <Loading />;
  if (id && existing.isError)
    return (
      <Page title="Edit room">
        <ErrorAlert testId="rooms-alert" error={existing.error} />
      </Page>
    );
  return (
    <Page title={id ? "Edit room" : "New room"}>
      <FormShell
        path="rooms"
        onSubmit={submit}
        formError={form.formError}
        submitLabel={id ? "Save" : "Create"}
        pending={save.isPending}
        cancelTo={id ? `/rooms/${id}` : "/rooms"}
      >
        <FormField path="rooms" field="name" label="Name" required value={form.values.name} onChange={(v) => form.set("name", v)} error={form.errors.name} />
        <FormField
          path="rooms"
          field="capacity"
          label="Capacity"
          required
          value={form.values.capacity}
          onChange={(v) => form.set("capacity", v)}
          error={form.errors.capacity}
          helper="Seats, from 10 to 2000"
        />
      </FormShell>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
        Room names are unique.
      </Typography>
    </Page>
  );
}
