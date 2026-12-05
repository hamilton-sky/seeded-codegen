import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import "./styles.css";
import { Link, queryClient, useLocation, useTheme } from "./lib";
import { Button, cn } from "./ui";
import { HomePage } from "./pages/home";
import { TopicDetail, TopicForm, TopicList } from "./pages/topics";
import { FeedbackDetail, FeedbackForm, FeedbackList } from "./pages/feedback";

function NotFound() {
  return (
    <div role="alert" className="rounded-md border bg-card p-6">
      Page not found. <Link to="/ui/" className="text-primary underline">Go to the dashboard</Link>
    </div>
  );
}

function route(path: string): React.ReactNode {
  if (path === "/") return <HomePage />;
  const parts = path.split("/").filter(Boolean);
  const [res, id, sub] = parts;
  if (res === "feedback") {
    if (!id) return <FeedbackList />;
    if (id === "new" && !sub) return <FeedbackForm key="new" />;
    if (!sub) return <FeedbackDetail key={id} id={id} />;
    if (sub === "edit" && parts.length === 3) return <FeedbackForm key={`edit-${id}`} id={id} />;
  }
  if (res === "topics") {
    if (!id) return <TopicList />;
    if (id === "new" && !sub) return <TopicForm key="new" />;
    if (!sub) return <TopicDetail key={id} id={id} />;
    if (sub === "edit" && parts.length === 3) return <TopicForm key={`edit-${id}`} id={id} />;
  }
  return <NotFound />;
}

function Shell() {
  const { path } = useLocation();
  const [theme, setTheme] = useTheme();
  const nav = [
    { to: "/ui/", label: "Dashboard", id: "nav-home", active: path === "/" },
    { to: "/ui/feedback", label: "Feedback", id: "nav-feedback", active: path.startsWith("/feedback") },
    { to: "/ui/topics", label: "Topics", id: "nav-topics", active: path.startsWith("/topics") },
  ];
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b bg-card/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link to="/ui/" className="flex items-center gap-2 font-semibold">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-primary text-primary-foreground">≈</span>
            Feedback inbox
          </Link>
          <nav className="flex flex-wrap gap-1" aria-label="Main">
            {nav.map((n) => (
              <Link
                key={n.id}
                to={n.to}
                data-testid={n.id}
                aria-current={n.active ? "page" : undefined}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm transition-colors hover:bg-accent",
                  n.active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground",
                )}
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
            {theme === "dark" ? "☀ Light" : "☾ Dark"}
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">{route(path)}</main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <Shell />
    </QueryClientProvider>
  </React.StrictMode>,
);
