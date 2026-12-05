import { Alert, Card, PageHeader, SentimentBadge, StatusBadge } from "../components/ui";
import { Link } from "../lib/router";
import { errorMessage } from "../lib/api";
import { formatAverage, formatWhen } from "../lib/format";
import { useFeedbackTotal, useLatestFeedback, useTopics } from "../lib/queries";
import { STATUSES } from "../lib/types";

export function HomePage() {
  const topics = useTopics();
  const total = useFeedbackTotal();
  const newCount = useFeedbackTotal("new");
  const triagedCount = useFeedbackTotal("triaged");
  const closedCount = useFeedbackTotal("closed");
  const latest = useLatestFeedback();

  const counts = { new: newCount, triaged: triagedCount, closed: closedCount };
  const failed = [topics, total, newCount, triagedCount, closedCount, latest].find((q) => q.error);
  const busy = [topics, total, newCount, triagedCount, closedCount, latest].some((q) => q.isPending);

  return (
    <div aria-busy={busy} className="space-y-6">
      <PageHeader
        title="Overview"
        description="How customers rate their deliveries, and what they talk about."
      />
      {failed && <Alert data-testid="home-alert">{errorMessage(failed.error)}</Alert>}

      <section data-testid="home-counts" className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <Card>
          <p className="text-sm text-muted">Feedback</p>
          <p data-testid="home-count-feedback-value" className="mt-1 text-3xl font-semibold tabular-nums">
            {total.data ?? "–"}
          </p>
        </Card>
        {STATUSES.map((status) => (
          <Card key={status}>
            <p className="text-sm capitalize text-muted">{status}</p>
            <p
              data-testid={`home-state-feedback-${status}`}
              className="mt-1 text-3xl font-semibold tabular-nums"
            >
              {counts[status].data ?? "–"}
            </p>
          </Card>
        ))}
        <Card>
          <p className="text-sm text-muted">Topics</p>
          <p data-testid="home-count-topics-value" className="mt-1 text-3xl font-semibold tabular-nums">
            {topics.data ? topics.data.length : "–"}
          </p>
        </Card>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="font-semibold">Average score by topic</h2>
          {topics.data?.length === 0 && <p className="mt-3 text-sm text-muted">No topics yet.</p>}
          <ul data-testid="home-topic-averages" className="mt-3 divide-y divide-line">
            {(topics.data ?? []).map((topic) => (
              <li key={topic.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="text-fg">{topic.name}</span>
                <span className="tabular-nums text-fg">
                  {topic.averageScore === null ? "No feedback" : formatAverage(topic.averageScore)}
                  {topic.averageScore !== null && (
                    <span className="ml-2 text-muted">({topic.feedbackCount})</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Latest feedback</h2>
            <Link to="/ui/feedback" className="text-sm text-primary hover:underline">
              See all
            </Link>
          </div>
          <ul data-testid="home-latest-feedback" className="mt-3 divide-y divide-line">
            {(latest.data?.items ?? []).map((item) => (
              <li key={item.id} className="space-y-1 py-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/ui/feedback/${item.id}`} className="text-primary hover:underline">
                    {formatWhen(item.receivedAt)}
                  </Link>
                  <SentimentBadge value={item.sentiment} />
                  <StatusBadge value={item.status} />
                </div>
                <p className="truncate text-muted">{item.comment}</p>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
