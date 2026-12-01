import { AuthorDetail, AuthorNew, AuthorsList } from "./authors.tsx";
import { PostDetail, PostForm, PostsList } from "./posts.tsx";
import { Alert, Layout } from "./ui.tsx";

// Client routes under /ui. The server answers every extensionless /ui path with index.html.
export function App() {
  const parts = window.location.pathname.split("/").filter((p) => p !== "");
  const search = window.location.search;
  const [, resource, id, action] = parts;

  if (parts[0] !== "ui") return <NotFound />;
  if (resource === undefined) return <AuthorsList />;

  if (resource === "authors") {
    if (id === undefined) return <AuthorsList />;
    if (id === "new") return <AuthorNew />;
    return <AuthorDetail id={id} />;
  }

  if (resource === "posts") {
    if (id === undefined) return <PostsList search={search} />;
    if (id === "new") return <PostForm />;
    if (action === "edit") return <PostForm id={id} />;
    return <PostDetail id={id} />;
  }

  return <NotFound />;
}

function NotFound() {
  return (
    <Layout>
      <Alert testid="app-alert" message="not found" />
    </Layout>
  );
}
