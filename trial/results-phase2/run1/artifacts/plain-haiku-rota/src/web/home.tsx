import { Link } from "react-router";
import { Card, PageHeader } from "panel-frame-ui";
import { useShifts, useSignups, useVolunteers } from "./api.ts";
import { ErrorAlert, fmtTime } from "./common.tsx";

export function Home() {
  const volunteers = useVolunteers();
  const shifts = useShifts("");
  const signups = useSignups("");

  const error = (volunteers.error ?? shifts.error ?? signups.error)?.message ?? null;
  const pending = volunteers.isPending || shifts.isPending || signups.isPending;

  const allShifts = shifts.data ?? [];
  const open = allShifts.filter((s) => s.status === "open");
  const cancelled = allShifts.length - open.length;
  const needingPeople = open.filter((s) => s.spotsLeft > 0);
  const now = Date.now();
  const next = open.filter((s) => Date.parse(s.startsAt) >= now).slice(0, 5);

  const allSignups = signups.data ?? [];
  const confirmed = allSignups.filter((s) => s.status === "confirmed").length;
  const cancelledSignups = allSignups.length - confirmed;

  return (
    <>
      <PageHeader title="Dashboard" description="Where the rota needs people, and the next shifts." />
      <ErrorAlert testid="home-alert" message={error} />
      <div className="cards" data-testid="home-counts" aria-busy={pending || undefined}>
        <Card className="stat">
          <span>Volunteers</span>
          <strong data-testid="home-count-volunteers-value">{volunteers.data?.length ?? 0}</strong>
        </Card>
        <Card className="stat">
          <span>Shifts</span>
          <strong data-testid="home-count-shifts-value">{allShifts.length}</strong>
          <span>
            Open <b data-testid="home-state-shifts-open">{open.length}</b>, cancelled{" "}
            <b data-testid="home-state-shifts-cancelled">{cancelled}</b>
          </span>
        </Card>
        <Card className="stat">
          <span>Shifts still needing people</span>
          <strong data-testid="home-needs-people-value">{needingPeople.length}</strong>
        </Card>
        <Card className="stat">
          <span>Sign-ups</span>
          <strong data-testid="home-count-signups-value">{allSignups.length}</strong>
          <span>
            Confirmed <b data-testid="home-state-signups-confirmed">{confirmed}</b>, cancelled{" "}
            <b data-testid="home-state-signups-cancelled">{cancelledSignups}</b>
          </span>
        </Card>
      </div>

      <h2>Next shifts</h2>
      {!pending && next.length === 0 ? (
        <p data-testid="home-latest-shifts-empty">No upcoming open shifts.</p>
      ) : (
        <ul data-testid="home-latest-shifts" className="next-list">
          {next.map((s) => (
            <li key={s.id}>
              <Link to={`/shifts/${s.id}`}>{s.title}</Link> · {fmtTime(s.startsAt)} · {s.spotsLeft} spots left
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
