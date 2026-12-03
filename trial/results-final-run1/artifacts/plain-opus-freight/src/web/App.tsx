import { Alert, Button } from "./components/ui";
import { Link, useLocation } from "./lib/router";
import { useTheme } from "./lib/theme";
import { cn } from "./lib/utils";
import { DetailPage } from "./pages/DetailPage";
import { FormPage } from "./pages/FormPage";
import { ListPage } from "./pages/ListPage";
import { ORDER, RESOURCES, isResource } from "./resources";

function Route({ path }: { path: string }) {
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const [first, second, third] = parts;
  if (parts.length === 0) return <ListPage def={RESOURCES[ORDER[0]]} />;
  if (!isResource(first) || parts.length > 3 || (third !== undefined && third !== "edit")) {
    return <Alert>Page not found.</Alert>;
  }
  const def = RESOURCES[first];
  if (second === undefined) return <ListPage key={def.path} def={def} />;
  if (second === "new") return <FormPage key={`${def.path}:new`} def={def} />;
  if (third === "edit") return <FormPage key={`${def.path}:${second}:edit`} def={def} id={second} />;
  return <DetailPage key={`${def.path}:${second}`} def={def} id={second} />;
}

function ThemeToggle() {
  const { theme, toggle } = useTheme();
  return (
    <Button variant="ghost" size="sm" onClick={toggle} aria-label="Toggle theme" title="Toggle theme">
      {theme === "dark" ? "☀ Light" : "☾ Dark"}
    </Button>
  );
}

export function App() {
  const { path } = useLocation();
  const section = path.split("/").filter(Boolean)[0] ?? ORDER[0];
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-10 border-b border-border bg-surface/85 backdrop-blur">
        <div className="mx-auto flex h-11 max-w-6xl items-center gap-4 px-4">
          <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-accent" />
            Dispatch desk
          </Link>
          <nav className="flex items-center gap-1">
            {ORDER.map((key) => (
              <Link
                key={key}
                to={`/${key}`}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[13px] text-muted transition-colors hover:bg-raised hover:text-foreground",
                  section === key && "bg-raised text-foreground",
                )}
              >
                {RESOURCES[key].title}
              </Link>
            ))}
          </nav>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-4">
        <Route path={path} />
      </main>
    </div>
  );
}
