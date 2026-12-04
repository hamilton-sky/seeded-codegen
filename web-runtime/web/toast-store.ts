// The toasts: short success messages that fade after a few seconds ("Order “Water damage” created."). A tiny store with
// no React in it, so node --test can run it; toast.tsx draws it. Errors are never toasts: they stay Alerts, where the
// stepper and a screen reader find them. Copied as is into every --ui app (src/web/runtime/toast-store.ts).
import type { ResourceConfig, Row } from "./config.ts";
import { displayOf } from "./config.ts";

export type Toast = { id: string; tone: "success" | "info" | "warning"; message: string };

/** How long a toast stays, in ms; it waits while the pointer or the keyboard is on it. */
export const TOAST_MS = 5000;
/** The most toasts on screen: a newer one pushes the oldest out. */
export const MAX_TOASTS = 3;

let toasts: Toast[] = [];
let counter = 0;
const listeners = new Set<() => void>();

const emit = (): void => {
  for (const listener of listeners) listener();
};

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const toastsSnapshot = (): Toast[] => toasts;

/** Shows `message`; answers the toast's id. */
export function toast(message: string, tone: Toast["tone"] = "success"): string {
  const id = `t${++counter}`;
  toasts = [...toasts, { id, tone, message }].slice(-MAX_TOASTS);
  emit();
  return id;
}

export function dismissToast(id: string): void {
  if (!toasts.some((t) => t.id === id)) return;
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

/** Takes every toast away (a test's reset). */
export function clearToasts(): void {
  toasts = [];
  emit();
}

/** A record's title in a message: at most 60 characters, cut with "…". */
export function shortTitle(title: string): string {
  const chars = [...title];
  return chars.length <= 60 ? title : `${chars.slice(0, 59).join("").trimEnd()}…`;
}

const quoted = (resource: ResourceConfig, row: Row): string => `“${shortTitle(displayOf(resource, row))}”`;

/** The sentences the toasts say, from the resource and the row: the copy guide's "Name the thing", short, no "successfully". */
export const toastCopy = {
  created: (resource: ResourceConfig, row: Row): string => `${resource.singular} ${quoted(resource, row)} created.`,
  saved: (resource: ResourceConfig, row: Row): string => `Changes to ${quoted(resource, row)} saved.`,
  deleted: (resource: ResourceConfig, row: Row): string => `${resource.singular} ${quoted(resource, row)} deleted.`,
  deletedMany: (resource: ResourceConfig, n: number): string => `${n} ${n === 1 ? resource.singular.toLowerCase() : resource.title.toLowerCase()} deleted.`,
  moved: (resource: ResourceConfig, row: Row, state: string): string => `${quoted(resource, row)} is now ${state}.`,
  done: (resource: ResourceConfig, row: Row, what: string): string => `${what}: ${quoted(resource, row)} updated.`,
};
