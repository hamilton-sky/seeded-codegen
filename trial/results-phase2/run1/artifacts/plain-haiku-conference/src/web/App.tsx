import { Route, Routes } from "react-router";
import { Alert } from "@mui/material";
import { Layout } from "./components.tsx";
import { RoomDetail, RoomEdit, RoomNew, RoomsList } from "./pages/rooms.tsx";
import { SpeakerDetail, SpeakerEdit, SpeakerNew, SpeakersList } from "./pages/speakers.tsx";
import { SessionDetail, SessionEdit, SessionNew, SessionsList } from "./pages/sessions.tsx";

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        {/* The first resource's list is the home page. */}
        <Route index element={<SpeakersList />} />
        <Route path="speakers" element={<SpeakersList />} />
        <Route path="speakers/new" element={<SpeakerNew />} />
        <Route path="speakers/:id" element={<SpeakerDetail />} />
        <Route path="speakers/:id/edit" element={<SpeakerEdit />} />

        <Route path="rooms" element={<RoomsList />} />
        <Route path="rooms/new" element={<RoomNew />} />
        <Route path="rooms/:id" element={<RoomDetail />} />
        <Route path="rooms/:id/edit" element={<RoomEdit />} />

        <Route path="sessions" element={<SessionsList />} />
        <Route path="sessions/new" element={<SessionNew />} />
        <Route path="sessions/:id" element={<SessionDetail />} />
        <Route path="sessions/:id/edit" element={<SessionEdit />} />

        <Route path="*" element={<Alert severity="warning">Page not found.</Alert>} />
      </Route>
    </Routes>
  );
}
