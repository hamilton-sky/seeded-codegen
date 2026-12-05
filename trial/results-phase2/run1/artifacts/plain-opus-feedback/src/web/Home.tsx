import { useQuery } from "@tanstack/react-query";
import { SentimentBadge, StatusBadge } from "./bits";
import { api, errorMessage, formatTime, STATUSES, type Feedback, type Page, type Topic } from "./lib";
import { Link, ui } from "./router";
import { Alert, Card, LoadingBlock, PageHeader, Skeleton } from "./ui";

const STATUS_TEXT: Record<string, string> = { new: "New", triaged: "Triaged", closed: "Closed" };

export function Home() {
  const counts = useQuery({
    queryKey: ["feedback", "counts"],
    queryFn: async () => {
      const [all, ...byStatus] = await Promise.all([
        api<Page<Feedback>>("/feedback?limit=5"),
        ...STATUSES.map((status) => api<Page<Feedback>>(`/feedback?status=${status}&limit=1`)),
      ]);
      const states: Record<string, number> = {};
      STATUSES.forEach((status, index) => {
        states[status] = byStatus[index]?.total ?? 0;
      });
      return { total: all.total, latest: all.items, states };
    },
  });
  const topics = useQuery({ queryKey: ["topics"], queryFn: () => api<Topic[]>("/topics") });

  const error = counts.error ?? topics.error;
  const loading = counts.isPending || topics.isPending;
  const names = new Map((topics.data ?? []).map((topic) => [topic.id, topic.name]));
  const ranked = [...(topics.data ?? [])].sort((a, b) => {
    if (a.averageScore === null) return b.averageScore === null ? a.name.localeCompare(b.name) : 1;
    if (b.averageScore === null) return -1;
    return a.averageScore - b.averageScore;
  });

  return (
    <div>
      <PageHeader title="Dashboard" description="What customers are telling us, and which topics make them unhappy." />
      {error ? (
        <Alert data-testid="home-alert" className="mb-6">
          {errorMessage(error)}
        </Alert>
      ) : null}
      {loading && !error ? (
        <div aria-busy="true" className="grid grid-cols-2 gap-4 md:grid-cols-5">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-24" />
          ))}
        </div>
      ) : null}
      {!loading && !error && counts.data && topics.data ? (
        <div className="flex flex-col gap-8">
          <div data-testid="home-counts" className="grid grid-cols-2 gap-4 md:grid-cols-5">
            <CountCard label="Feedback" testId="home-count-feedback-value" value={counts.data.total} to={ui("/feedback")} />
            {STATUSES.map((status) => (
              <CountCard
                key={status}
                label={STATUS_TEXT[status] ?? status}
                testId={`home-state-feedback-${status}`}
                value={counts.data.states[status] ?? 0}
                to={ui(`/feedback?status=${status}`)}
              />
            ))}
            <CountCard label="Topics" testId="home-count-topics-value" value={topics.data.length} to={ui("/topics")} />
          </div>

          <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
            <Card className="p-5">
              <h2 className="mb-1 text-base font-semibold">Average score by topic</h2>
              <p className="mb-4 text-xs text-muted-foreground">Lowest first: these topics make people unhappy.</p>
              {ranked.length === 0 ? (
                <p className="text-sm text-muted-foreground">No topics yet.</p>
              ) : (
                <ul data-testid="home-topic-averages" className="flex flex-col gap-3">
                  {ranked.map((topic) => (
                    <li key={topic.id} className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <Link to={ui(`/topics/${topic.id}`)} className="font-medium hover:text-primary">
                          {topic.name}
                        </Link>
                        <span className="text-muted-foreground tabular-nums">
                          {topic.averageScore === null ? "—" : topic.averageScore.toFixed(2)}
                          <span className="ml-2 text-xs">({topic.feedbackCount})</span>
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className={
                            topic.averageScore === null
                              ? ""
                              : topic.averageScore <= 6
                                ? "h-full rounded-full bg-destructive transition-all duration-500"
                                : topic.averageScore < 9
                                  ? "h-full rounded-full bg-warning transition-all duration-500"
                                  : "h-full rounded-full bg-success transition-all duration-500"
                          }
                          style={{ width: `${((topic.averageScore ?? 0) / 10) * 100}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card className="p-5">
              <h2 className="mb-4 text-base font-semibold">Latest feedback</h2>
              {counts.data.latest.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing yet.</p>
              ) : (
                <ul data-testid="home-latest-feedback" className="flex flex-col divide-y divide-border">
                  {counts.data.latest.map((item) => (
                    <li key={item.id} className="py-2.5">
                      <Link to={ui(`/feedback/${item.id}`)} className="block hover:text-primary">
                        <span className="line-clamp-2 text-sm">{item.comment}</span>
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <SentimentBadge sentiment={item.sentiment} score={item.score} />
                        <StatusBadge status={item.status} />
                        <span>{formatTime(item.receivedAt)}</span>
                        {item.topicIds.map((tid) => (
                          <span key={tid}>#{names.get(tid) ?? tid}</span>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      ) : null}
      {loading && !error ? <LoadingBlock rows={3} /> : null}
    </div>
  );
}

function CountCard({ label, value, testId, to }: { label: string; value: number; testId: string; to: string }) {
  return (
    <Link to={to} className="group">
      <Card className="p-4 transition-all duration-200 group-hover:-translate-y-0.5 group-hover:border-ring/50">
        <div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</div>
        <div data-testid={testId} className="mt-2 text-3xl font-semibold tabular-nums">
          {value}
        </div>
      </Card>
    </Link>
  );
}
