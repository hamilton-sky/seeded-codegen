import { Link, useCurrentPath } from "./nav.tsx";
import { RoomDetail, RoomNew, RoomsList } from "./rooms.tsx";
import { BookingDetail, BookingNew, BookingsList } from "./bookings.tsx";

export function App() {
  const path = useCurrentPath();
  return (
    <div className="shell">
      <nav>
        <Link href="/ui/rooms">Rooms</Link>
        <Link href="/ui/bookings">Bookings</Link>
      </nav>
      <main>{renderRoute(path)}</main>
    </div>
  );
}

// /ui/ shows the first resource's list, rooms.
function renderRoute(path: string) {
  const [resource, id] = path
    .replace(/^\/ui/, "")
    .split("/")
    .filter(Boolean)
    .map((part) => decodeURIComponent(part));

  if (resource === undefined || resource === "rooms") {
    if (id === undefined) return <RoomsList />;
    if (id === "new") return <RoomNew />;
    return <RoomDetail key={id} id={id} />;
  }
  if (resource === "bookings") {
    if (id === undefined) return <BookingsList />;
    if (id === "new") return <BookingNew />;
    return <BookingDetail key={id} id={id} />;
  }
  return <p>Page not found.</p>;
}
