import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { DashboardShell, PageHeader, ThemeControl, ThemeProvider } from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./theme.css";
import { BookingDetail, BookingNew, BookingsList } from "./bookings.tsx";
import { ErrorAlert } from "./components.tsx";
import { RoomDetail, RoomNew, RoomsList } from "./rooms.tsx";
import { Link, RouterProvider, useRouter } from "./router.tsx";

function Page({ path }: { path: string }) {
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const [resource, id, extra] = parts;

  if (parts.length === 0) return <RoomsList />;
  if (resource === "rooms" && !extra) {
    if (!id) return <RoomsList />;
    if (id === "new") return <RoomNew />;
    return <RoomDetail id={id} />;
  }
  if (resource === "bookings" && !extra) {
    if (!id) return <BookingsList />;
    if (id === "new") return <BookingNew />;
    return <BookingDetail id={id} />;
  }
  return (
    <div className="app-stack">
      <PageHeader title="Not found" />
      <ErrorAlert testId={`${resource ?? "rooms"}-alert`}>There is no page here.</ErrorAlert>
    </div>
  );
}

function App() {
  const { path } = useRouter();
  const section = path.split("/")[1] || "rooms";
  return (
    <DashboardShell
      brand={<span className="pf-brand">Booking</span>}
      navigation={
        <>
          <Link className="pf-sidebar-link" to="/rooms" aria-current={section === "rooms" ? "page" : undefined}>
            Rooms
          </Link>
          <Link className="pf-sidebar-link" to="/bookings" aria-current={section === "bookings" ? "page" : undefined}>
            Bookings
          </Link>
        </>
      }
      toolbar={<ThemeControl label="Theme" />}
    >
      <Page key={path} path={path} />
    </DashboardShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider persistence={{ type: "localStorage", key: "panel-frame-theme" }}>
      <RouterProvider>
        <App />
      </RouterProvider>
    </ThemeProvider>
  </StrictMode>,
);
