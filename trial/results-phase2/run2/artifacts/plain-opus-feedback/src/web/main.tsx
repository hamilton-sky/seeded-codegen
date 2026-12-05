import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import "./styles.css";
import {
  api,
  errorText,
  formatWhen,
  Link,
  useLocation,
  useTheme,
  type Feedback,
  type Page,
  type Topic,
} from "./lib";
import { Alert, Badge, Button, Card, FadeIn, Loading, PageHeader } from "./ui";
import { FeedbackDetail, FeedbackForm, FeedbackList, SentimentBadge, StatusBadge } from "./feedback";
import { TopicDetail, TopicForm, TopicList } from "./topics";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 5_000 } },
});

const useNav = create<{ open: boolean; setOpen: (v: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

function NavLinks({ active }: { active: string }) {
  const setOpen = useNav((s) => s.setOpen);
  const items = [
    { href: "/ui/", label: "Dashboard", key: "home", testId: "nav-home" },
    { href: "/ui/feedback", label: "Feedback", key: "feedback", testId: "nav-feedback" },
    { href: "/ui/topics", label: "Topics", key: "topics", testId: "nav-topics" },
  ];
  return (
    <>
      {items.map((i) => (
        <Link
          key={i.key}
          href={i.href}
          data-testid={i.testId}
          onClick={() => setOpen(false)}
          aria-current={active === i.key ? "page" : undefined}
          className={
            "rounded-md px-3 py-2 text-sm font-medium transition-colors " +
            (active === i.key
              ? "bg-accent text-accent-foreground"
              : "text-muted-foreground hover:bg-muted hover:text-foreground")
          }
        >
          {i.label}
        </Link>
      ))}
    </>
  );
}

function Shell({ active, children }: { active: string; children: ReactNode }) {
  const { theme, toggle } = useTheme();
  const { open, setOpen } = useNav();
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
          <Link href="/ui/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-primary text-xs text-primary-foreground">
              FI
            </span>
            Feedback inbox
          </Link>
          <nav aria-label="Main" className="hidden flex-1 items-center gap-1 md:flex">
            <NavLinks active={active} />
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={toggle} aria-label="Toggle theme">
              {theme === "dark" ? "☀ Light" : "☾ Dark"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="md:hidden"
              data-testid="nav-menu-button"
              aria-expanded={open}
              aria-label="Menu"
              onClick={() => setOpen(!open)}
            >
              Menu
            </Button>
          </div>
        </div>
        {open ? (
          <nav aria-label="Main mobile" className="flex flex-col gap-1 border-t border-border px-4 py-2 md:hidden">
            <NavLinks active={active} />
          </nav>
        ) : null}
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </div>
  );
}

interface Overview {
  total: number;
  topics: Topic[];
  states: Record<string, number>;
  latest: Feedback[];
}

async function loadOverview(): Promise<Overview> {
  const [all, n, t, c, topics] = await Promise.all([
    api<Page<Feedback>>("GET", "/feedback?limit=5"),
    api<Page<Feedback>>("GET", "/feedback?status=new&limit=1"),
    api<Page<Feedback>>("GET", "/feedback?status=triaged&limit=1"),
    api<Page<Feedback>>("GET", "/feedback?status=closed&limit=1"),
    api<Topic[]>("GET", "/topics"),
  ]);
  return {
    total: all.total,
    latest: all.items,
    topics,
    states: { new: n.total, triaged: t.total, closed: c.total },
  };
}

function CountCard({ title, testId, value, href }: { title: string; testId: string; value: number; href: string }) {
  return (
    <Link href={href} className="block">
      <Card className="p-5 transition-transform duration-200 hover:-translate-y-0.5">
        <div className="text-sm text-muted-foreground">{title}</div>
        <div data-testid={testId} className="mt-1 text-3xl font-semibold tabular-nums">
          {value}
        </div>
      </Card>
    </Link>
  );
}

function Home() {
  const q = useQuery({ queryKey: ["overview"], queryFn: loadOverview });
  return (
    <>
      <PageHeader title="Dashboard">
        <Link href="/ui/feedback/new">
          <Button>New feedback</Button>
        </Link>
      </PageHeader>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <Alert data-testid="home-alert">{errorText(q.error)}</Alert>
      ) : (
        <FadeIn className="space-y-8">
          <div data-testid="home-counts" className="grid grid-cols-2 gap-4 md:grid-cols-5">
            <CountCard title="Feedback" testId="home-count-feedback-value" value={q.data.total} href="/ui/feedback" />
            {(["new", "triaged", "closed"] as const).map((s) => (
              <CountCard
                key={s}
                title={s.charAt(0).toUpperCase() + s.slice(1)}
                testId={`home-state-feedback-${s}`}
                value={q.data.states[s] ?? 0}
                href={`/ui/feedback?status=${s}`}
              />
            ))}
            <CountCard title="Topics" testId="home-count-topics-value" value={q.data.topics.length} href="/ui/topics" />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="p-5">
              <h2 className="mb-3 font-semibold">Average score by topic</h2>
              {q.data.topics.length === 0 ? (
                <p className="text-sm text-muted-foreground">No topics yet.</p>
              ) : (
                <ul data-testid="home-topic-averages" className="space-y-2">
                  {[...q.data.topics]
                    .sort((a, b) => (a.averageScore ?? 99) - (b.averageScore ?? 99))
                    .map((t) => (
                      <li key={t.id} className="flex items-center gap-3 text-sm">
                        <Link href={`/ui/topics/${t.id}`} className="w-40 truncate hover:underline">
                          {t.name}
                        </Link>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary transition-all duration-500"
                            style={{ width: `${((t.averageScore ?? 0) / 10) * 100}%` }}
                          />
                        </div>
                        <span className="w-24 text-right tabular-nums text-muted-foreground">
                          {t.averageScore === null ? "—" : t.averageScore.toFixed(2)} ({t.feedbackCount})
                        </span>
                      </li>
                    ))}
                </ul>
              )}
            </Card>
            <Card className="p-5">
              <h2 className="mb-3 font-semibold">Latest feedback</h2>
              {q.data.latest.length === 0 ? (
                <p className="text-sm text-muted-foreground">No feedback yet.</p>
              ) : (
                <ul data-testid="home-latest-feedback" className="divide-y divide-border">
                  {q.data.latest.map((f) => (
                    <li key={f.id} className="flex items-start gap-3 py-2 text-sm">
                      <Badge tone="primary" className="tabular-nums">
                        {f.score}
                      </Badge>
                      <div className="min-w-0 flex-1">
                        <Link href={`/ui/feedback/${f.id}`} className="line-clamp-1 hover:underline">
                          {f.comment}
                        </Link>
                        <div className="text-xs text-muted-foreground">{formatWhen(f.receivedAt)}</div>
                      </div>
                      <SentimentBadge value={f.sentiment} />
                      <StatusBadge value={f.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </FadeIn>
      )}
    </>
  );
}

function NotFound() {
  return (
    <Alert data-testid="home-alert">
      That page does not exist. <Link href="/ui/" className="underline">Go to the dashboard</Link>.
    </Alert>
  );
}

function App() {
  const { path } = useLocation();
  const parts = path.split("/").filter(Boolean);
  const [res, id, sub] = parts;
  let active = "home";
  let page: ReactNode;
  if (parts.length === 0) {
    page = <Home />;
  } else if (res === "feedback" || res === "topics") {
    active = res;
    const isFeedback = res === "feedback";
    if (parts.length === 1) page = isFeedback ? <FeedbackList /> : <TopicList />;
    else if (id === "new" && parts.length === 2) page = isFeedback ? <FeedbackForm /> : <TopicForm />;
    else if (parts.length === 2 && id) page = isFeedback ? <FeedbackDetail id={id} /> : <TopicDetail id={id} />;
    else if (parts.length === 3 && sub === "edit" && id)
      page = isFeedback ? <FeedbackForm id={id} /> : <TopicForm id={id} />;
    else page = <NotFound />;
  } else {
    page = <NotFound />;
  }
  return (
    <Shell active={active}>
      <div key={path}>{page}</div>
    </Shell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
