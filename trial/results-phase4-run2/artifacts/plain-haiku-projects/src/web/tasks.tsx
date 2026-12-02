import { useState, type FormEvent } from "react";
import { api } from "./api.ts";
import { Alert, Field, FormError, Link, fieldErrorsOf, messageOf, navigate, useResource } from "./ui.tsx";
import type { Project } from "../shared/projects.ts";
import { TASK_STATUSES, createTaskSchema, updateTaskSchema, type Task, type TaskStatus } from "../shared/tasks.ts";

interface TaskWithProjects {
  task: Task;
  names: Record<string, string>;
}

function namesOf(projects: Project[]): Record<string, string> {
  return Object.fromEntries(projects.map((project) => [project.id, project.name]));
}

// Used on the tasks list and on a project's detail page (without the Project column there).
export function TaskTable({ tasks, names }: { tasks: Task[]; names?: Record<string, string> }) {
  return (
    <table data-testid="tasks-table">
      <thead>
        <tr>
          <th>Title</th>
          {names && <th>Project</th>}
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {tasks.map((task) => (
          <tr key={task.id} data-testid={`tasks-row-${task.id}`}>
            <td>
              <Link to={`/ui/tasks/${task.id}`}>{task.title}</Link>
            </td>
            {names && <td>{names[task.projectId] ?? task.projectId}</td>}
            <td>{task.status}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function TasksList() {
  const resource = useResource(async () => {
    const [tasks, projects] = await Promise.all([
      api<Task[]>("GET", "/tasks"),
      api<Project[]>("GET", "/projects"),
    ]);
    return { tasks, names: namesOf(projects) };
  });
  const { data, error, loading } = resource;

  return (
    <section>
      <div className="toolbar">
        <h1>Tasks</h1>
        <button data-testid="tasks-new" onClick={() => navigate("/ui/tasks/new")}>
          New
        </button>
      </div>
      <div aria-busy={loading ? "true" : undefined}>
        {error && <Alert testid="tasks-alert" message={error} />}
        {!loading && !error && data && data.tasks.length === 0 && <p data-testid="tasks-empty">No tasks yet.</p>}
        {!loading && !error && data && data.tasks.length > 0 && (
          <TaskTable tasks={data.tasks} names={data.names} />
        )}
      </div>
    </section>
  );
}

export function TaskNew() {
  const projects = useResource(() => api<Project[]>("GET", "/projects"));
  const [projectId, setProjectId] = useState("");
  const [title, setTitle] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = createTaskSchema.safeParse({ projectId, title });
    if (!parsed.success) {
      setErrors(fieldErrorsOf(parsed.error));
      return;
    }
    setErrors({});
    setFormError(undefined);
    setBusy(true);
    try {
      const created = await api<Task>("POST", "/tasks", parsed.data);
      navigate(`/ui/tasks/${created.id}`);
    } catch (err) {
      setFormError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <section>
      <h1>New task</h1>
      {projects.error && <Alert testid="tasks-alert" message={projects.error} />}
      <form onSubmit={submit} noValidate>
        <FormError testid="tasks-form-error" message={formError} />
        <Field id="tasks-field-projectId" label="Project" error={errors.projectId}>
          <select
            id="tasks-field-projectId"
            data-testid="tasks-field-projectId"
            value={projectId}
            aria-invalid={errors.projectId ? "true" : undefined}
            onChange={(event) => setProjectId(event.target.value)}
          >
            <option value=""></option>
            {(projects.data ?? []).map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </Field>
        <Field id="tasks-field-title" label="Title" error={errors.title}>
          <input
            id="tasks-field-title"
            data-testid="tasks-field-title"
            type="text"
            value={title}
            aria-invalid={errors.title ? "true" : undefined}
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
        <button type="submit" data-testid="tasks-submit" disabled={busy}>
          Create
        </button>
      </form>
    </section>
  );
}

async function loadTaskWithProjects(id: string): Promise<TaskWithProjects> {
  const [task, projects] = await Promise.all([
    api<Task>("GET", `/tasks/${id}`),
    api<Project[]>("GET", "/projects"),
  ]);
  return { task, names: namesOf(projects) };
}

export function TaskDetail({ id }: { id: string }) {
  const resource = useResource(() => loadTaskWithProjects(id));
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const view = resource.data;

  async function remove() {
    try {
      await api("DELETE", `/tasks/${id}`);
      navigate("/ui/tasks");
    } catch (err) {
      setConfirming(false);
      setActionError(messageOf(err));
    }
  }

  const alertMessage = actionError ?? resource.error;

  return (
    <section aria-busy={resource.loading ? "true" : undefined}>
      <p>
        <Link to="/ui/tasks">Back to tasks</Link>
      </p>
      {alertMessage && <Alert testid="tasks-alert" message={alertMessage} />}
      {view && (
        <>
          <h1>{view.task.title}</h1>
          <dl data-testid="tasks-detail">
            <dt>Id</dt>
            <dd>{view.task.id}</dd>
            <dt>Project</dt>
            <dd>{view.names[view.task.projectId] ?? view.task.projectId}</dd>
            <dt>Title</dt>
            <dd>{view.task.title}</dd>
            <dt>Status</dt>
            <dd>{view.task.status}</dd>
          </dl>
          <div className="actions">
            <button data-testid="tasks-edit" onClick={() => navigate(`/ui/tasks/${id}/edit`)}>
              Edit
            </button>
            <button data-testid="tasks-delete" onClick={() => setConfirming(true)}>
              Delete
            </button>
          </div>
          {confirming && (
            <dialog open aria-label="Confirm delete">
              <p>Delete this task?</p>
              <div className="actions">
                <button data-testid="tasks-confirm-delete" onClick={remove}>
                  Delete
                </button>
                <button onClick={() => setConfirming(false)}>Cancel</button>
              </div>
            </dialog>
          )}
        </>
      )}
    </section>
  );
}

export function TaskEdit({ id }: { id: string }) {
  const resource = useResource(() => loadTaskWithProjects(id));
  const view = resource.data;

  return (
    <section aria-busy={resource.loading ? "true" : undefined}>
      <h1>Edit task</h1>
      {resource.error && <Alert testid="tasks-alert" message={resource.error} />}
      {view && <TaskEditForm task={view.task} projectName={view.names[view.task.projectId] ?? view.task.projectId} />}
    </section>
  );
}

// Mounted once the task has loaded, so its fields start from the task's values.
function TaskEditForm({ task, projectName }: { task: Task; projectName: string }) {
  const [title, setTitle] = useState(task.title);
  const [status, setStatus] = useState<TaskStatus>(task.status);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = updateTaskSchema.safeParse({ title, status });
    if (!parsed.success) {
      setErrors(fieldErrorsOf(parsed.error));
      return;
    }
    setErrors({});
    setFormError(undefined);
    setBusy(true);
    try {
      await api<Task>("PATCH", `/tasks/${task.id}`, parsed.data);
      navigate(`/ui/tasks/${task.id}`);
    } catch (err) {
      setFormError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <FormError testid="tasks-form-error" message={formError} />
      <div className="field">
        <span>Project</span>
        <span id="tasks-field-projectId" data-testid="tasks-field-projectId">
          {projectName}
        </span>
      </div>
      <Field id="tasks-field-title" label="Title" error={errors.title}>
        <input
          id="tasks-field-title"
          data-testid="tasks-field-title"
          type="text"
          value={title}
          aria-invalid={errors.title ? "true" : undefined}
          onChange={(event) => setTitle(event.target.value)}
        />
      </Field>
      <Field id="tasks-field-status" label="Status" error={errors.status}>
        <select
          id="tasks-field-status"
          data-testid="tasks-field-status"
          value={status}
          aria-invalid={errors.status ? "true" : undefined}
          onChange={(event) => setStatus(event.target.value as TaskStatus)}
        >
          {TASK_STATUSES.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </Field>
      <button type="submit" data-testid="tasks-submit" disabled={busy}>
        Save
      </button>
    </form>
  );
}
