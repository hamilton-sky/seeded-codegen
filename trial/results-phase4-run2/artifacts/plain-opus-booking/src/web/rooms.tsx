import { useState, type FormEvent } from "react";
import { Button, Card, DescriptionList, Form, PageHeader, TextField } from "panel-frame-ui";
import { roomCreateSchema, type Room } from "../shared/rooms.ts";
import type { Booking } from "../shared/bookings.ts";
import { api, errorMessage, useLoad } from "./api.ts";
import { DataTable, DeleteButton, Empty, ErrorAlert, Loading, StatusBadge } from "./components.tsx";
import { Link, useRouter } from "./router.tsx";

export function RoomsList() {
  const { navigate } = useRouter();
  const [rooms] = useLoad(() => api<Room[]>("GET", "/rooms"), []);

  return (
    <div className="app-stack">
      <PageHeader
        title="Rooms"
        description="Every room that can be booked."
        actions={
          <Button data-testid="rooms-new" onClick={() => navigate("/rooms/new")}>
            New
          </Button>
        }
      />
      {rooms.state === "loading" ? (
        <Loading label="Loading rooms" />
      ) : rooms.state === "error" ? (
        <ErrorAlert testId="rooms-alert">{rooms.error}</ErrorAlert>
      ) : rooms.data.length === 0 ? (
        <Empty testId="rooms-empty" title="No rooms yet" description="Add a room to start taking bookings." />
      ) : (
        <DataTable<Room>
          path="rooms"
          caption="Rooms"
          rows={rooms.data}
          columns={[{ header: "Name", cell: (room) => <Link to={`/rooms/${room.id}`}>{room.name}</Link> }]}
        />
      )}
    </div>
  );
}

export function RoomNew() {
  const { navigate } = useRouter();
  const [name, setName] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ name?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const parsed = roomCreateSchema.safeParse({ name });
    if (!parsed.success) {
      const errors: { name?: string } = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "name") errors.name ??= issue.message;
      }
      setFieldErrors(errors);
      if (!errors.name) setFormError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      const room = await api<Room>("POST", "/rooms", parsed.data);
      navigate(`/rooms/${room.id}`);
    } catch (err) {
      setFormError(errorMessage(err));
      setSaving(false);
    }
  };

  return (
    <div className="app-stack">
      <PageHeader title="New room" />
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          busy={saving}
          error={formError ? <span data-testid="rooms-form-error">{formError}</span> : undefined}
          actions={
            <>
              <Button type="submit" data-testid="rooms-submit" disabled={saving}>
                Create
              </Button>
              <Button variant="secondary" onClick={() => navigate("/rooms")}>
                Cancel
              </Button>
            </>
          }
        >
          <TextField
            id="rooms-field-name"
            data-testid="rooms-field-name"
            label="Name"
            type="text"
            name="name"
            value={name}
            error={fieldErrors.name}
            onChange={(event) => setName(event.target.value)}
          />
        </Form>
      </Card>
    </div>
  );
}

export function RoomDetail({ id }: { id: string }) {
  const { navigate } = useRouter();
  const [room] = useLoad(() => api<Room>("GET", `/rooms/${encodeURIComponent(id)}`), [id]);
  const [bookings] = useLoad(() => api<Booking[]>("GET", `/rooms/${encodeURIComponent(id)}/bookings`), [id]);
  const [actionError, setActionError] = useState<string | null>(null);

  const remove = async () => {
    setActionError(null);
    try {
      await api("DELETE", `/rooms/${encodeURIComponent(id)}`);
      navigate("/rooms");
    } catch (err) {
      setActionError(errorMessage(err));
    }
  };

  if (room.state === "loading") {
    return (
      <div className="app-stack">
        <PageHeader title="Room" />
        <Loading label="Loading room" />
      </div>
    );
  }
  if (room.state === "error") {
    return (
      <div className="app-stack">
        <PageHeader title="Room" />
        <ErrorAlert testId="rooms-alert">{room.error}</ErrorAlert>
        <div>
          <Link to="/rooms">Back to rooms</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link to="/rooms">Rooms</Link>}
        title={room.data.name}
        actions={
          <div className="app-actions">
            <Button variant="secondary" onClick={() => navigate(`/bookings/new?roomId=${encodeURIComponent(room.data.id)}`)}>
              Book this room
            </Button>
            <DeleteButton path="rooms" title="Delete this room?" onConfirm={remove} />
          </div>
        }
      />
      {actionError ? <ErrorAlert testId="rooms-alert">{actionError}</ErrorAlert> : null}
      <Card>
        <DescriptionList
          data-testid="rooms-detail"
          items={[
            { label: "Id", value: room.data.id },
            { label: "Name", value: room.data.name },
          ]}
        />
      </Card>
      <h2 className="app-section-title">Bookings</h2>
      {bookings.state === "loading" ? (
        <Loading label="Loading bookings" />
      ) : bookings.state === "error" ? (
        <ErrorAlert testId="bookings-alert">{bookings.error}</ErrorAlert>
      ) : bookings.data.length === 0 ? (
        <Empty testId="bookings-empty" title="No bookings yet" description="This room has not been booked." />
      ) : (
        <DataTable<Booking>
          path="bookings"
          caption={`Bookings of ${room.data.name}`}
          rows={bookings.data}
          columns={[
            { header: "Start", cell: (b) => <Link to={`/bookings/${b.id}`}>{b.start}</Link> },
            { header: "End", cell: (b) => b.end },
            { header: "Status", cell: (b) => <StatusBadge status={b.status} /> },
          ]}
        />
      )}
    </div>
  );
}
