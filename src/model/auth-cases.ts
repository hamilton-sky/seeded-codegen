// The sign-in and permission test cases, decided once from the model: which tests an app gets and what each is
// called. Both backends' test renderers (src/backend/render-tests-rules.ts, render-login-tests.ts and their Python
// counterparts) write the cases this module lists, so the two apps carry the same tests under the same titles and a
// case added here appears in both. What a case does is each renderer's: only the decision and the title live here.
import type { ApiModel, ModelResource } from "./api-model";

/** The titles of the sign-in tests (test/login.test.ts, tests/test_login.py). */
export const LOGIN_TITLES = {
  appConfig: "the sign-in page learns the providers and whether test sign-in is on",
  testSignIn: "test sign-in signs in as the user it names, with the role it names, and only when it is on",
  startRefusals: "the app refuses to start without what sign-in needs, and never with test sign-in in production",
  password: "password: sign up, sign out, sign in, a wrong password and a second account with the same email",
  noPassword: "password sign-in is not offered",
  google: "google: the code flow against the fake provider signs the person in, with state and PKCE checked",
} as const;

export type LoginCaseId = keyof typeof LOGIN_TITLES;

/** The sign-in tests a model gets, in order: nothing without `auth.providers`. */
export function loginCases(model: ApiModel): { id: LoginCaseId; title: string }[] {
  const providers = model.auth?.providers;
  if (providers === undefined) return [];
  const ids: LoginCaseId[] = ["appConfig", "testSignIn", "startRefusals", providers.includes("password") ? "password" : "noPassword", ...(providers.includes("google") ? (["google"] as const) : [])];
  return ids.map((id) => ({ id, title: LOGIN_TITLES[id] }));
}

export type PermissionCaseId = "createNoUser" | "ownerIsCaller" | "strangerCannotSee" | "strangerCannotDelete" | "listNoUser";
/** One permission test of a resource: its id, its title and, for strangerCannotSee, whether the list is checked too. */
export type PermissionCase = { id: PermissionCaseId; title: string; scopedList?: boolean };

/**
 * The ownership and permission tests of one resource, in order. A rule that is absent (or `anyone`) leaves a route
 * open to nobody-in-particular, so the tests only cover what the rules close.
 */
export function permissionCases(r: ModelResource, model: ApiModel): PermissionCase[] {
  if (model.auth === undefined) return [];
  const T = r.name;
  const rule = (op: "create" | "read" | "update" | "delete"): readonly string[] | undefined => r.permissions?.[op];
  const anyone = (op: "create" | "read" | "update" | "delete"): boolean => {
    const x = rule(op);
    return x === undefined || x.includes("anyone");
  };
  const out: PermissionCase[] = [];
  if (!anyone("create") || r.owner) out.push({ id: "createNoUser", title: `${T}: create with no user is 401` });
  if (r.owner) out.push({ id: "ownerIsCaller", title: `${T}: the row's ${r.owner} is the user who created it, whatever the body says` });
  const read = rule("read");
  const strangerReads = read === undefined || read.includes("anyone") || read.includes("user");
  if (r.owner && read && !strangerReads && r.operations.includes("get"))
    out.push({ id: "strangerCannotSee", title: `${T}: another user without a role cannot see the row: 404, and it is not in their list`, scopedList: r.operations.includes("list") && read.includes("owner") });
  const del = rule("delete");
  if (r.operations.includes("delete") && del && !del.includes("anyone") && !del.includes("user") && strangerReads)
    out.push({ id: "strangerCannotDelete", title: `${T}: another user without a role cannot delete the row: 403` });
  if (!anyone("read") && r.operations.includes("list")) out.push({ id: "listNoUser", title: `${T}: the list with no user is 401` });
  return out;
}
