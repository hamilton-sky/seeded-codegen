import { useState, type FormEvent } from "react";
import { Button, Card, DescriptionList, EmptyState, Form, PageHeader, SelectField, TextField } from "panel-frame-ui";
import type { Project } from "../shared/projects.ts";
import { taskCreateSchema, taskStatuses, taskUpdateSchema, type Task } from "../shared/tasks.ts";
import { api, errorMessage } from "./api.ts";
import { DataTable, DeleteDialog, ErrorAlert, Loading, fieldLabel, useLoad, validate, type Column } from "./components.tsx";
import { StatusBadge } from "./projects.tsx";
import { Link, navigate, useLocation } from "./router.tsx";

const PATH = "tasks";
const PROJECT_LABEL = "Project";

function projectName(projects: Project[] | null, id: string): string {
  return projects?.find((p) => p.id === id)?.name ?? id;
}

export function TaskList() {
  const { data, error, loading } = useLoad(
    () => Promise.all([api<Task[]>("GET", "/tasks"), api<Project[]>("GET", "/projects")]),
    [],
  );
  const [tasks, projects] = data ?? [null, null];
  const columns: Column<Task>[] = [
    {
      key: "projectId",
      header: PROJECT_LABEL,
      cell: (t) => <Link to={`/${PATH}/${t.id}`}>{projectName(projects, t.projectId)}</Link>,
    },
    { key: "title", header: fieldLabel("title"), cell: (t) => t.title },
    { key: "status", header: fieldLabel("status"), cell: (t) => <StatusBadge status={t.status} /> },
  ];
  return (
    <div className="app-stack">
      <PageHeader
        title="Tasks"
        description="Every task: to do, doing or done."
        actions={
          <Button data-testid={`${PATH}-new`} onClick={() => navigate(`/${PATH}/new`)}>
            New
          </Button>
        }
      />
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorAlert testId={`${PATH}-alert`} message={error} />
      ) : tasks && tasks.length > 0 ? (
        <DataTable path={PATH} caption="Tasks" columns={columns} rows={tasks} />
      ) : (
        <div data-testid={`${PATH}-empty`}>
          <EmptyState title="No tasks yet" description="Add a task to a project to get started." />
        </div>
      )}
    </div>
  );
}

function FormErrorText({ message }: { message: string | null }) {
  return message ? <span data-testid={`${PATH}-form-error`}>{message}</span> : null;
}

export function TaskNew() {
  const { search } = useLocation();
  const projects = useLoad(() => api<Project[]>("GET", "/projects"), []);
  const [projectId, setProjectId] = useState(search.get("projectId") ?? "");
  const [title, setTitle] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const checked = validate(taskCreateSchema, { projectId, title });
    if (checked.errors) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const created = await api<Task>("POST", "/tasks", { projectId: checked.data.projectId, title: checked.data.title });
      navigate(`/${PATH}/${created.id}`);
    } catch (error) {
      setFormError(errorMessage(error));
      setSaving(false);
    }
  }

  return (
    <div className="app-stack">
      <PageHeader title="New task" description="A new task starts as todo." />
      <ErrorAlert testId={`${PATH}-alert`} message={projects.error} />
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          busy={saving}
          error={formError ? <FormErrorText message={formError} /> : null}
          actions={
            <>
              <Button type="submit" data-testid={`${PATH}-submit`} disabled={saving}>
                Create
              </Button>
              <Button variant="secondary" onClick={() => window.history.back()}>
                Cancel
              </Button>
            </>
          }
        >
          <SelectField
            label={PROJECT_LABEL}
            id={`${PATH}-field-projectId`}
            data-testid={`${PATH}-field-projectId`}
            name="projectId"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            error={errors.projectId}
          >
            <option value=""></option>
            {(projects.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            {projectId && projects.data && !projects.data.some((p) => p.id === projectId) ? (
              <option value={projectId}>{projectId}</option>
            ) : null}
          </SelectField>
          <TextField
            label={fieldLabel("title")}
            id={`${PATH}-field-title`}
            data-testid={`${PATH}-field-title`}
            type="text"
            name="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            error={errors.title}
          />
        </Form>
      </Card>
    </div>
  );
}

async function loadTask(id: string): Promise<{ task: Task; project: Project | null }> {
  const task = await api<Task>("GET", `/${PATH}/${id}`);
  const project = await api<Project>("GET", `/projects/${task.projectId}`).catch(() => null);
  return { task, project };
}

export function TaskDetail({ id }: { id: string }) {
  const { data, error, loading } = useLoad(() => loadTask(id), [id]);
  const [alert, setAlert] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function remove() {
    setDeleting(true);
    try {
      await api<void>("DELETE", `/${PATH}/${id}`);
      setConfirmOpen(false);
      navigate(`/${PATH}`);
    } catch (err) {
      setConfirmOpen(false);
      setAlert(errorMessage(err));
      setDeleting(false);
    }
  }

  if (loading) return <Loading />;
  if (error || !data) {
    return (
      <div className="app-stack">
        <PageHeader title="Task" />
        <ErrorAlert testId={`${PATH}-alert`} message={error ?? "Not found"} />
      </div>
    );
  }
  const { task, project } = data;
  return (
    <div className="app-stack">
      <PageHeader
        eyebrow="Task"
        title={task.title}
        actions={
          <div className="app-actions">
            <Button variant="secondary" data-testid={`${PATH}-edit`} onClick={() => navigate(`/${PATH}/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="danger" data-testid={`${PATH}-delete`} disabled={deleting} onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </div>
        }
      />
      <ErrorAlert testId={`${PATH}-alert`} message={alert} />
      <Card>
        <DescriptionList
          data-testid={`${PATH}-detail`}
          items={[
            { label: "Id", value: task.id },
            {
              label: PROJECT_LABEL,
              value: project ? <Link to={`/projects/${project.id}`}>{project.name}</Link> : task.projectId,
            },
            { label: fieldLabel("title"), value: task.title },
            { label: fieldLabel("status"), value: task.status },
          ]}
        />
      </Card>
      <DeleteDialog
        path={PATH}
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        onConfirm={remove}
        busy={deleting}
        title={`Delete task ${task.title}?`}
      />
    </div>
  );
}

export function TaskEdit({ id }: { id: string }) {
  const { data, error, loading } = useLoad(() => loadTask(id), [id]);
  if (loading) return <Loading />;
  if (error || !data) {
    return (
      <div className="app-stack">
        <PageHeader title="Edit task" />
        <ErrorAlert testId={`${PATH}-alert`} message={error ?? "Not found"} />
      </div>
    );
  }
  return <TaskEditForm task={data.task} project={data.project} />;
}

function TaskEditForm({ task, project }: { task: Task; project: Project | null }) {
  const [title, setTitle] = useState(task.title);
  const [status, setStatus] = useState<string>(task.status);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const checked = validate(taskUpdateSchema, { title, status });
    if (checked.errors) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      await api<Task>("PATCH", `/${PATH}/${task.id}`, checked.data);
      navigate(`/${PATH}/${task.id}`);
    } catch (err) {
      setFormError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <div className="app-stack">
      <PageHeader eyebrow="Task" title="Edit task" description="A task moves todo → doing → done, or from doing back to todo." />
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          busy={saving}
          error={formError ? <FormErrorText message={formError} /> : null}
          actions={
            <>
              <Button type="submit" data-testid={`${PATH}-submit`} disabled={saving}>
                Save
              </Button>
              <Button variant="secondary" onClick={() => navigate(`/${PATH}/${task.id}`)}>
                Cancel
              </Button>
            </>
          }
        >
          <div className="pf-field">
            <span className="pf-field-label">{PROJECT_LABEL}</span>
            <div className="app-fixed-value" id={`${PATH}-field-projectId`} data-testid={`${PATH}-field-projectId`}>
              {project?.name ?? task.projectId}
            </div>
          </div>
          <TextField
            label={fieldLabel("title")}
            id={`${PATH}-field-title`}
            data-testid={`${PATH}-field-title`}
            type="text"
            name="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            error={errors.title}
          />
          <SelectField
            label={fieldLabel("status")}
            id={`${PATH}-field-status`}
            data-testid={`${PATH}-field-status`}
            name="status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            error={errors.status}
          >
            {taskStatuses.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </SelectField>
        </Form>
      </Card>
    </div>
  );
}
