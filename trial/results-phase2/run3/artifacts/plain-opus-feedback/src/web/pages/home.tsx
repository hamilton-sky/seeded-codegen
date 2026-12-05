import { useQueries, useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { api, errorText, Link, type Feedback, type Page } from "../lib";
import { SentimentBadge, StatusBadge, useTopics } from "../common";
import { Alert, Card, FadeIn, PageHeader, Skeleton, tableCls } from "../ui";

const STATES = ["new", "triaged", "closed"] as const;

function CountCard({ label, value, testid, to, i }: { label: string; value: number; testid: string; to: string; i: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
      <Link to={to} className="block">
        <Card className="p-5 transition-shadow hover:ring-2 hover:ring-ring/30">
          <div className="text-sm text-muted-foreground">{label}</div>
          <div className="mt-1 text-3xl font-semibold tabular-nums" data-testid={testid}>
            {value}
          </div>
        </Card>
      </Link>
    </motion.div>
  );
}

export function HomePage() {
  const total = useQuery({ queryKey: ["feedback", "list", "limit=5"], queryFn: () => api<Page<Feedback>>("/feedback?limit=5") });
  const states = useQueries({
    queries: STATES.map((s) => ({
      queryKey: ["feedback", "list", `status=${s}&limit=1`],
      queryFn: () => api<Page<Feedback>>(`/feedback?status=${s}&limit=1`),
    })),
  });
  const topics = useTopics();
  const all = [total, topics, ...states];
  const error = all.find((q) => q.error)?.error;
  const loading = all.some((q) => q.isPending);

  return (
    <FadeIn>
      <PageHeader title="Dashboard" />
      {error ? (
        <Alert data-testid="home-alert">{errorText(error)}</Alert>
      ) : loading ? (
        <Skeleton rows={6} />
      ) : (
        <div className="space-y-8">
          <div data-testid="home-counts" className="grid grid-cols-2 gap-4 md:grid-cols-5">
            <CountCard i={0} label="Feedback" value={total.data!.total} testid="home-count-feedback-value" to="/ui/feedback" />
            {STATES.map((s, i) => (
              <CountCard key={s} i={i + 1} label={s[0].toUpperCase() + s.slice(1)} value={states[i].data!.total} testid={`home-state-feedback-${s}`} to={`/ui/feedback?status=${s}`} />
            ))}
            <CountCard i={4} label="Topics" value={topics.data!.length} testid="home-count-topics-value" to="/ui/topics" />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <section>
              <h2 className="mb-3 text-lg font-semibold">Average score by topic</h2>
              {topics.data!.length === 0 ? (
                <Card className="p-6 text-sm text-muted-foreground">No topics yet.</Card>
              ) : (
                <div className={tableCls.wrap}>
                  <table className={tableCls.table}>
                    <thead>
                      <tr>
                        <th className={tableCls.th}>Topic</th>
                        <th className={tableCls.th}>Feedback count</th>
                        <th className={tableCls.th}>Average score</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...topics.data!]
                        .sort((a, b) => (a.averageScore ?? 99) - (b.averageScore ?? 99))
                        .map((t) => (
                          <tr key={t.id} className={tableCls.tr}>
                            <td className={tableCls.td}>
                              <Link to={`/ui/topics/${t.id}`} className="text-primary hover:underline">
                                {t.name}
                              </Link>
                            </td>
                            <td className={`${tableCls.td} tabular-nums`}>{t.feedbackCount}</td>
                            <td className={tableCls.td}>
                              {t.averageScore !== null && (
                                <div className="flex items-center gap-2">
                                  <div className="h-2 w-24 overflow-hidden rounded-full bg-muted">
                                    <motion.div
                                      className={t.averageScore <= 6 ? "h-full bg-destructive" : t.averageScore <= 8 ? "h-full bg-warning" : "h-full bg-success"}
                                      initial={{ width: 0 }}
                                      animate={{ width: `${t.averageScore * 10}%` }}
                                    />
                                  </div>
                                  <span className="tabular-nums">{t.averageScore.toFixed(2)}</span>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            <section>
              <h2 className="mb-3 text-lg font-semibold">Latest feedback</h2>
              <ul data-testid="home-latest-feedback" className="space-y-2">
                {total.data!.items.map((f) => (
                  <li key={f.id}>
                    <Link to={`/ui/feedback/${f.id}`} className="block">
                      <Card className="flex items-start gap-3 p-3 transition-colors hover:bg-accent/40">
                        <span className="text-lg font-semibold tabular-nums">{f.score}</span>
                        <span className="line-clamp-2 flex-1 text-sm">{f.comment}</span>
                        <SentimentBadge value={f.sentiment} />
                        <StatusBadge value={f.status} />
                      </Card>
                    </Link>
                  </li>
                ))}
                {total.data!.items.length === 0 && <li className="text-sm text-muted-foreground">No feedback yet.</li>}
              </ul>
            </section>
          </div>
        </div>
      )}
    </FadeIn>
  );
}
