import { useState } from "react";
import type { FormEvent } from "react";
import type { Author } from "../shared/authors.ts";
import { postInput } from "../shared/posts.ts";
import type { Post } from "../shared/posts.ts";
import { api, go, messageOf, useLoad } from "./api.ts";
import { Alert, Busy, ConfirmDelete, FieldRow, Layout, yesNo } from "./ui.tsx";

export function PostsList({ search }: { search: string }) {
  const raw = new URLSearchParams(search).get("published") ?? "";
  const applied = raw === "true" || raw === "false" ? raw : "";
  const query = applied ? `?published=${applied}` : "";
  const rows = useLoad(() => api<Post[]>("GET", `posts${query}`), query);
  const authors = useLoad(() => api<Author[]>("GET", "authors"), "authors");
  const names = new Map((authors.data ?? []).map((a) => [a.id, a.name] as const));
  const list = rows.data ?? [];

  function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = new FormData(e.currentTarget).get("published");
    const chosen = value === "true" || value === "false" ? value : "";
    go(chosen ? `/ui/posts?published=${chosen}` : "/ui/posts");
  }

  return (
    <Layout>
      <div className="toolbar">
        <h1>Posts</h1>
        <button type="button" data-testid="posts-new" onClick={() => go("/ui/posts/new")}>
          New
        </button>
      </div>
      <form onSubmit={apply} className="filters">
        <FieldRow id="posts-filter-published" label="Published">
          <select id="posts-filter-published" data-testid="posts-filter-published" name="published" defaultValue={applied}>
            <option value="">Any</option>
            <option value="true">Yes</option>
            <option value="false">No</option>
          </select>
        </FieldRow>
        <button type="submit">Apply</button>
      </form>
      {rows.loading || authors.loading ? (
        <Busy />
      ) : rows.error ? (
        <Alert testid="posts-alert" message={rows.error} />
      ) : list.length === 0 ? (
        <p data-testid="posts-empty" className="empty">
          No posts.
        </p>
      ) : (
        <table data-testid="posts-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Author</th>
              <th>Published</th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id} data-testid={`posts-row-${p.id}`}>
                <td>
                  <a href={`/ui/posts/${p.id}`}>{p.title}</a>
                </td>
                <td>{names.get(p.authorId) ?? p.authorId}</td>
                <td>{yesNo(p.published)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Layout>
  );
}

export function PostForm({ id }: { id?: string }) {
  const existing = useLoad(
    () => (id === undefined ? Promise.resolve(undefined) : api<Post>("GET", `posts/${id}`)),
    id ?? "new",
  );
  return (
    <Layout>
      {existing.loading ? (
        <Busy />
      ) : existing.error ? (
        <Alert testid="posts-alert" message={existing.error} />
      ) : (
        <PostFormBody id={id} initial={existing.data} />
      )}
    </Layout>
  );
}

type Values = {
  authorId: string;
  title: string;
  body: string;
  published: boolean;
};

type FieldErrors = Partial<Record<keyof Values, string>>;

function PostFormBody({ id, initial }: { id?: string; initial?: Post }) {
  const isEdit = id !== undefined;
  const authors = useLoad(() => api<Author[]>("GET", "authors"), "authors");
  const [values, setValues] = useState<Values>({
    authorId: initial?.authorId ?? "",
    title: initial?.title ?? "",
    body: initial?.body ?? "",
    published: initial?.published ?? false,
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  function set<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = postInput.safeParse(values);
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0]) as keyof Values;
        if (next[key] === undefined) next[key] = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setFormError(undefined);
    setBusy(true);
    try {
      const saved = isEdit
        ? await api<Post>("PATCH", `posts/${id}`, parsed.data)
        : await api<Post>("POST", "posts", parsed.data);
      go(`/ui/posts/${saved.id}`);
    } catch (err) {
      setFormError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <>
      <h1>{isEdit ? "Edit post" : "New post"}</h1>
      <form onSubmit={submit} noValidate>
        <FieldRow id="posts-field-authorId" label="Author" error={errors.authorId}>
          <select
            id="posts-field-authorId"
            data-testid="posts-field-authorId"
            value={values.authorId}
            aria-invalid={errors.authorId ? "true" : undefined}
            onChange={(e) => set("authorId", e.target.value)}
          >
            <option value="">Select an author</option>
            {(authors.data ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </FieldRow>
        <FieldRow id="posts-field-title" label="Title" error={errors.title}>
          <input
            id="posts-field-title"
            data-testid="posts-field-title"
            type="text"
            value={values.title}
            aria-invalid={errors.title ? "true" : undefined}
            onChange={(e) => set("title", e.target.value)}
          />
        </FieldRow>
        <FieldRow id="posts-field-body" label="Body" error={errors.body}>
          <textarea
            id="posts-field-body"
            data-testid="posts-field-body"
            value={values.body}
            aria-invalid={errors.body ? "true" : undefined}
            onChange={(e) => set("body", e.target.value)}
          />
        </FieldRow>
        <FieldRow id="posts-field-published" label="Published" error={errors.published}>
          <input
            id="posts-field-published"
            data-testid="posts-field-published"
            type="checkbox"
            checked={values.published}
            aria-invalid={errors.published ? "true" : undefined}
            onChange={(e) => set("published", e.target.checked)}
          />
        </FieldRow>
        {formError ? (
          <div className="form-error" data-testid="posts-form-error">
            {formError}
          </div>
        ) : null}
        <div className="actions">
          <button type="submit" data-testid="posts-submit" disabled={busy}>
            {isEdit ? "Save" : "Create"}
          </button>
          <a href={isEdit ? `/ui/posts/${id}` : "/ui/posts"}>Cancel</a>
        </div>
      </form>
    </>
  );
}

export function PostDetail({ id }: { id: string }) {
  const post = useLoad(() => api<Post>("GET", `posts/${id}`), id);
  const authors = useLoad(() => api<Author[]>("GET", "authors"), "authors");
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string>();

  async function remove() {
    setConfirming(false);
    try {
      await api("DELETE", `posts/${id}`);
      go("/ui/posts");
    } catch (err) {
      setActionError(messageOf(err));
    }
  }

  const row = post.data;
  const authorName = row ? (authors.data ?? []).find((a) => a.id === row.authorId)?.name ?? row.authorId : "";

  return (
    <Layout>
      {post.loading || authors.loading ? (
        <Busy />
      ) : post.error || !row ? (
        <Alert testid="posts-alert" message={post.error ?? "not found"} />
      ) : (
        <>
          {actionError ? <Alert testid="posts-alert" message={actionError} /> : null}
          <h1>{row.title}</h1>
          <dl data-testid="posts-detail">
            <dt>Id</dt>
            <dd>{row.id}</dd>
            <dt>Author</dt>
            <dd>{authorName}</dd>
            <dt>Title</dt>
            <dd>{row.title}</dd>
            <dt>Body</dt>
            <dd>{row.body}</dd>
            <dt>Published</dt>
            <dd>{yesNo(row.published)}</dd>
          </dl>
          <div className="actions">
            <button type="button" data-testid="posts-edit" onClick={() => go(`/ui/posts/${id}/edit`)}>
              Edit
            </button>
            <button type="button" className="secondary" data-testid="posts-delete" onClick={() => setConfirming(true)}>
              Delete
            </button>
          </div>
          {confirming ? (
            <ConfirmDelete testid="posts-confirm-delete" label="post" onConfirm={remove} onCancel={() => setConfirming(false)} />
          ) : null}
        </>
      )}
    </Layout>
  );
}
