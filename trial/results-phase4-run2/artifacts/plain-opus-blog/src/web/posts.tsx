import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Checkbox,
  DescriptionList,
  EmptyState,
  FilterBar,
  Form,
  PageHeader,
  SelectField,
  TextArea,
  TextField,
} from "panel-frame-ui";
import type { Author } from "../shared/authors.ts";
import { postCreateSchema, postUpdateSchema, type Post } from "../shared/posts.ts";
import { api, errorMessage } from "./api.ts";
import { DataTable, DeleteDialog, Loading, fieldLabel, showValue, validate } from "./components.tsx";
import { Link, navigate } from "./router.tsx";

type Load<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: T };

const AUTHOR_LABEL = "Author";

function useAuthors(): Load<Author[]> {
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
  return load;
}

function authorName(authors: Load<Author[]>, id: string): string {
  if (authors.state !== "ready") return "";
  return authors.data.find((a) => a.id === id)?.name ?? id;
}

export function PostsList({ search }: { search: URLSearchParams }) {
  const applied = search.get("published") ?? "";
  const [published, setPublished] = useState(applied);
  const [load, setLoad] = useState<Load<Post[]>>({ state: "loading" });
  const authors = useAuthors();

  useEffect(() => setPublished(applied), [applied]);

  useEffect(() => {
    let live = true;
    setLoad({ state: "loading" });
    const query = applied === "true" || applied === "false" ? `?published=${applied}` : "";
    api<Post[]>("GET", `/posts${query}`)
      .then((data) => live && setLoad({ state: "ready", data }))
      .catch((err) => live && setLoad({ state: "error", message: errorMessage(err) }));
    return () => {
      live = false;
    };
  }, [applied]);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigate(published ? `/posts?published=${published}` : "/posts");
  }

  const loading = load.state === "loading" || authors.state === "loading";

  return (
    <div className="app-stack">
      <PageHeader
        title="Posts"
        actions={
          <Button data-testid="posts-new" onClick={() => navigate("/posts/new")}>
            New
          </Button>
        }
      />
      <FilterBar label="Filter posts" onSubmit={apply} actions={<Button type="submit">Apply</Button>}>
        <SelectField
          id="posts-filter-published"
          data-testid="posts-filter-published"
          label={fieldLabel("published")}
          value={published}
          onChange={(e) => setPublished(e.target.value)}
        >
          <option value="">Any</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </SelectField>
      </FilterBar>
      {loading && load.state !== "error" ? <Loading /> : null}
      {load.state === "error" ? (
        <Alert tone="error" data-testid="posts-alert">
          {load.message}
        </Alert>
      ) : null}
      {!loading && load.state === "ready" && load.data.length === 0 ? (
        <div data-testid="posts-empty">
          <EmptyState title="No posts" description={applied ? "No posts match this filter." : "Write the first post."} />
        </div>
      ) : null}
      {!loading && load.state === "ready" && load.data.length > 0 ? (
        <DataTable
          testid="posts"
          caption="Posts"
          rows={load.data}
          columns={[
            {
              key: "authorId",
              header: AUTHOR_LABEL,
              cell: (p) => (
                <Link className="app-link" to={`/posts/${p.id}`}>
                  {authorName(authors, p.authorId)}
                </Link>
              ),
            },
            { key: "title", header: fieldLabel("title"), cell: (p) => p.title },
            { key: "published", header: fieldLabel("published"), cell: (p) => showValue(p.published) },
          ]}
        />
      ) : null}
    </div>
  );
}

type FormValues = { authorId: string; title: string; body: string; published: boolean };

export function PostForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const authors = useAuthors();
  const [values, setValues] = useState<FormValues>({ authorId: "", title: "", body: "", published: false });
  const [load, setLoad] = useState<Load<null>>(editing ? { state: "loading" } : { state: "ready", data: null });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (id === undefined) return;
    let live = true;
    api<Post>("GET", `/posts/${encodeURIComponent(id)}`)
      .then((post) => {
        if (!live) return;
        setValues({ authorId: post.authorId, title: post.title, body: post.body, published: post.published });
        setLoad({ state: "ready", data: null });
      })
      .catch((err) => live && setLoad({ state: "error", message: errorMessage(err) }));
    return () => {
      live = false;
    };
  }, [id]);

  function set<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const checked = validate(editing ? postUpdateSchema : postCreateSchema, values);
    if (!checked.ok) {
      setFieldErrors(checked.fieldErrors);
      setFormError(checked.formError);
      return;
    }
    setFieldErrors({});
    setFormError(undefined);
    setSaving(true);
    try {
      const saved = editing
        ? await api<Post>("PATCH", `/posts/${encodeURIComponent(id)}`, checked.data)
        : await api<Post>("POST", "/posts", checked.data);
      navigate(`/posts/${saved.id}`);
    } catch (err) {
      setFormError(errorMessage(err));
      setSaving(false);
    }
  }

  const title = editing ? "Edit post" : "New post";
  if (load.state === "loading") return <Loading />;
  if (load.state === "error") {
    return (
      <div className="app-stack">
        <PageHeader title={title} />
        <Alert tone="error" data-testid="posts-alert">
          {load.message}
        </Alert>
      </div>
    );
  }

  const authorOptions = authors.state === "ready" ? authors.data : [];
  const hasCurrent = values.authorId === "" || authorOptions.some((a) => a.id === values.authorId);

  return (
    <div className="app-stack">
      <PageHeader title={title} />
      {authors.state === "error" ? (
        <Alert tone="error" data-testid="posts-alert">
          {authors.message}
        </Alert>
      ) : null}
      <Form
        noValidate
        onSubmit={submit}
        busy={saving}
        error={formError ? <span data-testid="posts-form-error">{formError}</span> : undefined}
        actions={
          <Button type="submit" data-testid="posts-submit" disabled={saving}>
            {editing ? "Save" : "Create"}
          </Button>
        }
      >
        <SelectField
          id="posts-field-authorId"
          data-testid="posts-field-authorId"
          label={AUTHOR_LABEL}
          value={values.authorId}
          onChange={(e) => set("authorId", e.target.value)}
          error={fieldErrors.authorId}
          aria-busy={authors.state === "loading" || undefined}
        >
          <option value=""></option>
          {!hasCurrent && authors.state === "ready" ? <option value={values.authorId}>{values.authorId}</option> : null}
          {authorOptions.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </SelectField>
        <TextField
          id="posts-field-title"
          data-testid="posts-field-title"
          label={fieldLabel("title")}
          type="text"
          value={values.title}
          onChange={(e) => set("title", e.target.value)}
          error={fieldErrors.title}
        />
        <TextArea
          id="posts-field-body"
          data-testid="posts-field-body"
          label={fieldLabel("body")}
          value={values.body}
          onChange={(e) => set("body", e.target.value)}
          error={fieldErrors.body}
        />
        <Checkbox
          id="posts-field-published"
          data-testid="posts-field-published"
          label={fieldLabel("published")}
          checked={values.published}
          onChange={(e) => set("published", e.target.checked)}
          error={fieldErrors.published}
        />
      </Form>
    </div>
  );
}

export function PostDetail({ id }: { id: string }) {
  const [load, setLoad] = useState<Load<Post>>({ state: "loading" });
  const authors = useAuthors();
  const [alert, setAlert] = useState<string | undefined>();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let live = true;
    setLoad({ state: "loading" });
    api<Post>("GET", `/posts/${encodeURIComponent(id)}`)
      .then((data) => live && setLoad({ state: "ready", data }))
      .catch((err) => live && setLoad({ state: "error", message: errorMessage(err) }));
    return () => {
      live = false;
    };
  }, [id]);

  const author = useMemo(
    () => (load.state === "ready" ? authorName(authors, load.data.authorId) : ""),
    [authors, load],
  );

  async function remove() {
    setDeleting(true);
    try {
      await api("DELETE", `/posts/${encodeURIComponent(id)}`);
      setConfirmOpen(false);
      navigate("/posts");
    } catch (err) {
      setConfirmOpen(false);
      setAlert(errorMessage(err));
      setDeleting(false);
    }
  }

  if (load.state === "loading" || (load.state === "ready" && authors.state === "loading")) return <Loading />;
  if (load.state === "error") {
    return (
      <div className="app-stack">
        <PageHeader title="Post" />
        <Alert tone="error" data-testid="posts-alert">
          {load.message}
        </Alert>
      </div>
    );
  }

  const post = load.data;
  return (
    <div className="app-stack">
      <PageHeader
        eyebrow="Post"
        title={post.title}
        actions={
          <div className="app-actions">
            <Button variant="secondary" data-testid="posts-edit" onClick={() => navigate(`/posts/${post.id}/edit`)}>
              Edit
            </Button>
            <Button variant="danger" data-testid="posts-delete" onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </div>
        }
      />
      {alert ? (
        <Alert tone="error" data-testid="posts-alert">
          {alert}
        </Alert>
      ) : null}
      <DescriptionList
        data-testid="posts-detail"
        items={[
          { label: "Id", value: post.id },
          {
            label: AUTHOR_LABEL,
            value: (
              <Link className="app-link" to={`/authors/${post.authorId}`}>
                {author}
              </Link>
            ),
          },
          { label: fieldLabel("title"), value: post.title },
          { label: fieldLabel("body"), value: <span className="app-body-text">{post.body}</span> },
          { label: fieldLabel("published"), value: showValue(post.published) },
        ]}
      />
      <DeleteDialog
        testid="posts"
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Delete this post?"
        description="This cannot be undone."
        busy={deleting}
        onConfirm={remove}
      />
    </div>
  );
}
