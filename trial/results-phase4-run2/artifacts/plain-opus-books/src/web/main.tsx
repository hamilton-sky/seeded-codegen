import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Alert, DashboardShell, ThemeControl, ThemeProvider } from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./theme.css";
import { Link, RouterProvider, useRouter } from "./router.tsx";
import { BookDetail, BookFormPage, BooksList } from "./books.tsx";

function Routes() {
  const { pathname } = useRouter();
  const parts = pathname.replace(/^\/ui\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);

  if (parts.length === 0) return <BooksList />;
  if (parts[0] === "books") {
    if (parts.length === 1) return <BooksList />;
    if (parts.length === 2 && parts[1] === "new") return <BookFormPage />;
    if (parts.length === 2) return <BookDetail id={parts[1]!} />;
    if (parts.length === 3 && parts[2] === "edit") return <BookFormPage id={parts[1]!} />;
  }
  return (
    <Alert tone="error" data-testid="books-alert">
      Page not found
    </Alert>
  );
}

function App() {
  const { pathname } = useRouter();
  const onBooks = pathname === "/ui" || pathname === "/ui/" || pathname.startsWith("/ui/books");
  return (
    <DashboardShell
      brand={<strong>Bookstore</strong>}
      navigation={
        <nav className="app-nav" aria-label="Sections">
          <Link href="/ui/books" aria-current={onBooks ? "page" : undefined}>
            Books
          </Link>
        </nav>
      }
      toolbar={<ThemeControl />}
    >
      <Routes />
    </DashboardShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <RouterProvider>
        <App />
      </RouterProvider>
    </ThemeProvider>
  </StrictMode>,
);
