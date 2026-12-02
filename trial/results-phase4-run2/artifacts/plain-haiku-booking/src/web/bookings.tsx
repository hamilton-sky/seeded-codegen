import { useState, type FormEvent } from "react";
import { api, messageOf } from "./api.ts";
import { Alert, FormError, busyProps, useLoad } from "./common.tsx";
import { Link, navigate } from "./nav.tsx";
import { bookingInput, type Booking } from "../shared/bookings.ts";
import type { Room } from "../shared/rooms.ts";

type BookingField = "roomId" | "start" | "end";

export function BookingsList() {
  const bookings = useLoad(() => api<Booking[]>("GET", "/bookings"), []);
  const rooms = useLoad(() => api<Room[]>("GET", "/rooms"), []);
  const roomNames = new Map((rooms.data ?? []).map((room): [string, string] => [room.id, room.name]));
  const error = bookings.error ?? rooms.error;
  return (
    <section>
      <h1>Bookings</h1>
      <div {...busyProps(bookings.loading || rooms.loading)}>
        {error !== undefined && <Alert testId="bookings-alert">{error}</Alert>}
        {bookings.data !== undefined && bookings.data.length === 0 && (
          <p data-testid="bookings-empty">No bookings yet.</p>
        )}
        {bookings.data !== undefined && bookings.data.length > 0 && rooms.data !== undefined && (
          <table data-testid="bookings-table">
            <thead>
              <tr>
                <th>Room</th>
                <th>Start</th>
                <th>End</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {bookings.data.map((booking) => (
                <tr key={booking.id} data-testid={`bookings-row-${booking.id}`}>
                  <td>
                    <Link href={`/ui/bookings/${booking.id}`}>
                      {roomNames.get(booking.roomId) ?? booking.roomId}
                    </Link>
                  </td>
                  <td>{booking.start}</td>
                  <td>{booking.end}</td>
                  <td>{booking.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

export function BookingNew() {
  const rooms = useLoad(() => api<Room[]>("GET", "/rooms"), []);
  const [roomId, setRoomId] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [errors, setErrors] = useState<Partial<Record<BookingField, string>>>({});
  const [formError, setFormError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = bookingInput.safeParse({ roomId, start, end });
    if (!parsed.success) {
      const next: Partial<Record<BookingField, string>> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if ((field === "roomId" || field === "start" || field === "end") && next[field] === undefined) {
          next[field] = issue.message;
        }
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setFormError(undefined);
    setSaving(true);
    try {
      const booking = await api<Booking>("POST", "/bookings", parsed.data);
      navigate(`/ui/bookings/${booking.id}`);
    } catch (err) {
      setFormError(messageOf(err));
      setSaving(false);
    }
  }

  return (
    <section>
      <h1>New booking</h1>
      <form onSubmit={submit} noValidate>
        {formError !== undefined && <FormError resource="bookings" message={formError} />}

        <div className="field">
          <label htmlFor="bookings-field-roomId">Room</label>
          <div {...busyProps(rooms.loading)}>
            <select
              id="bookings-field-roomId"
              data-testid="bookings-field-roomId"
              value={roomId}
              aria-invalid={errors.roomId !== undefined ? "true" : undefined}
              onChange={(event) => setRoomId(event.target.value)}
            >
              <option value=""></option>
              {(rooms.data ?? []).map((room) => (
                <option key={room.id} value={room.id}>
                  {room.name}
                </option>
              ))}
            </select>
          </div>
          {errors.roomId !== undefined && (
            <p id="bookings-field-roomId-error" className="field-error" data-testid="bookings-field-roomId-error">
              {errors.roomId}
            </p>
          )}
        </div>

        <div className="field">
          <label htmlFor="bookings-field-start">Start</label>
          <input
            id="bookings-field-start"
            data-testid="bookings-field-start"
            type="text"
            placeholder="YYYY-MM-DD"
            value={start}
            aria-invalid={errors.start !== undefined ? "true" : undefined}
            onChange={(event) => setStart(event.target.value)}
          />
          {errors.start !== undefined && (
            <p id="bookings-field-start-error" className="field-error" data-testid="bookings-field-start-error">
              {errors.start}
            </p>
          )}
        </div>

        <div className="field">
          <label htmlFor="bookings-field-end">End</label>
          <input
            id="bookings-field-end"
            data-testid="bookings-field-end"
            type="text"
            placeholder="YYYY-MM-DD"
            value={end}
            aria-invalid={errors.end !== undefined ? "true" : undefined}
            onChange={(event) => setEnd(event.target.value)}
          />
          {errors.end !== undefined && (
            <p id="bookings-field-end-error" className="field-error" data-testid="bookings-field-end-error">
              {errors.end}
            </p>
          )}
        </div>

        <div>
          <button type="submit" data-testid="bookings-submit" disabled={saving}>
            Create
          </button>
        </div>
      </form>
    </section>
  );
}

export function BookingDetail({ id }: { id: string }) {
  const loaded = useLoad(() => api<Booking>("GET", `/bookings/${id}`), [id]);
  const roomId = loaded.data?.roomId;
  const room = useLoad<Room | undefined>(
    () => (roomId === undefined ? Promise.resolve(undefined) : api<Room>("GET", `/rooms/${roomId}`)),
    [roomId],
  );
  const [updated, setUpdated] = useState<Booking>();
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState<string>();

  const booking = updated ?? loaded.data;

  async function cancel() {
    setActing(true);
    setActionError(undefined);
    try {
      setUpdated(await api<Booking>("POST", `/bookings/${id}/cancel`));
    } catch (err) {
      setActionError(messageOf(err));
    } finally {
      setActing(false);
    }
  }

  return (
    <section>
      <h1>Booking</h1>
      {actionError !== undefined && <Alert testId="bookings-alert">{actionError}</Alert>}
      <div {...busyProps(loaded.loading)}>
        {loaded.error !== undefined && <Alert testId="bookings-alert">{loaded.error}</Alert>}
        {booking !== undefined && (
          <>
            <dl data-testid="bookings-detail">
              <dt>Id</dt>
              <dd>{booking.id}</dd>
              <dt>Room</dt>
              <dd>{room.data?.name ?? booking.roomId}</dd>
              <dt>Start</dt>
              <dd>{booking.start}</dd>
              <dt>End</dt>
              <dd>{booking.end}</dd>
              <dt>Status</dt>
              <dd>{booking.status}</dd>
            </dl>
            <div className="actions">
              <button type="button" data-testid="bookings-action-cancel" onClick={cancel} disabled={acting}>
                Cancel
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
