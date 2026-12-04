// The environment a generated app with real sign-in (`auth.providers`) needs to run in a trial, and the fake OpenID
// provider that stands in for Google there. An app without sign-in (no src/server/login.ts or server/login.py) gets nothing extra.
//   loginEnv(appDir, port)  -> {} or { AUTH_SECRET, AUTH_BASE_URL, AUTH_TEST_SIGNIN, GOOGLE_*, AUTH_GOOGLE_ISSUER }
//   stopFakeOidc()          -> stops the provider if one was started (it starts on the first loginEnv that needs it)
// The provider is backend-runtime/optional/fake-oidc.ts, the file generated apps carry in test/support/. It approves
// every sign-in at once as one fixed person (Ada Fake, ada@example.test).
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
let fake = null;

/** Whether the app at appDir has real sign-in (a TypeScript app's src/server/login.ts, a Python app's server/login.py), and which providers. */
export function loginOf(appDir) {
  const python = existsSync(join(appDir, "server", "login.py"));
  if (!python && !existsSync(join(appDir, "src", "server", "login.ts"))) return null;
  let providers = ["password", "google"];
  try {
    const m = python
      ? /providers=(\([^)]*\))/.exec(readFileSync(join(appDir, "server", "app.py"), "utf8"))
      : /providers: (\[[^\]]*\])/.exec(readFileSync(join(appDir, "src", "server", "app.ts"), "utf8"));
    if (m) providers = JSON.parse(python ? `[${m[1].slice(1, -1).replace(/,\s*$/, "")}]` : m[1]);
  } catch {
    // keep both: the app starts either way
  }
  return { providers };
}

async function fakeOidc() {
  if (fake === null) {
    const { startFakeOidc } = await import(pathToFileURL(join(repo, "backend-runtime", "optional", "fake-oidc.ts")).href);
    fake = await startFakeOidc({ clientId: "trial-client-id", clientSecret: "trial-client-secret" });
  }
  return fake;
}

export async function loginEnv(appDir, port) {
  const login = loginOf(appDir);
  if (login === null) return {};
  const env = {
    NODE_ENV: "development",
    AUTH_SECRET: "trial-secret-trial-secret-trial-secret-0123",
    AUTH_BASE_URL: `http://127.0.0.1:${port}`,
    AUTH_TEST_SIGNIN: "1",
  };
  if (login.providers.includes("google")) {
    const oidc = await fakeOidc();
    Object.assign(env, { GOOGLE_CLIENT_ID: oidc.clientId, GOOGLE_CLIENT_SECRET: oidc.clientSecret, AUTH_GOOGLE_ISSUER: oidc.issuer });
  }
  return env;
}

export async function stopFakeOidc() {
  if (fake !== null) await fake.close();
  fake = null;
}
