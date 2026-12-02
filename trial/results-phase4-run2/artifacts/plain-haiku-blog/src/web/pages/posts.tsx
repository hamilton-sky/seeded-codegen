import { useEffect, useState, type FormEvent } from "react";
import { api, type Author, type Post } from "../api.ts";
import { postCreate } from "../../shared/posts.ts";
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

export function PostsList() {
  const [draft, setDraft] = useState("any");
  const [applied, setApplied] = useState("any");
  const [rows, setRows] = useState<Post[] | null>(null);
  const [authors, setAuthors] = useState<Author[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setRows(null);
    setError(null);
    const query = applied === "any" ? "" : `?published=${applied}`;
    Promise.all([api<Post[]>("GET", `/posts${query}`), api<Author[]>("GET", "/authors")]).then(
      ([posts, people]) => {
        if (!active) return;
        setRows(posts);
        setAuthors(people);
      },
      (err: unknown) => {
        if (active) setError(errorMessage(err));
      },
    );
    return () => {
      active = false;
    };
  }, [applied]);

  const names = new Map(authors.map((author) => [author.id, author.name]));

  return (
    <section>
      <div className="toolbar">
        <h1>Posts</h1>
        <button type="button" data-testid="posts-new" onClick={() => navigate("/ui/posts/new")}>
          New
        </button>
      </div>
      <form
        className="filters"
        onSubmit={(event) => {
          event.preventDefault();
          setApplied(draft);
        }}
      >
        <div className="field">
          <label htmlFor="posts-filter-published">Published</label>
          <select
            id="posts-filter-published"
            data-testid="posts-filter-published"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          >
            <option value="any">Any</option>
            <option value="true">Yes</option>
            <option value="false">No</option>
          </select>
        </div>
        <button type="submit">Apply</button>
      </form>

      {error !== null && <Alert testid="posts-alert">{error}</Alert>}
      {error === null && rows === null && <Busy />}
      {error === null && rows !== null && rows.length === 0 && (
        <p data-testid="posts-empty">No posts match.</p>
      )}
      {error === null && rows !== null && rows.length > 0 && (
        <table data-testid="posts-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Author</th>
              <th>Published</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((post) => (
              <tr key={post.id} data-testid={`posts-row-${post.id}`}>
                <td>
                  <Link to={`/ui/posts/${post.id}`}>{post.title}</Link>
                </td>
                <td>{names.get(post.authorId) ?? post.authorId}</td>
                <td>{yesNo(post.published)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

type PostValues = {
  authorId: string;
  title: string;
  body: string;
  published: boolean;
};

const blankValues: PostValues = { authorId: "", title: "", body: "", published: false };

// Used for both /ui/posts/new (no id) and /ui/posts/<id>/edit (with id).
export function PostForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const [values, setValues] = useState<PostValues>(blankValues);
  const [authors, setAuthors] = useState<Author[] | null>(null);
  const [loaded, setLoaded] = useState(!editing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    api<Author[]>("GET", "/authors").then(
      (data) => {
        if (active) setAuthors(data);
      },
      (err: unknown) => {
        if (active) {
          setAuthors([]);
          setFormError(errorMessage(err));
        }
      },
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (id === undefined) return;
    let active = true;
    api<Post>("GET", `/posts/${id}`).then(
      (post) => {
        if (!active) return;
        setValues({
          authorId: post.authorId,
          title: post.title,
          body: post.body,
          published: post.published,
        });
        setLoaded(true);
      },
      (err: unknown) => {
        if (active) setLoadError(errorMessage(err));
      },
    );
    return () => {
      active = false;
    };
  }, [id]);

  const ready = authors !== null && loaded;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = postCreate.safeParse(values);
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error));
      setFormError(null);
      return;
    }
    setFieldErrors({});
    setFormError(null);
    setSaving(true);
    try {
      const saved = editing
        ? await api<Post>("PATCH", `/posts/${id}`, parsed.data)
        : await api<Post>("POST", "/posts", parsed.data);
      navigate(`/ui/posts/${saved.id}`);
    } catch (err) {
      setFormError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <section>
      <h1>{editing ? "Edit post" : "New post"}</h1>
      {loadError !== null && <Alert testid="posts-alert">{loadError}</Alert>}
      {loadError === null && !ready && <Busy />}
      {loadError === null && ready && (
        <form onSubmit={submit} noValidate>
          <FormError testid="posts-form-error" message={formError} />

          <div className="field">
            <label htmlFor="posts-field-authorId">Author</label>
            <select
              id="posts-field-authorId"
              data-testid="posts-field-authorId"
              value={values.authorId}
              aria-invalid={fieldErrors.authorId ? "true" : undefined}
              onChange={(event) => setValues({ ...values, authorId: event.target.value })}
            >
              <option value=""></option>
              {(authors ?? []).map((author) => (
                <option key={author.id} value={author.id}>
                  {author.name}
                </option>
              ))}
            </select>
            <FieldError id="posts-field-authorId-error" message={fieldErrors.authorId} />
          </div>

          <div className="field">
            <label htmlFor="posts-field-title">Title</label>
            <input
              id="posts-field-title"
              data-testid="posts-field-title"
              type="text"
              value={values.title}
              aria-invalid={fieldErrors.title ? "true" : undefined}
              onChange={(event) => setValues({ ...values, title: event.target.value })}
            />
            <FieldError id="posts-field-title-error" message={fieldErrors.title} />
          </div>

          <div className="field">
            <label htmlFor="posts-field-body">Body</label>
            <textarea
              id="posts-field-body"
              data-testid="posts-field-body"
              rows={8}
              value={values.body}
              aria-invalid={fieldErrors.body ? "true" : undefined}
              onChange={(event) => setValues({ ...values, body: event.target.value })}
            />
            <FieldError id="posts-field-body-error" message={fieldErrors.body} />
          </div>

          <div className="field checkbox">
            <label htmlFor="posts-field-published">
              <input
                id="posts-field-published"
                data-testid="posts-field-published"
                type="checkbox"
                checked={values.published}
                aria-invalid={fieldErrors.published ? "true" : undefined}
                onChange={(event) => setValues({ ...values, published: event.target.checked })}
              />{" "}
              Published
            </label>
            <FieldError id="posts-field-published-error" message={fieldErrors.published} />
          </div>

          <div className="actions">
            <button type="submit" data-testid="posts-submit" disabled={saving}>
              {editing ? "Save" : "Create"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export function PostDetail({ id }: { id: string }) {
  const [post, setPost] = useState<Post | null>(null);
  const [authorName, setAuthorName] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setPost(null);
    api<Post>("GET", `/posts/${id}`)
      .then(async (data) => {
        const author = await api<Author>("GET", `/authors/${data.authorId}`).catch(() => null);
        if (!active) return;
        setAuthorName(author?.name ?? data.authorId);
        setPost(data);
      })
      .catch((err: unknown) => {
        if (active) setError(errorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  async function remove() {
    setConfirming(false);
    try {
      await api<void>("DELETE", `/posts/${id}`);
      navigate("/ui/posts");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section>
      <h1>Post</h1>
      {error !== null && <Alert testid="posts-alert">{error}</Alert>}
      {loading && <Busy />}
      {post !== null && (
        <>
          <dl data-testid="posts-detail">
            <dt>Id</dt>
            <dd>{post.id}</dd>
            <dt>Author</dt>
            <dd>{authorName}</dd>
            <dt>Title</dt>
            <dd>{post.title}</dd>
            <dt>Body</dt>
            <dd>{post.body}</dd>
            <dt>Published</dt>
            <dd>{yesNo(post.published)}</dd>
          </dl>
          <div className="actions">
            <button type="button" data-testid="posts-edit" onClick={() => navigate(`/ui/posts/${id}/edit`)}>
              Edit
            </button>
            <button type="button" data-testid="posts-delete" onClick={() => setConfirming(true)}>
              Delete
            </button>
          </div>
          {confirming && (
            <ConfirmDelete
              testid="posts-confirm-delete"
              what="post"
              onConfirm={remove}
              onCancel={() => setConfirming(false)}
            />
          )}
        </>
      )}
    </section>
  );
}
