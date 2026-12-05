import type { ReactNode } from "react";
import { Card, PageHeader } from "panel-frame-ui";
import { errorMessage } from "../lib/api.ts";
import { useShifts, useSignups, useVolunteers } from "../lib/queries.ts";
import { Link } from "../lib/router.tsx";
import { Loading, PageAlert } from "../components.tsx";

function Count({ title, testId, value, children }: { title: string; testId: string; value: number; children?: ReactNode }) {
  return (
    <Card className="app-count">
      <h2 className="app-count-title">{title}</h2>
      <p className="app-count-value" data-testid={testId}>
        {value}
      </p>
      {children ? <div className="app-count-states">{children}</div> : null}
    </Card>
  );
}

function State({ label, testId, value }: { label: string; testId: string; value: number }) {
  return (
    <span className="app-state">
      {label}: <strong data-testid={testId}>{value}</strong>
    </span>
  );
}

export function Home() {
  const volunteers = useVolunteers();
  const shifts = useShifts();
  const signups = useSignups();
  const pending = volunteers.isPending || shifts.isPending || signups.isPending;
  const error = volunteers.error ?? shifts.error ?? signups.error;

  const header = <PageHeader title="Dashboard" description="What the food bank rota needs next." />;
  if (pending)
    return (
      <>
        {header}
        <Loading />
      </>
    );
  if (error)
    return (
      <>
        {header}
        <PageAlert testId="home-alert" message={errorMessage(error)} />
      </>
    );

  const now = Date.now();
  const all = shifts.data ?? [];
  const upcoming = all.filter((s) => s.status === "open" && new Date(s.endsAt).getTime() > now);
  const needPeople = upcoming.filter((s) => s.spotsLeft > 0);
  const next = upcoming.slice(0, 8);
  const sg = signups.data ?? [];
  const totalSpots = all.reduce((n, s) => n + s.spotsLeft, 0);

  return (
    <>
      {header}
      <div className="app-counts" data-testid="home-counts">
        <Count title="Shifts that still need people" testId="home-need-people-value" value={needPeople.length}>
          <span className="app-state">
            Spots left: <strong data-testid="home-total-shifts-spotsLeft-value">{totalSpots}</strong>
          </span>
        </Count>
        <Count title="Volunteers" testId="home-count-volunteers-value" value={(volunteers.data ?? []).length} />
        <Count title="Shifts" testId="home-count-shifts-value" value={all.length}>
          <State label="Open" testId="home-state-shifts-open" value={all.filter((s) => s.status === "open").length} />
          <State label="Cancelled" testId="home-state-shifts-cancelled" value={all.filter((s) => s.status === "cancelled").length} />
        </Count>
        <Count title="Sign-ups" testId="home-count-signups-value" value={sg.length}>
          <State label="Confirmed" testId="home-state-signups-confirmed" value={sg.filter((s) => s.status === "confirmed").length} />
          <State label="Cancelled" testId="home-state-signups-cancelled" value={sg.filter((s) => s.status === "cancelled").length} />
        </Count>
      </div>
      <Card className="app-next">
        <h2 className="app-section-title">Next shifts</h2>
        {next.length === 0 ? (
          <p className="app-muted">No upcoming shifts.</p>
        ) : (
          <ul className="app-next-list" data-testid="home-latest-shifts">
            {next.map((s) => (
              <li key={s.id}>
                <Link href={`/ui/shifts/${s.id}`}>{s.title}</Link>
                <span className="app-muted">
                  {s.startsAt} – {s.endsAt}
                </span>
                <span className={s.spotsLeft > 0 ? "app-need" : "app-muted"}>
                  {s.spotsLeft > 0 ? `${s.spotsLeft} of ${s.cap} spots left` : "Full"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
