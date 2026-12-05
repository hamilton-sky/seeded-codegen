import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import { roomCreateSchema } from "../../shared/rooms.ts";
import type { Room } from "../../shared/rooms.ts";
import { api, errorMessage, fieldErrors, queryClient } from "../api.ts";
import {
  Busy,
  ConfirmDelete,
  DataTable,
  DetailList,
  ErrorAlert,
  FormCard,
  LinkButton,
  PageHeader,
  TextInput,
} from "../components.tsx";
import { RouterLink, navigate } from "../router.tsx";

export const useRooms = () => useQuery({ queryKey: ["rooms"], queryFn: () => api<Room[]>("GET", "/rooms") });

export function RoomsList() {
  const rooms = useRooms();
  return (
    <>
      <PageHeader title="Rooms" actions={<LinkButton to="/ui/rooms/new" testId="rooms-new">New</LinkButton>} />
      {rooms.isPending ? (
        <Busy />
      ) : rooms.isError ? (
        <ErrorAlert testId="rooms-alert" message={errorMessage(rooms.error)} />
      ) : rooms.data.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center" }} data-testid="rooms-empty">
          <Typography sx={{ mb: 2 }}>No rooms yet.</Typography>
          <LinkButton to="/ui/rooms/new" variant="outlined">Add a room</LinkButton>
        </Paper>
      ) : (
        <DataTable
          path="rooms"
          rows={rooms.data}
          columns={[
            { label: "Name", render: (r) => <RouterLink to={`/ui/rooms/${r.id}`}>{r.name}</RouterLink> },
            { label: "Capacity", render: (r) => String(r.capacity) },
          ]}
        />
      )}
    </>
  );
}

export function RoomDetail({ id }: { id: string }) {
  const room = useQuery({ queryKey: ["rooms", id], queryFn: () => api<Room>("GET", `/rooms/${encodeURIComponent(id)}`) });
  const [confirm, setConfirm] = useState(false);
  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/rooms/${encodeURIComponent(id)}`),
    onSuccess: () => {
      setConfirm(false);
      queryClient.removeQueries({ queryKey: ["rooms", id] });
      void queryClient.invalidateQueries();
      navigate("/ui/rooms");
    },
    onError: () => setConfirm(false),
  });
  if (room.isPending) return <Busy />;
  if (room.isError) return <ErrorAlert testId="rooms-alert" message={errorMessage(room.error)} />;
  const r = room.data;
  return (
    <>
      <PageHeader
        title={r.name}
        actions={
          <>
            <LinkButton to={`/ui/rooms/${r.id}/edit`} testId="rooms-edit">Edit</LinkButton>
            <Button variant="outlined" color="error" data-testid="rooms-delete" onClick={() => setConfirm(true)}>
              Delete
            </Button>
          </>
        }
      />
      <ErrorAlert testId="rooms-alert" message={remove.isError ? errorMessage(remove.error) : null} />
      <DetailList
        testId="rooms-detail"
        items={[
          ["Id", r.id],
          ["Name", r.name],
          ["Capacity", String(r.capacity)],
        ]}
      />
      <ConfirmDelete
        path="rooms"
        open={confirm}
        name={r.name}
        busy={remove.isPending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}

export function RoomForm({ id }: { id?: string }) {
  const room = useQuery({
    queryKey: ["rooms", id],
    queryFn: () => api<Room>("GET", `/rooms/${encodeURIComponent(id ?? "")}`),
    enabled: Boolean(id),
  });
  if (id && room.isPending) return <Busy />;
  if (id && room.isError) return <ErrorAlert testId="rooms-alert" message={errorMessage(room.error)} />;
  return <RoomFormInner key={id ?? "new"} room={id ? room.data : undefined} />;
}

function toNumber(text: string): number {
  const t = text.trim();
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : Number.NaN;
}

function RoomFormInner({ room }: { room?: Room }) {
  const [name, setName] = useState(room?.name ?? "");
  const [capacity, setCapacity] = useState(room ? String(room.capacity) : "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: unknown) =>
      room ? api<Room>("PATCH", `/rooms/${encodeURIComponent(room.id)}`, body) : api<Room>("POST", "/rooms", body),
    onSuccess: (saved) => {
      queryClient.setQueryData(["rooms", saved.id], saved);
      void queryClient.invalidateQueries();
      navigate(`/ui/rooms/${saved.id}`);
    },
  });
  const submit = () => {
    const checked = fieldErrors(roomCreateSchema, { name, capacity: toNumber(capacity) });
    if (checked.errors) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    save.mutate(checked.data);
  };
  return (
    <>
      <PageHeader title={room ? `Edit ${room.name}` : "New room"} />
      <Box sx={{ maxWidth: 640 }}>
        <FormCard
          path="rooms"
          submitLabel={room ? "Save" : "Create"}
          formError={save.isError ? errorMessage(save.error) : errors._form ?? null}
          busy={save.isPending}
          onSubmit={submit}
          onCancel={() => navigate(room ? `/ui/rooms/${room.id}` : "/ui/rooms")}
        >
          <TextInput path="rooms" field="name" label="Name" value={name} onChange={setName} error={errors.name} />
          <TextInput
            path="rooms"
            field="capacity"
            label="Capacity"
            value={capacity}
            onChange={setCapacity}
            error={errors.capacity}
            helper="Seats, from 10 to 2000"
          />
        </FormCard>
      </Box>
    </>
  );
}
