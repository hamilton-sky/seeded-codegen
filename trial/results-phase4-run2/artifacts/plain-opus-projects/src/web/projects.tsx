import { useState, type FormEvent } from "react";
import { Badge, Button, Card, DescriptionList, EmptyState, Form, PageHeader, TextField } from "panel-frame-ui";
import { projectCreateSchema, type Project } from "../shared/projects.ts";
import type { Task } from "../shared/tasks.ts";
import { api, errorMessage } from "./api.ts";
import { DataTable, DeleteDialog, ErrorAlert, Loading, fieldLabel, useLoad, validate, type Column } from "./components.tsx";
import { Link, navigate } from "./router.tsx";

const PATH = "projects";

export function StatusBadge({ status }: { status: string }) {
  const tone = status === "done" || status === "closed" ? "success" : status === "doing" ? "warning" : "neutral";
  return <Badge tone={tone}>{status}</Badge>;
}

export function ProjectList() {
  const { data, error, loading } = useLoad(() => api<Project[]>("GET", "/projects"), []);
  const columns: Column<Project>[] = [
    { key: "name", header: fieldLabel("name"), cell: (p) => <Link to={`/projects/${p.id}`}>{p.name}</Link> },
    { key: "status", header: fieldLabel("status"), cell: (p) => <StatusBadge status={p.status} /> },
  ];
  return (
    <div className="app-stack">
      <PageHeader
        title="Projects"
        description="Every project and whether it is still open."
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
      ) : data && data.length > 0 ? (
        <DataTable path={PATH} caption="Projects" columns={columns} rows={data} />
      ) : (
        <div data-testid={`${PATH}-empty`}>
          <EmptyState title="No projects yet" description="Add a project to start tracking its tasks." />
        </div>
      )}
    </div>
  );
}

export function ProjectNew() {
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const checked = validate(projectCreateSchema, { name });
    if (checked.errors) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const created = await api<Project>("POST", "/projects", checked.data);
      navigate(`/${PATH}/${created.id}`);
    } catch (error) {
      setFormError(errorMessage(error));
      setSaving(false);
    }
  }

  return (
    <div className="app-stack">
      <PageHeader title="New project" description="A new project starts open." />
      <Card>
        <Form
          noValidate
          onSubmit={submit}
          busy={saving}
          error={formError ? <span data-testid={`${PATH}-form-error`}>{formError}</span> : null}
          actions={
            <>
              <Button type="submit" data-testid={`${PATH}-submit`} disabled={saving}>
                Create
              </Button>
              <Button variant="secondary" onClick={() => navigate(`/${PATH}`)}>
                Cancel
              </Button>
            </>
          }
        >
          <TextField
            label={fieldLabel("name")}
            id={`${PATH}-field-name`}
            data-testid={`${PATH}-field-name`}
            type="text"
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
          />
        </Form>
      </Card>
    </div>
  );
}

export function ProjectDetail({ id }: { id: string }) {
  const project = useLoad(() => api<Project>("GET", `/projects/${id}`), [id]);
  const tasks = useLoad(() => api<Task[]>("GET", `/projects/${id}/tasks`), [id]);
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  async function act(action: "close" | "reopen") {
    setAlert(null);
    setBusy(action);
    try {
      const updated = await api<Project>("POST", `/projects/${id}/${action}`);
      project.setData(updated);
    } catch (error) {
      setAlert(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy("delete");
    try {
      await api<void>("DELETE", `/projects/${id}`);
      setConfirmOpen(false);
      navigate(`/${PATH}`);
    } catch (error) {
      setConfirmOpen(false);
      setAlert(errorMessage(error));
      setBusy(null);
    }
  }

  if (project.loading) return <Loading />;
  if (project.error || !project.data) {
    return (
      <div className="app-stack">
        <PageHeader title="Project" />
        <ErrorAlert testId={`${PATH}-alert`} message={project.error ?? "Not found"} />
      </div>
    );
  }
  const p = project.data;
  const taskColumns: Column<Task>[] = [
    { key: "title", header: fieldLabel("title"), cell: (t) => <Link to={`/tasks/${t.id}`}>{t.title}</Link> },
    { key: "status", header: fieldLabel("status"), cell: (t) => <StatusBadge status={t.status} /> },
  ];

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow="Project"
        title={p.name}
        actions={
          <div className="app-actions">
            <Button
              variant="secondary"
              data-testid={`${PATH}-action-close`}
              disabled={busy !== null}
              onClick={() => act("close")}
            >
              Close
            </Button>
            <Button
              variant="secondary"
              data-testid={`${PATH}-action-reopen`}
              disabled={busy !== null}
              onClick={() => act("reopen")}
            >
              Reopen
            </Button>
            <Button variant="danger" data-testid={`${PATH}-delete`} disabled={busy !== null} onClick={() => setConfirmOpen(true)}>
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
            { label: "Id", value: p.id },
            { label: fieldLabel("name"), value: p.name },
            { label: fieldLabel("status"), value: p.status },
          ]}
        />
      </Card>
      <div className="app-actions">
        <h2 className="app-section-title">Tasks</h2>
        <Link className="pf-button pf-button-secondary" to={`/tasks/new?projectId=${encodeURIComponent(p.id)}`}>
          New task
        </Link>
      </div>
      {tasks.loading ? (
        <Loading label="Loading tasks" />
      ) : tasks.error ? (
        <ErrorAlert testId="tasks-alert" message={tasks.error} />
      ) : tasks.data && tasks.data.length > 0 ? (
        <DataTable path="tasks" caption={`Tasks of ${p.name}`} columns={taskColumns} rows={tasks.data} />
      ) : (
        <EmptyState title="No tasks yet" description="This project has no task." />
      )}
      <DeleteDialog
        path={PATH}
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        onConfirm={remove}
        busy={busy === "delete"}
        title={`Delete project ${p.name}?`}
      />
    </div>
  );
}
