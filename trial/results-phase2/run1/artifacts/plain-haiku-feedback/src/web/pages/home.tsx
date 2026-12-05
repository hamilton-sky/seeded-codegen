import { Card, Alert, Loading, Page, PageHeading, Empty, tdClass, thClass, DataTable } from "../components/ui";
import { messageOf } from "../lib/api";
import { Link } from "../lib/router";
import { useHome } from "../lib/hooks";

function StateCount({ label, value, testId }: { label: string; value: number; testId: string }) {
  return (
    <div className="grid gap-1">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p data-testid={testId} className="text-xl font-semibold">
        {value}
      </p>
    </div>
  );
}

function averageText(value: number | null): string {
  return value === null ? "" : value.toFixed(2);
}

export function HomePage() {
  const home = useHome();

  return (
    <Page>
      <PageHeading title="Dashboard" />
      {home.isPending ? (
        <Loading />
      ) : home.isError ? (
        <Alert testId="home-alert">{messageOf(home.error)}</Alert>
      ) : (
        <>
          <section data-testid="home-counts" className="grid gap-4 md:grid-cols-2">
            <Card className="grid gap-4 p-6">
              <div className="grid gap-1">
                <p className="text-sm text-muted-foreground">Feedback</p>
                <p data-testid="home-count-feedback-value" className="text-3xl font-semibold">
                  {home.data.total}
                </p>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <StateCount label="New" value={home.data.states.new} testId="home-state-feedback-new" />
                <StateCount label="Triaged" value={home.data.states.triaged} testId="home-state-feedback-triaged" />
                <StateCount label="Closed" value={home.data.states.closed} testId="home-state-feedback-closed" />
              </div>
            </Card>
            <Card className="grid gap-1 p-6">
              <p className="text-sm text-muted-foreground">Topics</p>
              <p data-testid="home-count-topics-value" className="text-3xl font-semibold">
                {home.data.topics.length}
              </p>
            </Card>
          </section>

          <section className="grid gap-4 md:grid-cols-2">
            <div className="grid gap-2">
              <h2 className="text-lg font-semibold">Average score by topic</h2>
              {home.data.topics.length === 0 ? (
                <Empty testId="home-topics-empty">No topics yet.</Empty>
              ) : (
                <DataTable testId="home-topics-table">
                  <thead>
                    <tr>
                      <th className={thClass}>Name</th>
                      <th className={thClass}>Feedback count</th>
                      <th className={thClass}>Average score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {home.data.topics.map((topic) => (
                      <tr key={topic.id} data-testid={`home-topic-${topic.id}`} className="border-t border-border">
                        <td className={tdClass}>{topic.name}</td>
                        <td className={tdClass}>{topic.feedbackCount}</td>
                        <td className={tdClass}>{averageText(topic.averageScore)}</td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
              )}
            </div>

            <div className="grid gap-2">
              <h2 className="text-lg font-semibold">Newest feedback</h2>
              {home.data.latest.length === 0 ? (
                <Empty testId="home-latest-empty">No feedback yet.</Empty>
              ) : (
                <ul data-testid="home-latest-feedback" className="grid gap-2">
                  {home.data.latest.map((fb) => (
                    <li key={fb.id}>
                      <Link
                        to={`/ui/feedback/${encodeURIComponent(fb.id)}`}
                        className="block rounded-xl border border-border bg-card p-3 text-sm shadow-sm transition-colors hover:bg-accent"
                      >
                        <span className="font-medium">Score {fb.score}</span>
                        <span className="ml-2 text-muted-foreground">{fb.status}</span>
                        <span className="mt-1 line-clamp-2 block text-muted-foreground">{fb.comment}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </>
      )}
    </Page>
  );
}
