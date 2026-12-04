// Who is signed in, and the calls the sign-in page makes: Better Auth's routes under /api/auth, as JSON over fetch.
// No DOM here, so node --test can run it. Copied as is into a --ui app (src/web/runtime/session.ts) only when the
// spec says `auth.providers`.

/** The signed-in person, as the server knows them. */
export type SessionUser = { id: string; name: string; email: string; role: string | null };
/** What the sign-in page offers: the spec's providers, and whether the server has test sign-in on. */
export type AppConfig = { providers: ("password" | "google")[]; testSignIn: boolean };

/** Where the sign-in page lives, under the UI. */
export const SIGN_IN_PATH = "/ui/sign-in";
/** Where a person lands once signed in or out. */
export const HOME_PATH = "/ui/";

/** A failed sign-in call: the server's message, or why the request failed. */
export class SignInError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignInError";
  }
}

/** The message in Better Auth's `{ message, code }` (or the app's `{ error }`), else `fallback`. */
export function messageOf(text: string, fallback: string): string {
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body === "object" && body !== null) {
      const { message, error } = body as { message?: unknown; error?: unknown };
      if (typeof message === "string" && message !== "") return message;
      if (typeof error === "string" && error !== "") return error;
    }
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
  }
  return fallback;
}

async function call(method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(path, body === undefined ? { method, credentials: "same-origin" } : { method, credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch (e) {
    throw new SignInError(`${method} ${path} did not reach the server: ${e instanceof Error ? e.message : String(e)}`);
  }
  const text = await res.text();
  if (!res.ok) throw new SignInError(messageOf(text, `${method} ${path} answered ${res.status}`));
  if (text === "") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new SignInError(`${method} ${path} answered something that is not JSON`);
  }
}

/** The person signed in now, or null. */
export async function fetchSession(): Promise<SessionUser | null> {
  const body = (await call("GET", "/api/auth/get-session")) as { user?: Partial<SessionUser> } | null | undefined;
  const u = body?.user;
  if (u === undefined || typeof u.id !== "string") return null;
  return { id: u.id, name: u.name ?? u.id, email: u.email ?? "", role: u.role ?? null };
}

export const fetchAppConfig = (): Promise<AppConfig> => call("GET", "/api/auth/app-config") as Promise<AppConfig>;

export async function signUpWithPassword(name: string, email: string, password: string): Promise<void> {
  await call("POST", "/api/auth/sign-up/email", { name, email, password });
}

export async function signInWithPassword(email: string, password: string): Promise<void> {
  await call("POST", "/api/auth/sign-in/email", { email, password });
}

/** The address Google's sign-in starts at: the browser goes there, and comes back signed in to HOME_PATH. */
export async function googleSignInUrl(): Promise<string> {
  const body = (await call("POST", "/api/auth/sign-in/social", { provider: "google", callbackURL: HOME_PATH, errorCallbackURL: SIGN_IN_PATH })) as { url?: unknown };
  if (typeof body?.url !== "string") throw new SignInError("the server did not say where Google's sign-in is");
  return body.url;
}

/** Test sign-in (only where the server has it on): sign in as `id`, with `role` (none when empty). */
export async function signInAs(id: string, role: string): Promise<void> {
  await call("POST", "/api/auth/test/sign-in", { id, role });
}

export async function signOut(): Promise<void> {
  await call("POST", "/api/auth/sign-out", {});
}
