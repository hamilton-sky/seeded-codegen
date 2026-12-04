// How a status value is badged. A field's own `tones` (or its stateMachine's) win; a value left out gets a tone from
// its name by the table below, else neutral. The words are the ones statuses are called in business apps; a value
// that is none of them is neutral, so a wrong guess is never alarming.
import type { ModelField, ModelResource } from "../model/api-model";
import type { Tone } from "../http/spec";

/** Words that make a value good news, bad news, a warning, or neither-but-notable. A value matches when it is, or starts or ends with, one of them. */
const WORDS: Record<Exclude<Tone, "neutral">, string[]> = {
  success: ["done", "complete", "completed", "paid", "approved", "active", "accepted", "delivered", "enrolled", "seated", "published", "resolved", "confirmed", "shipped", "won", "hired", "passed"],
  danger: ["cancelled", "canceled", "rejected", "failed", "lost", "refused", "declined", "error", "expired", "dropped", "withdrawn"],
  warning: ["overdue", "blocked", "on-hold", "hold", "pending", "waitlisted", "late", "paused", "stalled", "review", "at-risk"],
  info: ["new", "open", "draft", "planned", "requested", "submitted", "scheduled", "loading", "in-transit", "in-progress", "screening", "interview", "offer"],
};

/** The tone of a status value by its name: success, danger, warning or info for the words above, else neutral. */
export function toneOf(value: string): Tone {
  const v = value.trim().toLowerCase().replace(/[\s_]+/g, "-");
  for (const tone of ["danger", "warning", "success", "info"] as const) {
    if (WORDS[tone].some((w) => v === w || v.startsWith(`${w}-`) || v.endsWith(`-${w}`))) return tone;
  }
  return "neutral";
}

/** Each of a field's values with its tone: the spec's (on the field, or on the stateMachine for its state field), else by name. */
export function tonesFor(r: ModelResource, f: ModelField): Record<string, Tone> | undefined {
  if (!f.values) return undefined;
  const own = f.tones ?? (r.stateMachine?.field === f.name ? r.stateMachine.tones : undefined) ?? {};
  return Object.fromEntries(f.values.map((v) => [v, own[v] ?? toneOf(v)]));
}
