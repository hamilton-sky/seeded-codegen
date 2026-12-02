import { useState, type FormEvent } from "react";
import { api, messageOf } from "./api.ts";
import { Alert, FormError, busyProps, useLoad } from "./common.tsx";
import { Link, navigate } from "./nav.tsx";
import { roomInput, type Room } from "../shared/rooms.ts";
import type { Booking } from "../shared/bookings.ts";

export function RoomsList() {
  const rooms = useLoad(() => api<Room[]>("GET", "/rooms"), []);
  return (
    <section>
      <header className="toolbar">
        <h1>Rooms</h1>
        <button type="button" data-testid="rooms-new" onClick={() => navigate("/ui/rooms/new")}>
          New
        </button>
      </header>
      <div {...busyProps(rooms.loading)}>
        {rooms.error !== undefined && <Alert testId="rooms-alert">{rooms.error}</Alert>}
        {rooms.data !== undefined && rooms.data.length === 0 && (
          <p data-testid="rooms-empty">No rooms yet.</p>
        )}
        {rooms.data !== undefined && rooms.data.length > 0 && (
          <table data-testid="rooms-table">
            <thead>
              <tr>
                <th>Name</th>
              </tr>
            </thead>
            <tbody>
              {rooms.data.map((room) => (
                <tr key={room.id} data-testid={`rooms-row-${room.id}`}>
                  <td>
                    <Link href={`/ui/rooms/${room.id}`}>{room.name}</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

export function RoomNew() {
  const [name, setName] = useState("");
  const [fieldError, setFieldError] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = roomInput.safeParse({ name });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message);
      return;
    }
    setFieldError(undefined);
    setFormError(undefined);
    setSaving(true);
    try {
      const room = await api<Room>("POST", "/rooms", parsed.data);
      navigate(`/ui/rooms/${room.id}`);
    } catch (err) {
      setFormError(messageOf(err));
      setSaving(false);
    }
  }

  return (
    <section>
      <h1>New room</h1>
      <form onSubmit={submit} noValidate>
        {formError !== undefined && <FormError resource="rooms" message={formError} />}
        <div className="field">
          <label htmlFor="rooms-field-name">Name</label>
          <input
            id="rooms-field-name"
            data-testid="rooms-field-name"
            type="text"
            value={name}
            aria-invalid={fieldError !== undefined ? "true" : undefined}
            onChange={(event) => setName(event.target.value)}
          />
          {fieldError !== undefined && (
            <p id="rooms-field-name-error" className="field-error" data-testid="rooms-field-name-error">
              {fieldError}
            </p>
          )}
        </div>
        <div>
          <button type="submit" data-testid="rooms-submit" disabled={saving}>
            Create
          </button>
        </div>
      </form>
    </section>
  );
}

export function RoomDetail({ id }: { id: string }) {
  const room = useLoad(() => api<Room>("GET", `/rooms/${id}`), [id]);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string>();

  async function remove() {
    setDeleting(true);
    setDeleteError(undefined);
    try {
      await api<void>("DELETE", `/rooms/${id}`);
      navigate("/ui/rooms");
    } catch (err) {
      setDeleteError(messageOf(err));
      setConfirming(false);
      setDeleting(false);
    }
  }

  return (
    <section>
      <h1>Room</h1>
      {deleteError !== undefined && <Alert testId="rooms-alert">{deleteError}</Alert>}
      <div {...busyProps(room.loading)}>
        {room.error !== undefined && <Alert testId="rooms-alert">{room.error}</Alert>}
        {room.data !== undefined && (
          <>
            <dl data-testid="rooms-detail">
              <dt>Id</dt>
              <dd>{room.data.id}</dd>
              <dt>Name</dt>
              <dd>{room.data.name}</dd>
            </dl>
            <div className="actions">
              <button type="button" data-testid="rooms-delete" onClick={() => setConfirming(true)}>
                Delete
              </button>
            </div>
          </>
        )}
      </div>

      {confirming && (
        <dialog open className="dialog" aria-labelledby="rooms-delete-title">
          <p id="rooms-delete-title">Delete this room?</p>
          <div className="actions">
            <button type="button" data-testid="rooms-confirm-delete" onClick={remove} disabled={deleting}>
              Delete
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </dialog>
      )}

      <h2>Bookings</h2>
      <RoomBookings roomId={id} />
    </section>
  );
}

// The room's bookings, shown on the room's detail page (the child list).
function RoomBookings({ roomId }: { roomId: string }) {
  const bookings = useLoad(() => api<Booking[]>("GET", `/rooms/${roomId}/bookings`), [roomId]);
  return (
    <div {...busyProps(bookings.loading)}>
      {bookings.error !== undefined && <Alert testId="bookings-alert">{bookings.error}</Alert>}
      {bookings.data !== undefined && bookings.data.length === 0 && (
        <p data-testid="bookings-empty">No bookings.</p>
      )}
      {bookings.data !== undefined && bookings.data.length > 0 && (
        <table data-testid="bookings-table">
          <thead>
            <tr>
              <th>Start</th>
              <th>End</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {bookings.data.map((booking) => (
              <tr key={booking.id} data-testid={`bookings-row-${booking.id}`}>
                <td>
                  <Link href={`/ui/bookings/${booking.id}`}>{booking.start}</Link>
                </td>
                <td>{booking.end}</td>
                <td>{booking.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
