import type { ReactNode } from "react";
import { Link, navigate, useLocation } from "./lib/router";
import { useTheme } from "./lib/stores";
import { cn, FadeIn } from "./components/ui";
import { HomePage } from "./pages/Home";
import { TopicDetailPage, TopicFormPage, TopicsPage } from "./pages/Topics";
import { FeedbackDetailPage, FeedbackFormPage, FeedbackPage } from "./pages/Feedback";

function Missing() {
  return (
    <div data-testid="not-found" className="text-sm text-muted">
      This page does not exist.
    </div>
  );
}

function route(pathname: string): ReactNode {
  const parts = pathname
    .replace(/^\/ui\/?/, "")
    .split("/")
    .filter((part) => part !== "")
    .map((part) => decodeURIComponent(part));
  const resource: string | undefined = parts[0];
  const id: string | undefined = parts[1];
  const action: string | undefined = parts[2];

  if (resource === undefined) return <HomePage />;

  if (resource === "topics") {
    if (id === undefined) return <TopicsPage />;
    if (id === "new") return <TopicFormPage />;
    if (action === undefined) return <TopicDetailPage id={id} />;
    if (action === "edit") return <TopicFormPage id={id} />;
  }

  if (resource === "feedback") {
    if (id === undefined) return <FeedbackPage />;
    if (id === "new") return <FeedbackFormPage />;
    if (action === undefined) return <FeedbackDetailPage id={id} />;
    if (action === "edit") return <FeedbackFormPage id={id} />;
  }

  return <Missing />;
}

export function App() {
  const { pathname } = useLocation();
  return (
    <Shell pathname={pathname}>
      <FadeIn key={pathname}>{route(pathname)}</FadeIn>
    </Shell>
  );
}

function Shell({ pathname, children }: { pathname: string; children: ReactNode }) {
  const theme = useTheme((state) => state.theme);
  const toggle = useTheme((state) => state.toggle);
  const links = [
    { to: "/ui/", label: "Overview", testid: "nav-home", active: pathname === "/ui/" },
    { to: "/ui/feedback", label: "Feedback", testid: "nav-feedback", active: pathname.startsWith("/ui/feedback") },
    { to: "/ui/topics", label: "Topics", testid: "nav-topics", active: pathname.startsWith("/ui/topics") },
  ];
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-line bg-surface/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <button
            type="button"
            className="flex cursor-pointer items-center gap-3"
            onClick={() => navigate("/ui/")}
          >
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-fg">
              CF
            </span>
            <span className="font-semibold text-fg">Customer feedback inbox</span>
          </button>
          <div className="flex flex-wrap items-center gap-1">
            <nav aria-label="Main" className="flex flex-wrap items-center gap-1">
              {links.map((link) => (
                <Link
                  key={link.to}
                  to={link.to}
                  data-testid={link.testid}
                  aria-current={link.active ? "page" : undefined}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-medium text-muted transition-colors hover:bg-accent hover:text-fg",
                    link.active && "bg-accent text-fg",
                  )}
                >
                  {link.label}
                </Link>
              ))}
            </nav>
            <button
              type="button"
              data-testid="theme-toggle"
              onClick={toggle}
              className="ml-2 cursor-pointer rounded-md border border-line px-3 py-1.5 text-xs font-medium text-muted hover:bg-accent hover:text-fg"
            >
              {theme === "dark" ? "Light theme" : "Dark theme"}
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">{children}</main>
    </div>
  );
}
