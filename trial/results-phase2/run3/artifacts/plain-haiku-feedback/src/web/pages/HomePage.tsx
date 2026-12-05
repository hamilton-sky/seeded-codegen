import { useQueries, useQuery } from "@tanstack/react-query";

import { Alert, Card, PageHeader, Skeleton } from "../components/ui";
import { api, type FeedbackPage } from "../lib/api";
import { Link, uiPath } from "../lib/router";
import { STATUSES, type Feedback, type Topic } from "../lib/types";

export function HomePage() {
  const totalQuery = useQuery({
    queryKey: ["feedback", "count", "all"],
    queryFn: () => api<FeedbackPage>("/feedback?limit=1"),
  });
  const stateQueries = useQueries({
    queries: STATUSES.map((status) => ({
      queryKey: ["feedback", "count", status],
      queryFn: () => api<FeedbackPage>(`/feedback?status=${status}&limit=1`),
    })),
  });
  const topicsQuery = useQuery({ queryKey: ["topics"], queryFn: () => api<Topic[]>("/topics") });
  const latestQuery = useQuery({
    queryKey: ["feedback", "latest"],
    queryFn: () => api<FeedbackPage>("/feedback?limit=5"),
  });

  const all = [totalQuery, topicsQuery, latestQuery, ...stateQueries];
  const failed = all.find((query) => query.isError);
  const loading = all.some((query) => query.isPending);

  if (failed?.error) {
    return (
      <>
        <PageHeader title="Dashboard" />
        <Alert data-testid="home-alert">{failed.error.message}</Alert>
      </>
    );
  }

  const topics = topicsQuery.data ?? [];
  const latest: Feedback[] = latestQuery.data?.items ?? [];

  return (
    <>
      <PageHeader title="Dashboard" />
      {loading ? (
        <div aria-busy="true" className="grid gap-4">
          <Skeleton />
        </div>
      ) : (
        <div className="space-y-8">
          <div data-testid="home-counts" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Card>
              <p className="text-sm text-muted-foreground">All feedback</p>
              <p data-testid="home-count-feedback-value" className="mt-1 text-3xl font-semibold">
                {totalQuery.data?.total ?? 0}
              </p>
            </Card>
            {STATUSES.map((status, index) => (
              <Card key={status} data-testid={`home-state-feedback-${status}`}>
                <p className="text-sm capitalize text-muted-foreground">{status}</p>
                <p className="mt-1 text-3xl font-semibold">{stateQueries[index]?.data?.total ?? 0}</p>
              </Card>
            ))}
            <Card>
              <p className="text-sm text-muted-foreground">Topics</p>
              <p data-testid="home-count-topics-value" className="mt-1 text-3xl font-semibold">
                {topics.length}
              </p>
            </Card>
          </div>

          <section className="grid gap-6 lg:grid-cols-2">
            <div>
              <h2 className="mb-3 text-lg font-semibold">Average score by topic</h2>
              {topics.length === 0 ? (
                <p className="text-sm text-muted-foreground">No topics yet.</p>
              ) : (
                <table data-testid="home-topic-averages" className="w-full overflow-hidden rounded-xl border border-border bg-card text-left text-sm">
                  <thead className="bg-muted text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Topic</th>
                      <th className="px-3 py-2 font-medium">Feedback count</th>
                      <th className="px-3 py-2 font-medium">Average score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topics.map((topic) => (
                      <tr key={topic.id} data-testid={`home-topic-${topic.id}`} className="border-t border-border">
                        <td className="px-3 py-2">{topic.name}</td>
                        <td className="px-3 py-2">{topic.feedbackCount}</td>
                        <td className="px-3 py-2">{topic.averageScore ?? ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div>
              <h2 className="mb-3 text-lg font-semibold">Newest feedback</h2>
              {latest.length === 0 ? (
                <p className="text-sm text-muted-foreground">No feedback yet.</p>
              ) : (
                <ul data-testid="home-latest-feedback" className="divide-y divide-border rounded-xl border border-border bg-card">
                  {latest.map((item) => (
                    <li key={item.id} className="px-4 py-3">
                      <Link to={uiPath(`/feedback/${item.id}`)} className="text-primary hover:underline">
                        {item.comment}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        Score {item.score} · {item.channel} · {item.receivedAt}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
