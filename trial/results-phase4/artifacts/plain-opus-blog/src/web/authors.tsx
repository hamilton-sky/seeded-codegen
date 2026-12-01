import { useState, type FormEvent } from "react";
import { Button, DescriptionList, EmptyState, Form, PageHeader, TextField, Alert } from "panel-frame-ui";
import { authorCreateSchema, type Author } from "../shared/authors.ts";
import type { Post } from "../shared/posts.ts";
import { DataTable, DeleteControl, ErrorAlert } from "./components.tsx";
import { BASE, Link, Loading, api, fieldErrors, navigate, useLoad, yesNo } from "./lib.tsx";

const P = "authors";

export function AuthorsList() {
  const [state] = useLoad<Author[]>("/authors");
  return (
    <>
      <PageHeader
        title="Authors"
        actions={
          <Button data-testid={`${P}-new`} onClick={() => navigate(`${BASE}/${P}/new`)}>
            New
          </Button>
        }
      />
      {state.status === "loading" ? (
        <Loading />
      ) : state.status === "error" ? (
        <ErrorAlert path={P} message={state.error} />
      ) : state.data.length === 0 ? (
        <div data-testid={`${P}-empty`}>
          <EmptyState title="No authors yet" description="Add the first author with New." />
        </div>
      ) : (
        <DataTable
          path={P}
          caption="Authors"
          rows={state.data}
          columns={[{ header: "Name", cell: (a) => <Link to={`${BASE}/${P}/${a.id}`}>{a.name}</Link> }]}
        />
      )}
    </>
  );
}

export function AuthorNew() {
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsed = authorCreateSchema.safeParse({ name });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const created = await api<Author>("POST", "/authors", parsed.data);
      navigate(`${BASE}/${P}/${created.id}`);
    } catch (err) {
      setFormError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader title="New author" />
      <Form
        noValidate
        onSubmit={submit}
        busy={saving}
        actions={
          <>
            <Button type="submit" data-testid={`${P}-submit`} disabled={saving}>
              Create
            </Button>
            <Button variant="secondary" onClick={() => navigate(`${BASE}/${P}`)}>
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
        <TextField
          label="Name"
          id={`${P}-field-name`}
          data-testid={`${P}-field-name`}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={errors.name}
        />
      </Form>
    </>
  );
}

export function AuthorDetail({ id }: { id: string }) {
  const [state] = useLoad<Author>(`/authors/${encodeURIComponent(id)}`);
  const [postsState] = useLoad<Post[]>(`/authors/${encodeURIComponent(id)}/posts`);
  const [actionError, setActionError] = useState<string | null>(null);

  if (state.status === "loading") return <Loading />;
  if (state.status === "error")
    return (
      <>
        <PageHeader title="Author" />
        <ErrorAlert path={P} message={state.error} />
      </>
    );
  const author = state.data;

  return (
    <>
      <PageHeader
        title={author.name}
        eyebrow="Author"
        actions={
          <DeleteControl
            path={P}
            title="Delete this author?"
            onConfirm={async () => {
              setActionError(null);
              try {
                await api("DELETE", `/authors/${encodeURIComponent(author.id)}`);
                navigate(`${BASE}/${P}`);
              } catch (err) {
                setActionError((err as Error).message);
              }
            }}
          />
        }
      />
      {actionError ? <ErrorAlert path={P} message={actionError} /> : null}
      <DescriptionList
        data-testid={`${P}-detail`}
        items={[
          { label: "Id", value: author.id },
          { label: "Name", value: author.name },
        ]}
      />
      <h2 className="app-section-title">Posts</h2>
      {postsState.status === "loading" ? (
        <Loading />
      ) : postsState.status === "error" ? (
        <Alert tone="error">{postsState.error}</Alert>
      ) : postsState.data.length === 0 ? (
        <p className="app-muted">This author has no posts.</p>
      ) : (
        <DataTable
          path="posts"
          caption="Posts by this author"
          rows={postsState.data}
          columns={[
            { header: "Title", cell: (p) => <Link to={`${BASE}/posts/${p.id}`}>{p.title}</Link> },
            { header: "Published", cell: (p) => yesNo(p.published) },
          ]}
        />
      )}
    </>
  );
}
