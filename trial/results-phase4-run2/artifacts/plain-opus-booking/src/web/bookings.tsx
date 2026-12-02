import { useState, type FormEvent } from "react";
import { Button, Card, DescriptionList, Form, PageHeader, SelectField, TextField } from "panel-frame-ui";
import { bookingCreateSchema, type Booking } from "../shared/bookings.ts";
import type { Room } from "../shared/rooms.ts";
import { api, errorMessage, useLoad } from "./api.ts";
import { DataTable, Empty, ErrorAlert, Loading, StatusBadge } from "./components.tsx";
import { Link, useRouter } from "./router.tsx";

export function BookingsList() {
  const { navigate } = useRouter();
  const [data] = useLoad(
    () => Promise.all([api<Booking[]>("GET", "/bookings"), api<Room[]>("GET", "/rooms")]),
    [],
  );

  let content;
  if (data.state === "loading") content = <Loading label="Loading bookings" />;
  else if (data.state === "error") content = <ErrorAlert testId="bookings-alert">{data.error}</ErrorAlert>;
  else {
    const [bookings, rooms] = data.data;
    const roomNames = new Map(rooms.map((room) => [room.id, room.name]));
    content =
      bookings.length === 0 ? (
        <Empty testId="bookings-empty" title="No bookings yet" description="Book a room to see it here." />
      ) : (
        <DataTable<Booking>
          path="bookings"
          caption="Bookings"
          rows={bookings}
          columns={[
            { header: "Room", cell: (b) => <Link to={`/bookings/${b.id}`}>{roomNames.get(b.roomId) ?? b.roomId}</Link> },
            { header: "Start", cell: (b) => b.start },
            { header: "End", cell: (b) => b.end },
            { header: "Status", cell: (b) => <StatusBadge status={b.status} /> },
          ]}
        />
      );
  }

  return (
    <div className="app-stack">
      <PageHeader
        title="Bookings"
        description="Every booking of every room."
        actions={
          <Button data-testid="bookings-new" onClick={() => navigate("/bookings/new")}>
            New
          </Button>
        }
      />
      {content}
    </div>
  );
}

type BookingFields = "roomId" | "start" | "end";

export function BookingNew() {
  const { navigate, search } = useRouter();
  const [rooms] = useLoad(() => api<Room[]>("GET", "/rooms"), []);
  const [values, setValues] = useState<Record<BookingFields, string>>(() => ({
    roomId: new URLSearchParams(search).get("roomId") ?? "",
    start: "",
    end: "",
  }));
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<BookingFields, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = (field: BookingFields) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [field]: event.target.value }));

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const parsed = bookingCreateSchema.safeParse(values);
    if (!parsed.success) {
      const errors: Partial<Record<BookingFields, string>> = {};
      let other: string | null = null;
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === "roomId" || field === "start" || field === "end") errors[field] ??= issue.message;
        else other ??= issue.message;
      }
      setFieldErrors(errors);
      setFormError(other);
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      const booking = await api<Booking>("POST", "/bookings", parsed.data);
      navigate(`/bookings/${booking.id}`);
    } catch (err) {
      setFormError(errorMessage(err));
      setSaving(false);
    }
  };

  return (
    <div className="app-stack">
      <PageHeader title="New booking" />
      {rooms.state === "error" ? <ErrorAlert testId="bookings-alert">{rooms.error}</ErrorAlert> : null}
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          busy={saving}
          error={formError ? <span data-testid="bookings-form-error">{formError}</span> : undefined}
          actions={
            <>
              <Button type="submit" data-testid="bookings-submit" disabled={saving}>
                Create
              </Button>
              <Button variant="secondary" onClick={() => navigate("/bookings")}>
                Cancel
              </Button>
            </>
          }
        >
          <div aria-busy={rooms.state === "loading" ? "true" : undefined}>
            <SelectField
              id="bookings-field-roomId"
              data-testid="bookings-field-roomId"
              label="Room"
              name="roomId"
              value={values.roomId}
              error={fieldErrors.roomId}
              onChange={set("roomId")}
            >
              <option value=""></option>
              {rooms.state === "ready"
                ? rooms.data.map((room) => (
                    <option key={room.id} value={room.id}>
                      {room.name}
                    </option>
                  ))
                : null}
            </SelectField>
          </div>
          <TextField
            id="bookings-field-start"
            data-testid="bookings-field-start"
            label="Start"
            type="text"
            name="start"
            placeholder="YYYY-MM-DD"
            value={values.start}
            error={fieldErrors.start}
            onChange={set("start")}
          />
          <TextField
            id="bookings-field-end"
            data-testid="bookings-field-end"
            label="End"
            type="text"
            name="end"
            placeholder="YYYY-MM-DD"
            value={values.end}
            error={fieldErrors.end}
            onChange={set("end")}
          />
        </Form>
      </Card>
    </div>
  );
}

export function BookingDetail({ id }: { id: string }) {
  const [data, setData] = useLoad(async () => {
    const booking = await api<Booking>("GET", `/bookings/${encodeURIComponent(id)}`);
    const room = await api<Room>("GET", `/rooms/${encodeURIComponent(booking.roomId)}`).catch(() => null);
    return { booking, room };
  }, [id]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  if (data.state === "loading") {
    return (
      <div className="app-stack">
        <PageHeader title="Booking" />
        <Loading label="Loading booking" />
      </div>
    );
  }
  if (data.state === "error") {
    return (
      <div className="app-stack">
        <PageHeader title="Booking" />
        <ErrorAlert testId="bookings-alert">{data.error}</ErrorAlert>
        <div>
          <Link to="/bookings">Back to bookings</Link>
        </div>
      </div>
    );
  }

  const { booking, room } = data.data;

  const cancel = async () => {
    setActionError(null);
    setCancelling(true);
    try {
      const updated = await api<Booking>("POST", `/bookings/${encodeURIComponent(booking.id)}/cancel`);
      setData({ booking: updated, room });
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link to="/bookings">Bookings</Link>}
        title={`${room?.name ?? "Booking"}: ${booking.start} to ${booking.end}`}
        actions={
          <Button variant="danger" data-testid="bookings-action-cancel" disabled={cancelling} onClick={cancel}>
            Cancel
          </Button>
        }
      />
      {actionError ? <ErrorAlert testId="bookings-alert">{actionError}</ErrorAlert> : null}
      <Card>
        <DescriptionList
          data-testid="bookings-detail"
          items={[
            { label: "Id", value: booking.id },
            { label: "Room", value: room ? <Link to={`/rooms/${room.id}`}>{room.name}</Link> : booking.roomId },
            { label: "Start", value: booking.start },
            { label: "End", value: booking.end },
            { label: "Status", value: <StatusBadge status={booking.status} /> },
          ]}
        />
      </Card>
    </div>
  );
}
