import { Link as RouterLink, Route, Routes } from "react-router";
import { AppBar, Box, Button, Container, Toolbar, Typography } from "@mui/material";
import { useThemeMode } from "./theme.tsx";
import {
  SpeakerDetail,
  SpeakerEditPage,
  SpeakerNewPage,
  SpeakersList,
} from "./pages/speakers.tsx";
import { RoomDetail, RoomEditPage, RoomNewPage, RoomsList } from "./pages/rooms.tsx";
import {
  SessionDetail,
  SessionEditPage,
  SessionNewPage,
  SessionsList,
} from "./pages/sessions.tsx";

export function App() {
  const { mode, toggle } = useThemeMode();
  return (
    <Box sx={{ minHeight: "100vh" }}>
      <AppBar position="static">
        <Toolbar sx={{ gap: 1, flexWrap: "wrap" }}>
          <Typography variant="h6" component="div" sx={{ flexGrow: 1 }}>
            Conference planner
          </Typography>
          <Button color="inherit" component={RouterLink} to="/speakers" data-testid="nav-speakers">
            Speakers
          </Button>
          <Button color="inherit" component={RouterLink} to="/rooms" data-testid="nav-rooms">
            Rooms
          </Button>
          <Button color="inherit" component={RouterLink} to="/sessions" data-testid="nav-sessions">
            Sessions
          </Button>
          <Button color="inherit" onClick={toggle} data-testid="theme-toggle">
            {mode === "light" ? "Dark theme" : "Light theme"}
          </Button>
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" sx={{ py: 3 }}>
        <Routes>
          <Route path="/" element={<SpeakersList />} />
          <Route path="/speakers" element={<SpeakersList />} />
          <Route path="/speakers/new" element={<SpeakerNewPage />} />
          <Route path="/speakers/:id" element={<SpeakerDetail />} />
          <Route path="/speakers/:id/edit" element={<SpeakerEditPage />} />
          <Route path="/rooms" element={<RoomsList />} />
          <Route path="/rooms/new" element={<RoomNewPage />} />
          <Route path="/rooms/:id" element={<RoomDetail />} />
          <Route path="/rooms/:id/edit" element={<RoomEditPage />} />
          <Route path="/sessions" element={<SessionsList />} />
          <Route path="/sessions/new" element={<SessionNewPage />} />
          <Route path="/sessions/:id" element={<SessionDetail />} />
          <Route path="/sessions/:id/edit" element={<SessionEditPage />} />
          <Route path="*" element={<Typography>Page not found.</Typography>} />
        </Routes>
      </Container>
    </Box>
  );
}
