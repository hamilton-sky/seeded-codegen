import { motion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "./components/ui";
import { Link, uiPath, useRoute } from "./lib/router";
import { useTheme } from "./lib/theme";
import { cn } from "./lib/utils";
import { FeedbackDetailPage } from "./pages/FeedbackDetailPage";
import { FeedbackFormPage } from "./pages/FeedbackFormPage";
import { FeedbackListPage } from "./pages/FeedbackListPage";
import { HomePage } from "./pages/HomePage";
import { TopicDetailPage, TopicFormPage, TopicListPage } from "./pages/TopicPages";

function NavItem({ to, label, testid, active }: { to: string; label: string; testid: string; active: boolean }) {
  return (
    <Link
      to={uiPath(to)}
      data-testid={testid}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-md px-3 py-2 text-sm font-medium transition-colors",
        active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
      )}
    >
      {label}
    </Link>
  );
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  return (
    <Button
      variant="outline"
      size="sm"
      data-testid="theme-toggle"
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
    >
      {theme === "dark" ? "Light theme" : "Dark theme"}
    </Button>
  );
}

function Screen({ children }: { children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}

function Routes({ path }: { path: string }) {
  const [resource, first, second] = path.split("/").filter(Boolean);

  if (!resource) return <HomePage />;

  if (resource === "feedback") {
    if (!first) return <FeedbackListPage />;
    if (first === "new") return <FeedbackFormPage mode="create" />;
    if (second === "edit") return <FeedbackFormPage mode="edit" id={first} />;
    if (!second) return <FeedbackDetailPage id={first} />;
  }

  if (resource === "topics") {
    if (!first) return <TopicListPage />;
    if (first === "new") return <TopicFormPage mode="create" />;
    if (second === "edit") return <TopicFormPage mode="edit" id={first} />;
    if (!second) return <TopicDetailPage id={first} />;
  }

  return <p data-testid="app-not-found" className="text-muted-foreground">Nothing is shown at this address.</p>;
}

export function App() {
  const route = useRoute();
  const [menuOpen, setMenuOpen] = useState(false);

  // Closing the narrow-screen menu when the page changes.
  useEffect(() => {
    setMenuOpen(false);
  }, [route.path]);

  const section = route.path.split("/")[1] ?? "";

  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-card/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link to={uiPath("/")} className="font-semibold text-primary">
            Customer feedback inbox
          </Link>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="md:hidden"
              data-testid="nav-menu-button"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              Menu
            </Button>
            <ThemeToggle />
          </div>
        </div>
        <nav
          aria-label="Main"
          className={cn("mx-auto max-w-6xl flex-col gap-1 px-4 pb-3 md:flex md:flex-row", menuOpen ? "flex" : "hidden")}
        >
          <NavItem to="/" label="Dashboard" testid="nav-home" active={section === ""} />
          <NavItem to="/feedback" label="Feedback" testid="nav-feedback" active={section === "feedback"} />
          <NavItem to="/topics" label="Topics" testid="nav-topics" active={section === "topics"} />
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Screen key={route.path}>
          <Routes path={route.path} />
        </Screen>
      </main>
    </div>
  );
}
