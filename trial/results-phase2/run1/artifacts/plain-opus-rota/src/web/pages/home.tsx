import { useQuery } from "@tanstack/react-query";
import { Badge, Card, EmptyState, PageHeader, Reveal } from "panel-frame-ui";
import { api, type Shift, type Signup, type Volunteer } from "../api.ts";
import { ErrorAlert, formatWhen, Loading } from "../common.tsx";
import { Link } from "../router.tsx";

function CountCard({ title, testid, value, children }: { title: string; testid: string; value: number; children?: React.ReactNode }) {
  return (
    <Card className="app-count-card">
      <span className="app-count-title">{title}</span>
      <strong className="app-count-value" data-testid={testid}>
        {value}
      </strong>
      {children}
    </Card>
  );
}

export function Home() {
  const data = useQuery({
    queryKey: ["home"],
    queryFn: async () => {
      const [volunteers, shifts, signups] = await Promise.all([
        api<Volunteer[]>("GET", "/volunteers"),
        api<Shift[]>("GET", "/shifts"),
        api<Signup[]>("GET", "/signups"),
      ]);
      return { volunteers, shifts, signups };
    },
  });
  if (data.isPending)
    return (
      <>
        <PageHeader title="Overview" />
        <Loading />
      </>
    );
  if (data.isError)
    return (
      <>
        <PageHeader title="Overview" />
        <ErrorAlert testid="home-alert" error={data.error} />
      </>
    );
  const { volunteers, shifts, signups } = data.data;
  const now = Date.now();
  const upcoming = shifts.filter((s) => s.status === "open" && Date.parse(s.endsAt) > now);
  const needPeople = upcoming.filter((s) => s.spotsLeft > 0);
  const next = upcoming.slice(0, 6);
  const count = <T extends { status: string }>(rows: T[], status: string) => rows.filter((r) => r.status === status).length;

  return (
    <>
      <PageHeader title="Overview" description="What the rota needs right now." />
      <div className="app-counts" data-testid="home-counts">
        <Reveal index={0}>
          <CountCard title="Shifts that still need people" testid="home-need-people-value" value={needPeople.length}>
            <span className="app-muted">
              {needPeople.reduce((n, s) => n + s.spotsLeft, 0)} spots to fill
            </span>
          </CountCard>
        </Reveal>
        <Reveal index={1}>
          <CountCard title="Shifts" testid="home-count-shifts-value" value={shifts.length}>
            <span className="app-muted">
              <span data-testid="home-state-shifts-open">{count(shifts, "open")}</span> open ·{" "}
              <span data-testid="home-state-shifts-cancelled">{count(shifts, "cancelled")}</span> cancelled
            </span>
          </CountCard>
        </Reveal>
        <Reveal index={2}>
          <CountCard title="Volunteers" testid="home-count-volunteers-value" value={volunteers.length} />
        </Reveal>
        <Reveal index={3}>
          <CountCard title="Sign-ups" testid="home-count-signups-value" value={signups.length}>
            <span className="app-muted">
              <span data-testid="home-state-signups-confirmed">{count(signups, "confirmed")}</span> confirmed ·{" "}
              <span data-testid="home-state-signups-cancelled">{count(signups, "cancelled")}</span> cancelled
            </span>
          </CountCard>
        </Reveal>
      </div>
      <h2 className="app-section-title">Next shifts</h2>
      {next.length === 0 ? (
        <EmptyState title="No upcoming shifts" description="Shifts you add will show here." />
      ) : (
        <Card>
          <ul className="app-next" data-testid="home-latest-shifts">
            {next.map((s) => (
              <li key={s.id} className="app-next-item">
                <Link to={`/shifts/${s.id}`} className="app-next-title">
                  {s.title}
                </Link>
                <span className="app-muted">
                  {formatWhen(s.startsAt)} – {formatWhen(s.endsAt)}
                </span>
                <Badge tone={s.spotsLeft > 0 ? "warning" : "success"}>
                  {s.spotsLeft > 0 ? `${s.spotsLeft} of ${s.cap} spots left` : "Full"}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
