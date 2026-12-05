import { Card, PageHeader } from "panel-frame-ui";
import type { ReactNode } from "react";
import { errorText, useShifts, useSignups, useVolunteers } from "../api.ts";
import { Loading, PageAlert, StatusBadge } from "../kit.tsx";
import { Link } from "../router.tsx";

function CountCard({ title, testid, value, note }: { title: string; testid: string; value: number; note?: ReactNode }) {
  return (
    <Card className="app-count-card">
      <div className="app-count-title">{title}</div>
      <div className="app-count-value" data-testid={testid}>
        {value}
      </div>
      {note ? <div className="app-count-note">{note}</div> : null}
    </Card>
  );
}

export function Home() {
  const volunteers = useVolunteers();
  const shifts = useShifts();
  const signups = useSignups();
  const error = volunteers.error ?? shifts.error ?? signups.error;
  const header = <PageHeader title="Dashboard" description="Where the rota stands right now." />;
  if (error) {
    return (
      <>
        {header}
        <PageAlert path="home" message={errorText(error)} />
      </>
    );
  }
  if (!volunteers.data || !shifts.data || !signups.data) {
    return (
      <>
        {header}
        <Loading />
      </>
    );
  }
  const now = Date.now();
  const all = shifts.data;
  const upcoming = all.filter((s) => s.status === "open" && Date.parse(s.endsAt) > now);
  const needPeople = upcoming.filter((s) => s.spotsLeft > 0);
  const next = upcoming.slice(0, 6);
  const shiftTitle = (id: string) => all.find((s) => s.id === id)?.title ?? id;
  const volunteerName = (id: string) => volunteers.data.find((v) => v.id === id)?.fullName ?? id;
  const newestSignups = [...signups.data].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
  const newestVolunteers = volunteers.data.slice(-5).reverse();

  return (
    <>
      {header}
      <div className="app-counts" data-testid="home-counts">
        <CountCard title="Shifts that need people" testid="home-needs-people-value" value={needPeople.length} note="Upcoming, open, with spots left" />
        <CountCard title="Volunteers" testid="home-count-volunteers-value" value={volunteers.data.length} />
        <CountCard
          title="Shifts"
          testid="home-count-shifts-value"
          value={all.length}
          note={
            <>
              <span data-testid="home-state-shifts-open">{all.filter((s) => s.status === "open").length}</span> open ·{" "}
              <span data-testid="home-state-shifts-cancelled">{all.filter((s) => s.status === "cancelled").length}</span> cancelled
            </>
          }
        />
        <CountCard
          title="Sign-ups"
          testid="home-count-signups-value"
          value={signups.data.length}
          note={
            <>
              <span data-testid="home-state-signups-confirmed">{signups.data.filter((s) => s.status === "confirmed").length}</span> confirmed ·{" "}
              <span data-testid="home-state-signups-cancelled">{signups.data.filter((s) => s.status === "cancelled").length}</span> cancelled
            </>
          }
        />
        <CountCard
          title="Spots left"
          testid="home-total-shifts-spotsLeft-value"
          value={all.reduce((n, s) => n + s.spotsLeft, 0)}
          note="Across all shifts"
        />
      </div>
      <div className="app-home-grid">
        <Card data-testid="home-latest-shifts">
          <h2 className="app-section-title">Next shifts</h2>
          {next.length === 0 ? (
            <p className="app-muted">No upcoming shifts.</p>
          ) : (
            <ul className="app-latest">
              {next.map((s) => (
                <li key={s.id}>
                  <Link to={`/ui/shifts/${s.id}`}>{s.title}</Link>
                  <span className="app-muted">{s.startsAt}</span>
                  <span className={s.spotsLeft > 0 ? "app-need" : "app-muted"}>
                    {s.spotsLeft > 0 ? `${s.spotsLeft} of ${s.cap} spots left` : "Full"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card data-testid="home-latest-signups">
          <h2 className="app-section-title">Newest sign-ups</h2>
          {newestSignups.length === 0 ? (
            <p className="app-muted">No sign-ups yet.</p>
          ) : (
            <ul className="app-latest">
              {newestSignups.map((s) => (
                <li key={s.id}>
                  <Link to={`/ui/signups/${s.id}`}>{volunteerName(s.volunteerId)}</Link>
                  <span className="app-muted">{shiftTitle(s.shiftId)}</span>
                  <StatusBadge status={s.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card data-testid="home-latest-volunteers">
          <h2 className="app-section-title">Volunteers</h2>
          {newestVolunteers.length === 0 ? (
            <p className="app-muted">No volunteers yet.</p>
          ) : (
            <ul className="app-latest">
              {newestVolunteers.map((v) => (
                <li key={v.id}>
                  <Link to={`/ui/volunteers/${v.id}`}>{v.fullName}</Link>
                  <span className="app-muted">{v.shiftCount} shifts</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
