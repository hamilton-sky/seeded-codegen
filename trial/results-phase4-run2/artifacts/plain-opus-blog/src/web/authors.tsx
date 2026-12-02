import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, DescriptionList, EmptyState, Form, PageHeader, TextField } from "panel-frame-ui";
import { authorCreateSchema, type Author } from "../shared/authors.ts";
import type { Post } from "../shared/posts.ts";
import { api, errorMessage } from "./api.ts";
import { DataTable, DeleteDialog, Loading, fieldLabel, showValue, validate } from "./components.tsx";
import { Link, navigate } from "./router.tsx";

type Load<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: T };

export function AuthorsList() {
  const [load, setLoad] = useState<Load<Author[]>>({ state: "loading" });

  useEffect(() => {
    let live = true;
    api<Author[]>("GET", "/authors")
      .then((data) => live && setLoad({ state: "ready", data }))
      .catch((err) => live && setLoad({ state: "error", message: errorMessage(err) }));
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="app-stack">
      <PageHeader
        title="Authors"
        actions={
          <Button data-testid="authors-new" onClick={() => navigate("/authors/new")}>
            New
          </Button>
        }
      />
      {load.state === "loading" ? <Loading /> : null}
      {load.state === "error" ? (
        <Alert tone="error" data-testid="authors-alert">
          {load.message}
        </Alert>
      ) : null}
      {load.state === "ready" && load.data.length === 0 ? (
        <div data-testid="authors-empty">
          <EmptyState title="No authors yet" description="Add the first author to start writing posts." />
        </div>
      ) : null}
      {load.state === "ready" && load.data.length > 0 ? (
        <DataTable
          testid="authors"
          caption="Authors"
          rows={load.data}
          columns={[
            {
              key: "name",
              header: fieldLabel("name"),
              cell: (a) => (
                <Link className="app-link" to={`/authors/${a.id}`}>
                  {a.name}
                </Link>
              ),
            },
          ]}
        />
      ) : null}
    </div>
  );
}

export function AuthorNew() {
  const [name, setName] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const checked = validate(authorCreateSchema, { name });
    if (!checked.ok) {
      setFieldErrors(checked.fieldErrors);
      setFormError(checked.formError);
      return;
    }
    setFieldErrors({});
    setFormError(undefined);
    setSaving(true);
    try {
      const created = await api<Author>("POST", "/authors", checked.data);
      navigate(`/authors/${created.id}`);
    } catch (err) {
      setFormError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <div className="app-stack">
      <PageHeader title="New author" />
      <Form
        noValidate
        onSubmit={submit}
        busy={saving}
        error={formError ? <span data-testid="authors-form-error">{formError}</span> : undefined}
        actions={
          <Button type="submit" data-testid="authors-submit" disabled={saving}>
            Create
          </Button>
        }
      >
        <TextField
          id="authors-field-name"
          data-testid="authors-field-name"
          label={fieldLabel("name")}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={fieldErrors.name}
        />
      </Form>
    </div>
  );
}

export function AuthorDetail({ id }: { id: string }) {
  const [load, setLoad] = useState<Load<Author>>({ state: "loading" });
  const [posts, setPosts] = useState<Load<Post[]>>({ state: "loading" });
  const [alert, setAlert] = useState<string | undefined>();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let live = true;
    setLoad({ state: "loading" });
    setPosts({ state: "loading" });
    api<Author>("GET", `/authors/${encodeURIComponent(id)}`)
      .then((data) => live && setLoad({ state: "ready", data }))
      .catch((err) => live && setLoad({ state: "error", message: errorMessage(err) }));
    api<Post[]>("GET", `/authors/${encodeURIComponent(id)}/posts`)
      .then((data) => live && setPosts({ state: "ready", data }))
      .catch((err) => live && setPosts({ state: "error", message: errorMessage(err) }));
    return () => {
      live = false;
    };
  }, [id]);

  async function remove() {
    setDeleting(true);
    try {
      await api("DELETE", `/authors/${encodeURIComponent(id)}`);
      setConfirmOpen(false);
      navigate("/authors");
    } catch (err) {
      setConfirmOpen(false);
      setAlert(errorMessage(err));
      setDeleting(false);
    }
  }

  if (load.state === "loading") return <Loading />;
  if (load.state === "error") {
    return (
      <div className="app-stack">
        <PageHeader title="Author" />
        <Alert tone="error" data-testid="authors-alert">
          {load.message}
        </Alert>
      </div>
    );
  }

  const author = load.data;
  return (
    <div className="app-stack">
      <PageHeader
        eyebrow="Author"
        title={author.name}
        actions={
          <div className="app-actions">
            <Button variant="danger" data-testid="authors-delete" onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </div>
        }
      />
      {alert ? (
        <Alert tone="error" data-testid="authors-alert">
          {alert}
        </Alert>
      ) : null}
      <DescriptionList
        data-testid="authors-detail"
        items={[
          { label: "Id", value: author.id },
          { label: fieldLabel("name"), value: author.name },
        ]}
      />
      <h2 className="app-section-title">Posts</h2>
      {posts.state === "loading" ? <Loading label="Loading posts" /> : null}
      {posts.state === "error" ? (
        <Alert tone="error" data-testid="posts-alert">
          {posts.message}
        </Alert>
      ) : null}
      {posts.state === "ready" && posts.data.length === 0 ? (
        <div data-testid="posts-empty">
          <EmptyState title="No posts by this author" />
        </div>
      ) : null}
      {posts.state === "ready" && posts.data.length > 0 ? (
        <DataTable
          testid="posts"
          caption={`Posts by ${author.name}`}
          rows={posts.data}
          columns={[
            {
              key: "title",
              header: fieldLabel("title"),
              cell: (p) => (
                <Link className="app-link" to={`/posts/${p.id}`}>
                  {p.title}
                </Link>
              ),
            },
            { key: "published", header: fieldLabel("published"), cell: (p) => showValue(p.published) },
          ]}
        />
      ) : null}
      <DeleteDialog
        testid="authors"
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Delete this author?"
        description="An author who still has posts cannot be deleted."
        busy={deleting}
        onConfirm={remove}
      />
    </div>
  );
}
