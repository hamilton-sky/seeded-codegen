// The workspace switcher in the top bar and the Workspaces page (/ui/workspaces): the person's workspaces, create one,
// and the people of the open one with "Add a person" for an admin. Built from the UI kit's contract components only,
// so every kit draws it. Copied as is into a --ui app (src/web/runtime/workspaces-page.tsx) only when the spec says
// `auth.workspaces`.
import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Form, PageHeader, SelectField, Table, TextField } from "../ui/index.tsx";
import { addMember, createWorkspace, fetchMembers, fetchWorkspaces, switchWorkspace, type Member, type MyWorkspaces } from "./workspaces.ts";

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const SECTION = { marginBlockEnd: "1.5rem" } as const;

/** Leaves for `to` with a fresh load, so nothing cached for the last workspace is shown in the next. */
const reload = (): void => window.location.assign(window.location.pathname);

/** The workspaces and the open one (`undefined` until known). */
function useWorkspaces(): MyWorkspaces | undefined {
  const [mine, setMine] = useState<MyWorkspaces | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetchWorkspaces().then(
      (w) => live && setMine(w),
      () => live && setMine({ active: null, items: [] }),
    );
    return () => {
      live = false;
    };
  }, []);
  return mine;
}

/** The toolbar's: a select of the person's workspaces; choosing one opens it and reloads the page. Nothing for nobody. */
export function WorkspaceSwitcher() {
  const mine = useWorkspaces();
  const [error, setError] = useState<string | null>(null);
  /** The choice, shown at once: the page reloads once the server has switched. */
  const [picked, setPicked] = useState<string | null>(null);
  if (mine === undefined || mine.items.length === 0) return null;
  const choose = (id: string) => {
    setError(null);
    setPicked(id);
    switchWorkspace(id).then(reload, (e: unknown) => {
      setPicked(null);
      setError(errorText(e));
    });
  };
  return (
    <div data-testid="workspace-switcher">
      <SelectField aria-label="Workspace" data-testid="workspace-select" id="workspace-select" label="Workspace" onChange={(e) => choose(e.target.value)} value={picked ?? mine.active ?? ""}>
        {mine.active === null ? <option value="">No workspace open</option> : null}
        {mine.items.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </SelectField>
      {error !== null ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}

/** The page: my workspaces, a form to create one, the open workspace's people and a form to add one by email. */
export function WorkspacesPage({ roles }: { roles: string[] }) {
  const mine = useWorkspaces();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => {
    fetchMembers().then(setMembers, (e: unknown) => setMembersError(errorText(e)));
  };
  useEffect(refresh, []);

  if (mine === undefined) return <PageHeader title="Workspaces" />;
  const open = mine.items.find((w) => w.id === mine.active);

  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    createWorkspace(name.trim()).then(reload, (e: unknown) => {
      setError(errorText(e));
      setBusy(false);
    });
  };
  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    addMember(email.trim(), role).then(
      () => {
        setNotice(`${email.trim()} is in ${open?.name ?? "the workspace"}.`);
        setEmail("");
        setBusy(false);
        refresh();
      },
      (e: unknown) => {
        setError(errorText(e));
        setBusy(false);
      },
    );
  };

  return (
    <>
      <PageHeader title="Workspaces" />
      {error !== null ? (
        <Alert data-testid="workspace-error" tone="error">
          {error}
        </Alert>
      ) : null}
      {notice !== null ? (
        <Alert data-testid="workspace-notice" tone="success">
          {notice}
        </Alert>
      ) : null}
      <section aria-label="Your workspaces" style={SECTION}>
        <Table
          caption="Your workspaces"
          columns={[
            { key: "name", header: "Workspace", cell: (w) => w.name },
            { key: "role", header: "Your role", cell: (w) => w.role ?? "none" },
            { key: "open", header: "Open", cell: (w) => (w.id === mine.active ? "open now" : "") },
          ]}
          data-testid="workspace-table"
          rowKey={(w) => w.id}
          rows={mine.items}
        />
      </section>
      <section aria-label="New workspace" style={SECTION}>
        <Form actions={<Button data-testid="workspace-create" type="submit">Create workspace</Button>} busy={busy} onSubmit={create}>
          <TextField data-testid="workspace-name" id="workspace-name" label="Workspace name" onChange={(e) => setName(e.target.value)} value={name} />
        </Form>
      </section>
      <section aria-label="People" style={SECTION}>
        <h2>People in {open?.name ?? "the open workspace"}</h2>
        {membersError !== null ? (
          <Alert data-testid="workspace-members-error" tone="error">
            {membersError}
          </Alert>
        ) : (
          <Table
            caption="People"
            columns={[
              { key: "who", header: "Person", cell: (m) => m.name ?? m.email ?? m.userId },
              { key: "email", header: "Email", cell: (m) => m.email ?? "" },
              { key: "role", header: "Role", cell: (m) => m.role ?? "none" },
            ]}
            data-testid="workspace-members"
            rowKey={(m) => m.userId}
            rows={members ?? []}
          />
        )}
        {open?.role === "admin" ? (
          <Form actions={<Button data-testid="workspace-add-member" type="submit">Add a person</Button>} busy={busy} onSubmit={add}>
            <TextField autoComplete="email" data-testid="workspace-member-email" id="workspace-member-email" label="Email of their account" onChange={(e) => setEmail(e.target.value)} type="email" value={email} />
            <SelectField data-testid="workspace-member-role" id="workspace-member-role" label="Role" onChange={(e) => setRole(e.target.value)} value={role}>
              <option value="">Default role</option>
              {["admin", ...roles.filter((r) => r !== "admin")].map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </SelectField>
          </Form>
        ) : null}
      </section>
    </>
  );
}
