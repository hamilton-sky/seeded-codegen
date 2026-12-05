// Who is calling, and the permission checks the generated routers make. Copied as is into a generated app
// (src/server/auth.ts) only when the spec declares `auth`.
// A rule is a list of "anyone" (no user needed), "user" (any signed-in user), "owner" (the user the row's owner field
// names) and role names. No user where one is needed answers 401; a user the rule does not allow answers 403.
import type { Request, RequestHandler, Response } from "express";
import { HttpError } from "./http.ts";

/**
 * The signed-in caller: their id, and their role (null when they have none). In an app with workspaces the role is the
 * one they have in the workspace they have open (`workspaceId`), and `sessionId` is the session that opened it.
 */
export type User = { id: string; role: string | null; workspaceId?: string | null; sessionId?: string };

/** How the app learns who is calling: a user, or null for nobody. */
export type Identify = (req: Request) => Promise<User | null> | User | null;

/**
 * The default identify: the `x-user-id` header is the user's id and `x-user-role` their role, as an auth proxy in front
 * of the app sets them. A role that is not one of `roles` is a 401: the caller says they are something the app has no
 * rule for.
 */
export function headerUser(req: Request, roles: readonly string[]): User | null {
  const id = req.get("x-user-id");
  if (id === undefined || id.trim() === "") return null;
  if (id.length > 200 || id.includes("\0")) throw new HttpError(401, "x-user-id is not a user id");
  const role = req.get("x-user-role");
  if (role === undefined || role === "") return { id, role: null };
  if (!roles.includes(role)) throw new HttpError(401, `x-user-role must be one of: ${roles.join(", ") || "(no roles)"}`);
  return { id, role };
}

/** Mounted before every router: puts the caller (or null) in res.locals.user; a failure is the error handler's. */
export function authenticate(identify: Identify): RequestHandler {
  return (req, res, next) => {
    Promise.resolve()
      .then(() => identify(req))
      .then(
        (user) => {
          res.locals.user = user;
          next();
        },
        (e: unknown) => next(e),
      );
  };
}

/** The caller authenticate() found. */
export const userOf = (res: Response): User | null => (res.locals.user as User | null | undefined) ?? null;

/** Whether the rule lets the user act on a row owned by `owner` (null: no row, or no owner). */
function allows(user: User | null, rule: readonly string[], owner: string | null | undefined): boolean {
  if (rule.includes("anyone")) return true;
  if (user === null) return false;
  if (rule.includes("user")) return true;
  if (user.role !== null && rule.includes(user.role)) return true;
  return rule.includes("owner") && owner != null && owner === user.id;
}

/** Throws 401 when the rule needs a user and there is none, 403 when it does not allow this user. */
export function allow(user: User | null, rule: readonly string[], owner?: string | null): void {
  if (allows(user, rule, owner)) return;
  if (user === null) throw new HttpError(401, "sign in first: this needs a user");
  throw new HttpError(403, "you are not allowed to do this");
}

/** Whether the user may read a row owned by `owner`; nobody, where the rule needs a user, is a 401. */
export function canRead(user: User | null, rule: readonly string[], owner: string | null | undefined): boolean {
  if (user === null && !rule.includes("anyone")) throw new HttpError(401, "sign in first: this needs a user");
  return allows(user, rule, owner);
}

/**
 * Which rows a list holds for this user: null for every row, or a user id for only the rows that user owns (when the
 * rule allows them only as "owner"). 401 without a user where one is needed; 403 when the rule allows the user nothing.
 */
export function readScope(user: User | null, rule: readonly string[]): string | null {
  if (allows(user, rule, null)) return null;
  if (user === null) throw new HttpError(401, "sign in first: this needs a user");
  if (rule.includes("owner")) return user.id;
  throw new HttpError(403, "you are not allowed to do this");
}
