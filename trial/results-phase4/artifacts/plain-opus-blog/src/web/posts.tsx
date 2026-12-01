import { useState, type FormEvent } from "react";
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
import { postCreateSchema, type Post } from "../shared/posts.ts";
import { DataTable, DeleteControl, ErrorAlert } from "./components.tsx";
import { BASE, Link, Loading, api, fieldErrors, navigate, useLoad, useLocation, yesNo } from "./lib.tsx";

const P = "posts";

function authorName(authors: Author[] | null, id: string) {
  return authors?.find((a) => a.id === id)?.name ?? "";
}

export function PostsList() {
  const { search } = useLocation();
  const published = search.get("published");
  const filter = published === "true" || published === "false" ? published : "";
  const [choice, setChoice] = useState(filter);
  const [state] = useLoad<Post[]>(filter ? `/posts?published=${filter}` : "/posts");
  const [authorsState] = useLoad<Author[]>("/authors");
  const authors = authorsState.status === "ok" ? authorsState.data : null;

  return (
    <>
      <PageHeader
        title="Posts"
        actions={
          <Button data-testid={`${P}-new`} onClick={() => navigate(`${BASE}/${P}/new`)}>
            New
          </Button>
        }
      />
      <FilterBar
        label="Filter posts"
        onSubmit={(e) => {
          e.preventDefault();
          navigate(choice ? `${BASE}/${P}?published=${choice}` : `${BASE}/${P}`);
        }}
        actions={<Button type="submit">Apply</Button>}
      >
        <label className="pf-field" htmlFor={`${P}-filter-published`}>
          <span className="pf-field-label">Published</span>
          <select
            id={`${P}-filter-published`}
            data-testid={`${P}-filter-published`}
            className="pf-input pf-select"
            value={choice}
            onChange={(e) => setChoice(e.target.value)}
          >
            <option value="">Any</option>
            <option value="true">Yes</option>
            <option value="false">No</option>
          </select>
        </label>
      </FilterBar>
      {state.status === "loading" || authorsState.status === "loading" ? (
        <Loading />
      ) : state.status === "error" ? (
        <ErrorAlert path={P} message={state.error} />
      ) : state.data.length === 0 ? (
        <div data-testid={`${P}-empty`}>
          <EmptyState title="No posts" description={filter ? "No posts match the filter." : "Write the first post with New."} />
        </div>
      ) : (
        <DataTable
          path={P}
          caption="Posts"
          rows={state.data}
          columns={[
            { header: "Title", cell: (p) => <Link to={`${BASE}/${P}/${p.id}`}>{p.title}</Link> },
            { header: "Author", cell: (p) => authorName(authors, p.authorId) },
            { header: "Published", cell: (p) => yesNo(p.published) },
          ]}
        />
      )}
    </>
  );
}

type FormValues = { authorId: string; title: string; body: string; published: boolean };

function PostForm({ initial, existingId }: { initial: FormValues; existingId?: string }) {
  const [values, setValues] = useState<FormValues>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [authorsState] = useLoad<Author[]>("/authors");

  function set<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsed = postCreateSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const saved = existingId
        ? await api<Post>("PATCH", `/posts/${encodeURIComponent(existingId)}`, parsed.data)
        : await api<Post>("POST", "/posts", parsed.data);
      navigate(`${BASE}/${P}/${saved.id}`);
    } catch (err) {
      setFormError((err as Error).message);
      setSaving(false);
    }
  }

  const authors = authorsState.status === "ok" ? authorsState.data : [];

  return (
    <Form
      noValidate
      onSubmit={submit}
      busy={saving}
      actions={
        <>
          <Button type="submit" data-testid={`${P}-submit`} disabled={saving}>
            {existingId ? "Save" : "Create"}
          </Button>
          <Button
            variant="secondary"
            onClick={() => navigate(existingId ? `${BASE}/${P}/${existingId}` : `${BASE}/${P}`)}
          >
            Cancel
          </Button>
        </>
      }
    >
      {formError ? (
        <Alert tone="error" data-testid={`${P}-form-error`}>
          {formError}
        </Alert>
      ) : null}
      {authorsState.status === "error" ? <Alert tone="error">{authorsState.error}</Alert> : null}
      <SelectField
        label="Author"
        id={`${P}-field-authorId`}
        data-testid={`${P}-field-authorId`}
        value={values.authorId}
        onChange={(e) => set("authorId", e.target.value)}
        error={errors.authorId}
      >
        <option value=""></option>
        {authors.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
        {values.authorId && authorsState.status !== "ok" ? <option value={values.authorId}>{values.authorId}</option> : null}
      </SelectField>
      <TextField
        label="Title"
        id={`${P}-field-title`}
        data-testid={`${P}-field-title`}
        type="text"
        value={values.title}
        onChange={(e) => set("title", e.target.value)}
        error={errors.title}
      />
      <TextArea
        label="Body"
        id={`${P}-field-body`}
        data-testid={`${P}-field-body`}
        rows={8}
        value={values.body}
        onChange={(e) => set("body", e.target.value)}
        error={errors.body}
      />
      <Checkbox
        label="Published"
        id={`${P}-field-published`}
        data-testid={`${P}-field-published`}
        checked={values.published}
        onChange={(e) => set("published", e.target.checked)}
        error={errors.published}
      />
    </Form>
  );
}

export function PostNew() {
  return (
    <>
      <PageHeader title="New post" />
      <PostForm initial={{ authorId: "", title: "", body: "", published: false }} />
    </>
  );
}

export function PostEdit({ id }: { id: string }) {
  const [state] = useLoad<Post>(`/posts/${encodeURIComponent(id)}`);
  if (state.status === "loading") return <Loading />;
  if (state.status === "error")
    return (
      <>
        <PageHeader title="Edit post" />
        <ErrorAlert path={P} message={state.error} />
      </>
    );
  const p = state.data;
  return (
    <>
      <PageHeader title="Edit post" />
      <PostForm
        existingId={p.id}
        initial={{ authorId: p.authorId, title: p.title, body: p.body, published: p.published }}
      />
    </>
  );
}

export function PostDetail({ id }: { id: string }) {
  const [state] = useLoad<Post>(`/posts/${encodeURIComponent(id)}`);
  const [authorsState] = useLoad<Author[]>("/authors");
  const [actionError, setActionError] = useState<string | null>(null);

  if (state.status === "loading" || authorsState.status === "loading") return <Loading />;
  if (state.status === "error")
    return (
      <>
        <PageHeader title="Post" />
        <ErrorAlert path={P} message={state.error} />
      </>
    );
  const post = state.data;
  const authors = authorsState.status === "ok" ? authorsState.data : null;
  const author = authors?.find((a) => a.id === post.authorId);

  return (
    <>
      <PageHeader
        title={post.title}
        eyebrow="Post"
        actions={
          <>
            <Button
              variant="secondary"
              data-testid={`${P}-edit`}
              onClick={() => navigate(`${BASE}/${P}/${post.id}/edit`)}
            >
              Edit
            </Button>
            <DeleteControl
              path={P}
              title="Delete this post?"
              onConfirm={async () => {
                setActionError(null);
                try {
                  await api("DELETE", `/posts/${encodeURIComponent(post.id)}`);
                  navigate(`${BASE}/${P}`);
                } catch (err) {
                  setActionError((err as Error).message);
                }
              }}
            />
          </>
        }
      />
      {actionError ? <ErrorAlert path={P} message={actionError} /> : null}
      <DescriptionList
        data-testid={`${P}-detail`}
        items={[
          { label: "Id", value: post.id },
          {
            label: "Author",
            value: author ? <Link to={`${BASE}/authors/${author.id}`}>{author.name}</Link> : "",
          },
          { label: "Title", value: post.title },
          { label: "Body", value: <span className="app-body">{post.body}</span> },
          { label: "Published", value: yesNo(post.published) },
        ]}
      />
    </>
  );
}
