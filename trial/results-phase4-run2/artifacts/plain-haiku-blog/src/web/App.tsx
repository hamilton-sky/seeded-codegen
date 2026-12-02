import type { ReactNode } from "react";
import { AuthorDetail, AuthorNew, AuthorsList } from "./pages/authors.tsx";
import { PostDetail, PostForm, PostsList } from "./pages/posts.tsx";
import { useLocation } from "./router.tsx";
import { Alert, Link } from "./ui.tsx";

// Picks the page for a URL such as /ui/posts/<id>/edit.
function resolve(location: string): ReactNode {
  const pathname = location.split("?")[0];
  const segments = pathname
    .replace(/^\/ui/, "")
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => decodeURIComponent(segment));
  const [root, first, second] = segments;

  if (root === undefined || root === "authors") {
    if (first === undefined) return <AuthorsList />;
    if (first === "new" && second === undefined) return <AuthorNew />;
    if (second === undefined) return <AuthorDetail id={first} />;
  }
  if (root === "posts") {
    if (first === undefined) return <PostsList />;
    if (first === "new" && second === undefined) return <PostForm />;
    if (second === undefined) return <PostDetail id={first} />;
    if (second === "edit") return <PostForm id={first} />;
  }
  return <Alert testid="app-alert">not found</Alert>;
}

export function App() {
  const location = useLocation();
  return (
    <>
      <header className="site-header">
        <strong>Blog</strong>
        <nav>
          <Link to="/ui/authors">Authors</Link>
          <Link to="/ui/posts">Posts</Link>
        </nav>
      </header>
      <main key={location.split("?")[0]}>{resolve(location)}</main>
    </>
  );
}
