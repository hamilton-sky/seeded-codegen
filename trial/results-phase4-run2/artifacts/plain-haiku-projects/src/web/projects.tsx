import { useState, type FormEvent } from "react";
import { api } from "./api.ts";
import { TaskTable } from "./tasks.tsx";
import { Alert, Field, FormError, Link, fieldErrorsOf, messageOf, navigate, useResource } from "./ui.tsx";
import { createProjectSchema, type Project } from "../shared/projects.ts";
import type { Task } from "../shared/tasks.ts";

export function ProjectsList() {
  const resource = useResource(() => api<Project[]>("GET", "/projects"));
  const { data, error, loading } = resource;

  return (
    <section>
      <div className="toolbar">
        <h1>Projects</h1>
        <button data-testid="projects-new" onClick={() => navigate("/ui/projects/new")}>
          New
        </button>
      </div>
      <div aria-busy={loading ? "true" : undefined}>
        {error && <Alert testid="projects-alert" message={error} />}
        {!loading && !error && data && data.length === 0 && (
          <p data-testid="projects-empty">No projects yet.</p>
        )}
        {!loading && !error && data && data.length > 0 && (
          <table data-testid="projects-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.map((project) => (
                <tr key={project.id} data-testid={`projects-row-${project.id}`}>
                  <td>
                    <Link to={`/ui/projects/${project.id}`}>{project.name}</Link>
                  </td>
                  <td>{project.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

export function ProjectNew() {
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = createProjectSchema.safeParse({ name });
    if (!parsed.success) {
      setErrors(fieldErrorsOf(parsed.error));
      return;
    }
    setErrors({});
    setFormError(undefined);
    setBusy(true);
    try {
      const created = await api<Project>("POST", "/projects", parsed.data);
      navigate(`/ui/projects/${created.id}`);
    } catch (err) {
      setFormError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <section>
      <h1>New project</h1>
      <form onSubmit={submit} noValidate>
        <FormError testid="projects-form-error" message={formError} />
        <Field id="projects-field-name" label="Name" error={errors.name}>
          <input
            id="projects-field-name"
            data-testid="projects-field-name"
            type="text"
            value={name}
            aria-invalid={errors.name ? "true" : undefined}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <button type="submit" data-testid="projects-submit" disabled={busy}>
          Create
        </button>
      </form>
    </section>
  );
}

export function ProjectDetail({ id }: { id: string }) {
  const resource = useResource(() => api<Project>("GET", `/projects/${id}`));
  const [pending, setPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const project = resource.data;
  const alertMessage = actionError ?? resource.error;

  async function act(action: "close" | "reopen") {
    setPending(action);
    setActionError(undefined);
    try {
      resource.setData(await api<Project>("POST", `/projects/${id}/${action}`));
    } catch (err) {
      setActionError(messageOf(err));
    } finally {
      setPending(null);
    }
  }

  async function remove() {
    try {
      await api("DELETE", `/projects/${id}`);
      navigate("/ui/projects");
    } catch (err) {
      setConfirming(false);
      setActionError(messageOf(err));
    }
  }

  return (
    <section aria-busy={resource.loading ? "true" : undefined}>
      <p>
        <Link to="/ui/projects">Back to projects</Link>
      </p>
      {alertMessage && <Alert testid="projects-alert" message={alertMessage} />}
      {project && (
        <>
          <h1>{project.name}</h1>
          <dl data-testid="projects-detail">
            <dt>Id</dt>
            <dd>{project.id}</dd>
            <dt>Name</dt>
            <dd>{project.name}</dd>
            <dt>Status</dt>
            <dd>{project.status}</dd>
          </dl>
          <div className="actions">
            <button
              data-testid="projects-action-close"
              disabled={pending !== null}
              onClick={() => act("close")}
            >
              Close
            </button>
            <button
              data-testid="projects-action-reopen"
              disabled={pending !== null}
              onClick={() => act("reopen")}
            >
              Reopen
            </button>
            <button data-testid="projects-delete" onClick={() => setConfirming(true)}>
              Delete
            </button>
          </div>
          {confirming && (
            <dialog open aria-label="Confirm delete">
              <p>Delete project “{project.name}”? This cannot be undone.</p>
              <div className="actions">
                <button data-testid="projects-confirm-delete" onClick={remove}>
                  Delete
                </button>
                <button onClick={() => setConfirming(false)}>Cancel</button>
              </div>
            </dialog>
          )}
          <h2>Tasks</h2>
          <ProjectTasks projectId={id} />
        </>
      )}
    </section>
  );
}

function ProjectTasks({ projectId }: { projectId: string }) {
  const resource = useResource(() => api<Task[]>("GET", `/projects/${projectId}/tasks`));
  const { data, error, loading } = resource;

  return (
    <div aria-busy={loading ? "true" : undefined}>
      {error && <Alert testid="tasks-alert" message={error} />}
      {!loading && !error && data && data.length === 0 && <p data-testid="tasks-empty">No tasks in this project.</p>}
      {!loading && !error && data && data.length > 0 && <TaskTable tasks={data} />}
    </div>
  );
}
