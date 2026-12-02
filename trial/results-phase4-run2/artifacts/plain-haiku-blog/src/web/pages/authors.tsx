import { useEffect, useState, type FormEvent } from "react";
import { api, type Author, type Post } from "../api.ts";
import { authorInput } from "../../shared/authors.ts";
import { navigate } from "../router.tsx";
import {
  Alert,
  Busy,
  ConfirmDelete,
  errorMessage,
  fieldErrorsOf,
  FieldError,
  FormError,
  Link,
  yesNo,
} from "../ui.tsx";

export function AuthorsList() {
  const [rows, setRows] = useState<Author[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api<Author[]>("GET", "/authors").then(
      (data) => {
        if (active) setRows(data);
      },
      (err: unknown) => {
        if (active) setError(errorMessage(err));
      },
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <section>
      <div className="toolbar">
        <h1>Authors</h1>
        <button type="button" data-testid="authors-new" onClick={() => navigate("/ui/authors/new")}>
          New
        </button>
      </div>
      {error !== null && <Alert testid="authors-alert">{error}</Alert>}
      {error === null && rows === null && <Busy />}
      {error === null && rows !== null && rows.length === 0 && (
        <p data-testid="authors-empty">No authors yet.</p>
      )}
      {error === null && rows !== null && rows.length > 0 && (
        <table data-testid="authors-table">
          <thead>
            <tr>
              <th>Name</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((author) => (
              <tr key={author.id} data-testid={`authors-row-${author.id}`}>
                <td>
                  <Link to={`/ui/authors/${author.id}`}>{author.name}</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function AuthorNew() {
  const [name, setName] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = authorInput.safeParse({ name });
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error));
      setFormError(null);
      return;
    }
    setFieldErrors({});
    setFormError(null);
    setSaving(true);
    try {
      const created = await api<Author>("POST", "/authors", parsed.data);
      navigate(`/ui/authors/${created.id}`);
    } catch (err) {
      setFormError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <section>
      <h1>New author</h1>
      <form onSubmit={submit} noValidate>
        <FormError testid="authors-form-error" message={formError} />
        <div className="field">
          <label htmlFor="authors-field-name">Name</label>
          <input
            id="authors-field-name"
            data-testid="authors-field-name"
            type="text"
            value={name}
            aria-invalid={fieldErrors.name ? "true" : undefined}
            onChange={(event) => setName(event.target.value)}
          />
          <FieldError id="authors-field-name-error" message={fieldErrors.name} />
        </div>
        <div className="actions">
          <button type="submit" data-testid="authors-submit" disabled={saving}>
            Create
          </button>
        </div>
      </form>
    </section>
  );
}

export function AuthorDetail({ id }: { id: string }) {
  const [author, setAuthor] = useState<Author | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [postsError, setPostsError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setAuthor(null);
    api<Author>("GET", `/authors/${id}`)
      .then(
        (data) => {
          if (active) setAuthor(data);
        },
        (err: unknown) => {
          if (active) setError(errorMessage(err));
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  const loadedId = author?.id;
  useEffect(() => {
    if (loadedId === undefined) return;
    let active = true;
    setPosts(null);
    setPostsError(null);
    api<Post[]>("GET", `/authors/${loadedId}/posts`).then(
      (data) => {
        if (active) setPosts(data);
      },
      (err: unknown) => {
        if (active) setPostsError(errorMessage(err));
      },
    );
    return () => {
      active = false;
    };
  }, [loadedId]);

  async function remove() {
    setConfirming(false);
    try {
      await api<void>("DELETE", `/authors/${id}`);
      navigate("/ui/authors");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section>
      <h1>Author</h1>
      {error !== null && <Alert testid="authors-alert">{error}</Alert>}
      {loading && <Busy />}
      {author !== null && (
        <>
          <dl data-testid="authors-detail">
            <dt>Id</dt>
            <dd>{author.id}</dd>
            <dt>Name</dt>
            <dd>{author.name}</dd>
          </dl>
          <div className="actions">
            <button type="button" data-testid="authors-delete" onClick={() => setConfirming(true)}>
              Delete
            </button>
          </div>
          {confirming && (
            <ConfirmDelete
              testid="authors-confirm-delete"
              what="author"
              onConfirm={remove}
              onCancel={() => setConfirming(false)}
            />
          )}

          <section>
            <h2>Posts</h2>
            {postsError !== null && <Alert testid="posts-alert">{postsError}</Alert>}
            {postsError === null && posts === null && <Busy />}
            {postsError === null && posts !== null && posts.length === 0 && (
              <p data-testid="posts-empty">No posts yet.</p>
            )}
            {postsError === null && posts !== null && posts.length > 0 && (
              <table data-testid="posts-table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Published</th>
                  </tr>
                </thead>
                <tbody>
                  {posts.map((post) => (
                    <tr key={post.id} data-testid={`posts-row-${post.id}`}>
                      <td>
                        <Link to={`/ui/posts/${post.id}`}>{post.title}</Link>
                      </td>
                      <td>{yesNo(post.published)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </section>
  );
}
