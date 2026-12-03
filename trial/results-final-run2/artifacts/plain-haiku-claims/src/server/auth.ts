import type { Request } from 'express';
import { HttpError } from './errors.ts';

export const roles = ['adjuster', 'finance', 'manager'] as const;
export type Role = (typeof roles)[number];

export type Actor = { id: string; role: Role | null };

function header(req: Request, name: string): string | undefined {
  const value = req.get(name)?.trim();
  return value ? value : undefined;
}

/** Who is calling, from the x-user-id and x-user-role headers. Null when no user name is sent. */
export function actorOf(req: Request): Actor | null {
  const id = header(req, 'x-user-id');
  if (!id) return null;
  const role = header(req, 'x-user-role');
  const known = role !== undefined && (roles as readonly string[]).includes(role);
  return { id, role: known ? (role as Role) : null };
}

export function requireActor(req: Request): Actor {
  const actor = actorOf(req);
  if (!actor) throw new HttpError(401, 'Say who you are with the x-user-id header');
  return actor;
}

export function requireRole(actor: Actor, allowed: readonly Role[], message: string): void {
  if (!actor.role || !allowed.includes(actor.role)) throw new HttpError(403, message);
}
