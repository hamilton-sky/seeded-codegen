import { useMutation } from "@tanstack/react-query";
import { Box, Button, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from "@mui/material";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { api, errorMessage, invalidateAll, queryClient } from "../api.ts";
import { Busy, ButtonLink, ConfirmDelete, DetailList, ErrorAlert, FormCard, Page, TextInput, TextLink } from "../components.tsx";
import { useRoom, useRooms } from "../hooks.ts";
import { navigate } from "../router.tsx";
import { fieldErrors } from "../../shared/common.ts";
import { roomCreateSchema, type Room } from "../../shared/rooms.ts";
import { SessionTable } from "./sessions.tsx";
import { useQuery } from "@tanstack/react-query";
import type { Page as SessionPage, Session } from "../../shared/sessions.ts";

const MotionRow = motion.create(TableRow);

export function RoomList() {
  const rooms = useRooms();
  return (
    <Page title="Rooms" actions={<ButtonLink to="/rooms/new" testId="rooms-new">New</ButtonLink>}>
      {rooms.isPending ? (
        <Busy />
      ) : rooms.isError ? (
        <ErrorAlert testId="rooms-alert" message={errorMessage(rooms.error)} />
      ) : rooms.data.length === 0 ? (
        <Paper variant="outlined" data-testid="rooms-empty" sx={{ p: 4, textAlign: "center" }}>
          <Typography gutterBottom>No rooms yet.</Typography>
          <ButtonLink to="/rooms/new" variant="outlined">Add the first room</ButtonLink>
        </Paper>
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
              {rooms.data.map((room, i) => (
                <MotionRow
                  key={room.id}
                  data-testid={`rooms-row-${room.id}`}
                  hover
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: Math.min(i * 0.02, 0.3) }}
                >
                  <TableCell>
                    <TextLink to={`/rooms/${room.id}`}>{room.name}</TextLink>
                  </TableCell>
                  <TableCell align="right">{room.capacity}</TableCell>
                </MotionRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Page>
  );
}

export function RoomDetail({ id }: { id: string }) {
  const room = useRoom(id);
  const sessions = useQuery({
    queryKey: ["sessions", "list", `roomId=${id}&limit=1000`],
    queryFn: () => api<SessionPage<Session>>("GET", `/sessions?roomId=${encodeURIComponent(id)}&limit=1000`),
  });
  const [confirming, setConfirming] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/rooms/${encodeURIComponent(id)}`),
    onSuccess: async () => {
      setConfirming(false);
      queryClient.removeQueries({ queryKey: ["rooms", id] });
      navigate("/rooms");
      await invalidateAll();
    },
    onError: (e) => {
      setConfirming(false);
      setAlert(errorMessage(e));
    },
  });

  if (room.isPending) return <Page title="Room"><Busy /></Page>;
  if (room.isError) return <Page title="Room"><ErrorAlert testId="rooms-alert" message={errorMessage(room.error)} /></Page>;
  const r = room.data;
  return (
    <Page
      title={r.name}
      actions={
        <>
          <ButtonLink to={`/rooms/${r.id}/edit`} testId="rooms-edit">Edit</ButtonLink>
          <Button color="error" variant="outlined" data-testid="rooms-delete" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        </>
      }
    >
      <ErrorAlert testId="rooms-alert" message={alert} />
      <DetailList
        testId="rooms-detail"
        items={[
          ["Id", r.id],
          ["Name", r.name],
          ["Capacity", String(r.capacity)],
        ]}
      />
      <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
        Sessions in this room
      </Typography>
      {sessions.isPending ? null : sessions.isError ? (
        <Typography color="error">{errorMessage(sessions.error)}</Typography>
      ) : sessions.data.items.length === 0 ? (
        <Typography color="text.secondary">No sessions are booked in this room.</Typography>
      ) : (
        <SessionTable sessions={sessions.data.items} hide="roomId" />
      )}
      <ConfirmDelete path="rooms" open={confirming} what={`room "${r.name}"`} busy={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setConfirming(false)} />
    </Page>
  );
}

interface RoomDraft {
  name: string;
  capacity: string;
}

export function RoomForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const room = useRoom(id ?? "");
  const [draft, setDraft] = useState<RoomDraft>({ name: "", capacity: "" });
  const [loaded, setLoaded] = useState(!editing);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (editing && room.data && !loaded) {
      setDraft({ name: room.data.name, capacity: String(room.data.capacity) });
      setLoaded(true);
    }
  }, [editing, room.data, loaded]);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      editing ? api<Room>("PATCH", `/rooms/${encodeURIComponent(id)}`, body) : api<Room>("POST", "/rooms", body),
    onSuccess: async (saved) => {
      queryClient.setQueryData(["rooms", saved.id], saved);
      navigate(`/rooms/${saved.id}`);
      await invalidateAll();
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const submit = () => {
    setFormError(null);
    const capText = draft.capacity.trim();
    const body = { name: draft.name, capacity: /^-?\d+(\.\d+)?$/.test(capText) ? Number(capText) : capText === "" ? undefined : capText };
    const parsed = roomCreateSchema.safeParse(body);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  };

  const title = editing ? "Edit room" : "New room";
  if (editing && room.isError) return <Page title={title}><ErrorAlert testId="rooms-alert" message={errorMessage(room.error)} /></Page>;
  if (!loaded) return <Page title={title}><Busy /></Page>;
  return (
    <Page title={title}>
      <FormCard path="rooms" onSubmit={submit} formError={formError} submitLabel={editing ? "Save" : "Create"} busy={save.isPending} cancelTo={editing ? `/rooms/${id}` : "/rooms"}>
        <TextInput path="rooms" field="name" value={draft.name} error={errors.name} onChange={(name) => setDraft({ ...draft, name })} />
        <TextInput
          path="rooms"
          field="capacity"
          value={draft.capacity}
          error={errors.capacity}
          hint="How many people it seats, 10 to 2000"
          onChange={(capacity) => setDraft({ ...draft, capacity })}
        />
      </FormCard>
      <Box />
    </Page>
  );
}
