import { useCollection } from "./data.ts";
import { errorText } from "./api.ts";
import { Link } from "./router.tsx";

export function Home() {
  const shifts = useCollection("shifts");
  const volunteers = useCollection("volunteers");
  const signups = useCollection("signups", "?status=confirmed");

  const busy = shifts.isPending || volunteers.isPending || signups.isPending;
  const error = shifts.error ?? volunteers.error ?? signups.error;
  const now = Date.now();
  const all = shifts.data ?? [];
  const upcoming = all
    .filter((s) => s.status === "open" && Date.parse(s.startsAt) >= now)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const needPeople = upcoming.filter((s) => s.spotsLeft > 0).length;

  return (
    <section className="page" aria-busy={busy ? "true" : undefined}>
      <h1>Dashboard</h1>
      {error && (
        <div role="alert" className="alert" data-testid="home-alert">
          {errorText(error)}
        </div>
      )}
      <div className="cards" data-testid="home-counts">
        <div className="card">
          <span>Volunteers</span>
          <strong data-testid="home-count-volunteers-value">{volunteers.data?.length ?? "–"}</strong>
        </div>
        <div className="card">
          <span>Shifts</span>
          <strong data-testid="home-count-shifts-value">{shifts.data?.length ?? "–"}</strong>
        </div>
        <div className="card">
          <span>Confirmed sign-ups</span>
          <strong data-testid="home-count-signups-value">{signups.data?.length ?? "–"}</strong>
        </div>
        <div className="card">
          <span>Shifts still needing people</span>
          <strong data-testid="home-state-shifts-open">{shifts.data ? needPeople : "–"}</strong>
        </div>
      </div>
      <h2>Next shifts</h2>
      {!busy && upcoming.length === 0 && <p className="muted">No upcoming shifts.</p>}
      <ul className="list" data-testid="home-latest-shifts">
        {upcoming.slice(0, 5).map((s) => (
          <li key={s.id}>
            <Link to={`/shifts/${s.id}`}>{s.title}</Link> · {s.startsAt} · {s.spotsLeft} of {s.cap} spots left
          </li>
        ))}
      </ul>
    </section>
  );
}
