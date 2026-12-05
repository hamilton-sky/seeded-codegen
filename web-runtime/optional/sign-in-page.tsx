// The sign-in page (/ui/sign-in) and the signed-in person in the top bar. Built from the UI kit's contract components
// only, so every kit draws it. Copied as is into a --ui app (src/web/runtime/sign-in-page.tsx) only when the spec says
// `auth.providers`.
import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Form, PageHeader, SelectField, TextField } from "../ui/index.tsx";
import { Link } from "./navigation.tsx";
import {
  fetchAppConfig,
  fetchSession,
  googleSignInUrl,
  HOME_PATH,
  SIGN_IN_PATH,
  signInAs,
  signInWithPassword,
  signOut,
  signUpWithPassword,
  type AppConfig,
  type SessionUser,
} from "./session.ts";

/** Space between the page's blocks, whatever the kit. */
const SECTION = { marginBlockEnd: "1.5rem" } as const;

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Leaves the page for `to` with a fresh load, so nothing cached for the last person is shown to the next. */
const goTo = (to: string): void => window.location.assign(to);

/** The signed-in person (`undefined` until known, `null` for nobody). */
function useSession(): SessionUser | null | undefined {
  const [session, setSession] = useState<SessionUser | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetchSession().then(
      (s) => live && setSession(s),
      () => live && setSession(null),
    );
    return () => {
      live = false;
    };
  }, []);
  return session;
}

/** The toolbar's: who is signed in with a Sign out button, or a link to the sign-in page. */
export function UserMenu() {
  const session = useSession();
  const [error, setError] = useState<string | null>(null);
  if (session === undefined) return null;
  if (session === null)
    return (
      <Link data-testid="sign-in-link" to={SIGN_IN_PATH}>
        Sign in
      </Link>
    );
  const out = () => {
    signOut().then(
      () => goTo(HOME_PATH),
      (e: unknown) => setError(errorText(e)),
    );
  };
  return (
    <div data-testid="session">
      <span data-testid="session-user">
        {session.name}
        {session.role !== null ? ` (${session.role})` : ""}
      </span>{" "}
      <Button data-testid="sign-out" onClick={out} variant="secondary">
        Sign out
      </Button>
      {error !== null ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}

type Props = { roles: string[] };

/** The page: an email and password form (sign in, or create an account), Continue with Google, and test sign-in when the server has it. */
export function SignInPage({ roles }: Props) {
  const session = useSession();
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    fetchAppConfig().then(setConfig, (e: unknown) => setLoadError(errorText(e)));
  }, []);
  if (loadError !== null)
    return (
      <>
        <PageHeader title="Sign in" />
        <Alert data-testid="sign-in-error" tone="error">
          {loadError}
        </Alert>
      </>
    );
  if (config === null || session === undefined) return <PageHeader title="Sign in" />;
  if (session !== null)
    return (
      <>
        <PageHeader title="Sign in" />
        <p data-testid="sign-in-already">You are signed in as {session.name}.</p>
      </>
    );
  return (
    <>
      <PageHeader title="Sign in" />
      {config.providers.includes("google") ? <GoogleButton /> : null}
      {config.providers.includes("password") ? <PasswordForm /> : null}
      {config.testSignIn ? <TestSignIn roles={roles} /> : null}
    </>
  );
}

function GoogleButton() {
  const [error, setError] = useState<string | null>(null);
  const go = () => {
    setError(null);
    googleSignInUrl().then(goTo, (e: unknown) => setError(errorText(e)));
  };
  return (
    <section aria-label="Google" style={SECTION}>
      <Button data-testid="sign-in-google" onClick={go} variant="secondary">
        Continue with Google
      </Button>
      {error !== null ? (
        <Alert data-testid="sign-in-google-error" tone="error">
          {error}
        </Alert>
      ) : null}
    </section>
  );
}

function PasswordForm() {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    (creating ? signUpWithPassword(name.trim() || email.trim(), email.trim(), password) : signInWithPassword(email.trim(), password)).then(
      () => goTo(HOME_PATH),
      (e: unknown) => {
        setError(errorText(e));
        setBusy(false);
      },
    );
  };
  return (
    <section aria-label={creating ? "Create an account" : "Email and password"} style={SECTION}>
      <Form
        actions={
          <>
            <Button data-testid="sign-in-submit" disabled={busy} type="submit">
              {creating ? "Create account" : "Sign in"}
            </Button>
            <Button data-testid="sign-in-toggle" onClick={() => setCreating(!creating)} variant="secondary">
              {creating ? "I have an account" : "Create an account"}
            </Button>
          </>
        }
        busy={busy}
        error={error === null ? undefined : <span data-testid="sign-in-error">{error}</span>}
        noValidate
        onSubmit={submit}
      >
        {creating ? <TextField autoComplete="name" data-testid="sign-in-name" id="sign-in-name" label="Name" onChange={(e) => setName(e.target.value)} value={name} /> : null}
        <TextField autoComplete="email" data-testid="sign-in-email" id="sign-in-email" label="Email" onChange={(e) => setEmail(e.target.value)} type="email" value={email} />
        <TextField
          autoComplete={creating ? "new-password" : "current-password"}
          data-testid="sign-in-password"
          id="sign-in-password"
          label="Password"
          onChange={(e) => setPassword(e.target.value)}
          type="password"
          value={password}
        />
      </Form>
    </section>
  );
}

/** Only where the server has AUTH_TEST_SIGNIN on: sign in as a named user with a role, with no password. For tests. */
function TestSignIn({ roles }: Props) {
  const [id, setId] = useState("");
  const [role, setRole] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    signInAs(id.trim(), role).then(
      () => goTo(HOME_PATH),
      (e: unknown) => setError(errorText(e)),
    );
  };
  return (
    <section aria-label="Sign in as (testing)" data-testid="sign-in-as" style={SECTION}>
      <h2>Sign in as (testing only)</h2>
      <Form
        actions={
          <Button data-testid="sign-in-as-apply" type="submit">
            Sign in as
          </Button>
        }
        error={error === null ? undefined : <span data-testid="sign-in-as-error">{error}</span>}
        noValidate
        onSubmit={submit}
      >
        <TextField data-testid="sign-in-as-user" id="sign-in-as-user" label="User id" onChange={(e) => setId(e.target.value)} value={id} />
        <SelectField data-testid="sign-in-as-role" id="sign-in-as-role" label="Role" onChange={(e) => setRole(e.target.value)} value={role}>
          <option value="">No role</option>
          {roles.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </SelectField>
      </Form>
    </section>
  );
}
