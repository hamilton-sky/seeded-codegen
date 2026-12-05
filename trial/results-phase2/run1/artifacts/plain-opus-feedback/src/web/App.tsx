import type { ReactNode } from "react";
import { FeedbackDetail, FeedbackEdit, FeedbackList, FeedbackNew } from "./FeedbackPages";
import { Home } from "./Home";
import { cn } from "./lib";
import { Link, ui, useLocation } from "./router";
import { useTheme } from "./theme";
import { TopicDetail, TopicEdit, TopicList, TopicNew } from "./TopicPages";
import { Button, Card, FadeIn } from "./ui";

function route(pathname: string): { key: string; node: ReactNode } {
  const path = pathname.replace(/^\/ui/, "").replace(/\/+$/, "") || "/";
  const parts = path.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
  const [resource, id, extra] = parts;
  if (parts.length === 0) return { key: "home", node: <Home /> };
  if (resource === "feedback") {
    if (parts.length === 1) return { key: "feedback", node: <FeedbackList /> };
    if (id === "new" && parts.length === 2) return { key: "feedback-new", node: <FeedbackNew /> };
    if (parts.length === 2) return { key: `feedback-${id}`, node: <FeedbackDetail id={id} /> };
    if (extra === "edit" && parts.length === 3)
      return { key: `feedback-${id}-edit`, node: <FeedbackEdit id={id} /> };
  }
  if (resource === "topics") {
    if (parts.length === 1) return { key: "topics", node: <TopicList /> };
    if (id === "new" && parts.length === 2) return { key: "topics-new", node: <TopicNew /> };
    if (parts.length === 2) return { key: `topics-${id}`, node: <TopicDetail id={id} /> };
    if (extra === "edit" && parts.length === 3) return { key: `topics-${id}-edit`, node: <TopicEdit id={id} /> };
  }
  return {
    key: "missing",
    node: (
      <Card className="p-8 text-center">
        <h1 className="text-lg font-semibold">Page not found</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          <Link to={ui("/")} className="text-primary underline-offset-4 hover:underline">
            Back to the dashboard
          </Link>
        </p>
      </Card>
    ),
  };
}

function NavLink({ to, testId, active, children }: { to: string; testId?: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      to={to}
      data-testid={testId}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
        active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <Button variant="ghost" size="sm" onClick={() => setTheme(next)} aria-label={`Use the ${next} theme`}>
      {theme === "dark" ? "☀︎ Light" : "☾ Dark"}
    </Button>
  );
}

export function App() {
  const { pathname } = useLocation();
  const current = route(pathname);
  const section = pathname.replace(/^\/ui\/?/, "").split("/")[0] ?? "";
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-10 border-b border-border bg-card/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <Link to={ui("/")} className="flex items-center gap-2 font-semibold tracking-tight text-foreground">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-primary text-sm text-primary-foreground">
              ◡
            </span>
            Feedback inbox
          </Link>
          <nav aria-label="Main" className="flex flex-1 flex-wrap items-center gap-1">
            <NavLink to={ui("/")} active={section === ""}>
              Dashboard
            </NavLink>
            <NavLink to={ui("/feedback")} testId="nav-feedback" active={section === "feedback"}>
              Feedback
            </NavLink>
            <NavLink to={ui("/topics")} testId="nav-topics" active={section === "topics"}>
              Topics
            </NavLink>
          </nav>
          <ThemeToggle />
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <FadeIn key={current.key}>{current.node}</FadeIn>
      </main>
    </div>
  );
}
