// Real sign-in for an app whose spec says `auth.providers`: Better Auth (password and Google), its session as the
// app's identify(), and a test-only "sign in as". Copied as is into a generated app (src/server/login.ts) only then.
//
// What the person running the app sets (createLogin refuses to start without what it needs, naming each variable):
//   AUTH_SECRET          at least 32 random characters; required when NODE_ENV=production
//   AUTH_BASE_URL        where the app is reached, e.g. https://notes.example.com; required when NODE_ENV=production
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET   with the google provider: an OAuth client of type Web application, whose
//                        redirect URI is <AUTH_BASE_URL>/api/auth/callback/google
//   AUTH_TEST_SIGNIN=1   tests only: adds POST /api/auth/test/sign-in { id, role? }. Refused when NODE_ENV=production.
//   AUTH_GOOGLE_ISSUER   tests only: a fake OpenID provider standing in for Google. Refused when NODE_ENV=production.
import { randomBytes } from "node:crypto";
import type { RequestHandler } from "express";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import type { BetterAuthPlugin } from "better-auth";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { account, session, user, verification } from "../db/auth-schema.ts";
import type { Identify, User } from "./auth.ts";

/** What a workspace app plugs into sign-in (the object createWorkspaces makes in workspaces.ts; named here so this file stands alone). */
export type LoginWorkspaces = {
  sessionCreated(userId: string, sessionId: string): Promise<void>;
  resolve(userId: string, sessionId: string): Promise<{ workspaceId: string; role: string | null } | null>;
  testJoin(userId: string, workspaceId: string, role: string | null): Promise<void>;
  activate(sessionId: string, workspaceId: string): Promise<void>;
};

export type Provider = "password" | "google";
export type LoginOptions = { roles: readonly string[]; providers: readonly Provider[]; defaultRole?: string };
export type Login = {
  /** Mount at /api/auth/{*splat}, before the JSON body parser. */
  handler: RequestHandler;
  /** The session as the app's identify(). */
  identify: Identify;
  /** Whether POST /api/auth/test/sign-in exists in this process. */
  testSignIn: boolean;
};

const GOOGLE_ISSUER = "https://accounts.google.com";
const TEST_ID = /^[A-Za-z0-9._-]{1,64}$/;
/** The workspace test sign-in puts people in when it is not told one: every test user shares it, as they would a team. */
export const TEST_WORKSPACE = "test-workspace";

/** Why the app cannot start with this environment: one line per problem (none: it can). */
export function loginProblems(options: LoginOptions, env: NodeJS.ProcessEnv): string[] {
  const problems: string[] = [];
  const production = env.NODE_ENV === "production";
  const google = options.providers.includes("google");
  if (google) {
    for (const name of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"])
      if (!env[name]) problems.push(`${name} is not set: sign-in with Google is on, so create an OAuth client (type Web application) in Google Cloud Console and set ${name} to its ${name.endsWith("ID") ? "client id" : "client secret"}.`);
  }
  const secret = env.AUTH_SECRET;
  if (secret === undefined || secret === "") {
    if (production) problems.push(`AUTH_SECRET is not set: it signs the session cookies; set it to at least 32 random characters (for example the output of: openssl rand -base64 32).`);
  } else if (secret.length < 32) problems.push(`AUTH_SECRET is ${secret.length} characters; it must be at least 32 random characters.`);
  const base = env.AUTH_BASE_URL;
  if (base === undefined || base === "") {
    if (production) problems.push(`AUTH_BASE_URL is not set: set it to where the app is reached, for example https://app.example.com (Google sends people back to <AUTH_BASE_URL>/api/auth/callback/google).`);
  } else {
    try {
      const u = new URL(base);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("scheme");
    } catch {
      problems.push(`AUTH_BASE_URL "${base}" is not an http(s) URL such as https://app.example.com.`);
    }
  }
  const test = env.AUTH_TEST_SIGNIN;
  if (test !== undefined && test !== "" && test !== "0" && test !== "1") problems.push(`AUTH_TEST_SIGNIN must be 1 (tests only) or unset; got "${test}".`);
  if (test === "1" && production) problems.push(`AUTH_TEST_SIGNIN=1 is not allowed with NODE_ENV=production: it lets anyone sign in as anyone. Unset it.`);
  if (env.AUTH_GOOGLE_ISSUER && production) problems.push(`AUTH_GOOGLE_ISSUER is for tests (a fake provider in place of Google) and is not allowed with NODE_ENV=production. Unset it.`);
  return problems;
}

/** The app's own plugin: what the sign-in page needs to know, and (tests only) signing in as someone without Google. */
function appPlugin(options: LoginOptions, testSignIn: boolean, workspaces: LoginWorkspaces | undefined): BetterAuthPlugin {
  const roles = options.roles;
  return {
    id: "codegen",
    endpoints: {
      appConfig: createAuthEndpoint("/app-config", { method: "GET" }, async (ctx) => ctx.json({ providers: [...options.providers], testSignIn })),
      ...(testSignIn
        ? {
            testSignIn: createAuthEndpoint(
              "/test/sign-in",
              { method: "POST", body: z.object({ id: z.string(), role: z.string().optional(), workspace: z.string().optional() }) },
              async (ctx) => {
                const { id, role, workspace } = ctx.body;
                if (!TEST_ID.test(id)) throw ctx.error("BAD_REQUEST", { message: "id must be 1 to 64 letters, digits, dots, dashes or underscores" });
                if (workspace !== undefined && workspace !== "" && !TEST_ID.test(workspace)) throw ctx.error("BAD_REQUEST", { message: "workspace must be 1 to 64 letters, digits, dots, dashes or underscores" });
                if (role !== undefined && role !== "" && !roles.includes(role)) throw ctx.error("BAD_REQUEST", { message: `role must be one of: ${roles.join(", ") || "(no roles)"}` });
                const row = { role: role === undefined || role === "" ? null : role };
                const found = await ctx.context.internalAdapter.findUserById(id);
                const now = new Date();
                const who = found
                  ? await ctx.context.internalAdapter.updateUser(id, row)
                  : await ctx.context.adapter.create<Record<string, unknown>>({ model: "user", forceAllowId: true, data: { id, name: id, email: `${id.toLowerCase()}@test.invalid`, emailVerified: true, ...row, createdAt: now, updatedAt: now } });
                // With workspaces the role is the one the person has in the workspace they are put in.
                const open = workspace === undefined || workspace === "" ? TEST_WORKSPACE : workspace;
                if (workspaces) await workspaces.testJoin(id, open, row.role);
                const created = await ctx.context.internalAdapter.createSession(id);
                if (workspaces) await workspaces.activate(created.id, open);
                await setSessionCookie(ctx, { session: created, user: who as never });
                return ctx.json({ user: { id, role: row.role, ...(workspaces ? { workspaceId: open } : {}) } });
              },
            ),
          }
        : {}),
    },
  };
}

/** Better Auth on the app's database, the session as identify(). Throws with every problem when it cannot start. */
export function createLogin(db: Db, options: LoginOptions, env: NodeJS.ProcessEnv = process.env, workspaces?: LoginWorkspaces): Login {
  const problems = loginProblems(options, env);
  if (problems.length) throw new Error(`sign-in is not set up:\n${problems.map((p) => `- ${p}`).join("\n")}`);
  const testSignIn = env.AUTH_TEST_SIGNIN === "1";
  if (testSignIn) console.warn("AUTH_TEST_SIGNIN=1: anyone can sign in as anyone at /api/auth/test/sign-in. This is for tests only.");
  let secret = env.AUTH_SECRET;
  if (secret === undefined || secret === "") {
    secret = randomBytes(32).toString("base64url");
    console.warn("AUTH_SECRET is not set: using a key that lasts until this process stops, so everyone is signed out on restart.");
  }
  const issuer = (env.AUTH_GOOGLE_ISSUER || GOOGLE_ISSUER).replace(/\/$/, "");
  const auth = betterAuth({
    secret,
    ...(env.AUTH_BASE_URL ? { baseURL: env.AUTH_BASE_URL } : {}),
    database: drizzleAdapter(db, { provider: "pg", schema: { user, session, account, verification } }),
    emailAndPassword: { enabled: options.providers.includes("password"), autoSignIn: true },
    user: { additionalFields: { role: { type: "string", required: false, input: false } } },
    databaseHooks: {
      user: { create: { before: async (u) => ({ data: { ...u, role: options.defaultRole ?? null } }) } },
      ...(workspaces ? { session: { create: { after: async (created) => workspaces.sessionCreated(created.userId, created.id) } } } : {}),
    },
    plugins: [
      appPlugin(options, testSignIn, workspaces),
      ...(options.providers.includes("google")
        ? [
            genericOAuth({
              config: [
                {
                  providerId: "google",
                  clientId: env.GOOGLE_CLIENT_ID!,
                  clientSecret: env.GOOGLE_CLIENT_SECRET!,
                  discoveryUrl: `${issuer}/.well-known/openid-configuration`,
                  scopes: ["openid", "email", "profile"],
                },
              ],
            }),
          ]
        : []),
    ],
  });
  const identify: Identify = async (req): Promise<User | null> => {
    const found = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (found === null) return null;
    if (workspaces) {
      // The role is the one they have in the workspace this session has open (none when they are in none).
      const open = await workspaces.resolve(found.user.id, found.session.id);
      return { id: found.user.id, role: open?.role ?? null, workspaceId: open?.workspaceId ?? null, sessionId: found.session.id };
    }
    const role = (found.user as { role?: string | null }).role ?? null;
    return { id: found.user.id, role: role !== null && options.roles.includes(role) ? role : null };
  };
  return { handler: toNodeHandler(auth), identify, testSignIn };
}
