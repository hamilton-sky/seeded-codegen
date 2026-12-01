import { useState } from "react";
import type { FormEvent } from "react";
import type { Author } from "../shared/authors.ts";
import { authorInput } from "../shared/authors.ts";
import type { Post as PostRow } from "../shared/posts.ts";
import { api, go, messageOf, useLoad } from "./api.ts";
import { Alert, Busy, ConfirmDelete, FieldRow, Layout, yesNo } from "./ui.tsx";

export function AuthorsList() {
  const list = useLoad(() => api<Author[]>("GET", "authors"), "authors");
  const rows = list.data ?? [];
  return (
    <Layout>
      <div className="toolbar">
        <h1>Authors</h1>
        <button type="button" data-testid="authors-new" onClick={() => go("/ui/authors/new")}>
          New
        </button>
      </div>
      {list.loading ? (
        <Busy />
      ) : list.error ? (
        <Alert testid="authors-alert" message={list.error} />
      ) : rows.length === 0 ? (
        <p data-testid="authors-empty" className="empty">
          No authors yet.
        </p>
      ) : (
        <table data-testid="authors-table">
          <thead>
            <tr>
              <th>Name</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} data-testid={`authors-row-${a.id}`}>
                <td>
                  <a href={`/ui/authors/${a.id}`}>{a.name}</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Layout>
  );
}

export function AuthorNew() {
  const [name, setName] = useState("");
  const [fieldError, setFieldError] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = authorInput.safeParse({ name });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message);
      return;
    }
    setFieldError(undefined);
    setFormError(undefined);
    setBusy(true);
    try {
      const created = await api<Author>("POST", "authors", parsed.data);
      go(`/ui/authors/${created.id}`);
    } catch (err) {
      setFormError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <Layout>
      <h1>New author</h1>
      <form onSubmit={submit} noValidate>
        <FieldRow id="authors-field-name" label="Name" error={fieldError}>
          <input
            id="authors-field-name"
            data-testid="authors-field-name"
            type="text"
            value={name}
            aria-invalid={fieldError ? "true" : undefined}
            onChange={(e) => setName(e.target.value)}
          />
        </FieldRow>
        {formError ? (
          <div className="form-error" data-testid="authors-form-error">
            {formError}
          </div>
        ) : null}
        <button type="submit" data-testid="authors-submit" disabled={busy}>
          Create
        </button>
      </form>
    </Layout>
  );
}

export function AuthorDetail({ id }: { id: string }) {
  const author = useLoad(() => api<Author>("GET", `authors/${id}`), id);
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string>();

  async function remove() {
    setConfirming(false);
    try {
      await api("DELETE", `authors/${id}`);
      go("/ui/authors");
    } catch (err) {
      setActionError(messageOf(err));
    }
  }

  return (
    <Layout>
      {author.loading ? (
        <Busy />
      ) : author.error || !author.data ? (
        <Alert testid="authors-alert" message={author.error ?? "not found"} />
      ) : (
        <>
          {actionError ? <Alert testid="authors-alert" message={actionError} /> : null}
          <h1>{author.data.name}</h1>
          <dl data-testid="authors-detail">
            <dt>Id</dt>
            <dd>{author.data.id}</dd>
            <dt>Name</dt>
            <dd>{author.data.name}</dd>
          </dl>
          <div className="actions">
            <button type="button" className="secondary" data-testid="authors-delete" onClick={() => setConfirming(true)}>
              Delete
            </button>
          </div>
          {confirming ? (
            <ConfirmDelete
              testid="authors-confirm-delete"
              label="author"
              onConfirm={remove}
              onCancel={() => setConfirming(false)}
            />
          ) : null}
          <h2>Posts</h2>
          <AuthorPosts authorId={id} />
        </>
      )}
    </Layout>
  );
}

// The author's posts, shown on the author's detail page (no author column).
function AuthorPosts({ authorId }: { authorId: string }) {
  const rows = useLoad(() => api<PostRow[]>("GET", `authors/${authorId}/posts`), authorId);
  if (rows.loading) return <Busy />;
  if (rows.error) return <Alert testid="posts-alert" message={rows.error} />;
  const posts = rows.data ?? [];
  if (posts.length === 0) {
    return (
      <p data-testid="posts-empty" className="empty">
        No posts yet.
      </p>
    );
  }
  return (
    <table data-testid="posts-table">
      <thead>
        <tr>
          <th>Title</th>
          <th>Published</th>
        </tr>
      </thead>
      <tbody>
        {posts.map((p) => (
          <tr key={p.id} data-testid={`posts-row-${p.id}`}>
            <td>
              <a href={`/ui/posts/${p.id}`}>{p.title}</a>
            </td>
            <td>{yesNo(p.published)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
