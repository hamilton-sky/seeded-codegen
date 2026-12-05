import { useEffect, useState, type ReactNode } from "react";
import { Link } from "./router.tsx";

// The top bar: navigation, and who the UI acts as (kept in localStorage).
export function Shell({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState(() => localStorage.getItem("codegen-user-id") ?? "");
  const [coordinator, setCoordinator] = useState(() => localStorage.getItem("codegen-user-role") === "coordinator");

  useEffect(() => {
    if (userId.trim()) localStorage.setItem("codegen-user-id", userId.trim());
    else localStorage.removeItem("codegen-user-id");
  }, [userId]);

  useEffect(() => {
    if (coordinator) localStorage.setItem("codegen-user-role", "coordinator");
    else localStorage.removeItem("codegen-user-role");
  }, [coordinator]);

  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/" testId="nav-home" className="brand">
          Volunteer rota
        </Link>
        <nav aria-label="Main">
          <Link to="/volunteers" testId="nav-volunteers">Volunteers</Link>
          <Link to="/shifts" testId="nav-shifts">Shifts</Link>
          <Link to="/signups" testId="nav-signups">Sign-ups</Link>
        </nav>
        <div className="who">
          <label htmlFor="who-user">Signed in as</label>
          <input
            id="who-user"
            type="text"
            placeholder="user name"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
          />
          <label className="inline">
            <input type="checkbox" checked={coordinator} onChange={(e) => setCoordinator(e.target.checked)} />
            Coordinator
          </label>
        </div>
      </header>
      <main className="main">{children}</main>
    </div>
  );
}
