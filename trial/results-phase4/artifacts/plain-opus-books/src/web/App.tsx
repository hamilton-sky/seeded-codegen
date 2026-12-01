import { DashboardShell, ThemeControl } from "panel-frame-ui";
import { BASE, linkClick, useLocation } from "./router.ts";
import { BookList } from "./pages/BookList.tsx";
import { BookDetail } from "./pages/BookDetail.tsx";
import { BookForm } from "./pages/BookForm.tsx";
import { NotFound } from "./pages/NotFound.tsx";

function route(path: string, search: string) {
  if (path === "/" || path === "/books") return <BookList search={search} />;
  if (path === "/books/new") return <BookForm key="new" />;
  const edit = /^\/books\/([^/]+)\/edit$/.exec(path);
  if (edit) return <BookForm key={`edit-${edit[1]}`} id={decodeURIComponent(edit[1])} />;
  const detail = /^\/books\/([^/]+)$/.exec(path);
  if (detail) return <BookDetail key={detail[1]} id={decodeURIComponent(detail[1])} />;
  return <NotFound />;
}

export function App() {
  const { path, search } = useLocation();
  const onBooks = path === "/" || path.startsWith("/books");
  return (
    <DashboardShell
      brand={<span className="pf-brand">Bookstore</span>}
      navigation={
        <a
          className="pf-sidebar-link"
          href={`${BASE}/books`}
          aria-current={onBooks ? "page" : undefined}
          onClick={linkClick("/books")}
        >
          Books
        </a>
      }
      toolbar={<ThemeControl />}
    >
      {route(path, search)}
    </DashboardShell>
  );
}
