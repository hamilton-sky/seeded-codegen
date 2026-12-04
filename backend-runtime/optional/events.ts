// Webhooks: events are queued in the transaction of the write they report (so a write that is undone sends nothing,
// and one that commits is never lost) and delivered later, in the background, with retries. Copied as is into a
// generated app (src/server/events.ts) only when the spec declares webhooks; ./webhooks.ts is generated from the spec.
import { createHmac } from "node:crypto";
import { randomUUID } from "node:crypto";
import { and, asc, eq, lte } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { codegenWebhookOutbox as outbox } from "../db/webhook-outbox-schema.ts";
import type { Tx } from "./hooks.ts";
import { WEBHOOKS } from "./webhooks.ts";

/** Attempts before a delivery is given up as failed. */
export const MAX_ATTEMPTS = 8;

/** The wait before attempt `n + 1` after `n` failed ones: 2^n seconds, at most an hour. */
export const backoffMs = (attempts: number): number => Math.min(2 ** attempts * 1000, 3_600_000);

/**
 * Queues `event` ("<Resource>.<event>") about `row` for every webhook that listens to it, through the write's
 * transaction. The body is fixed now: { id, event, webhook, resource, row, at }, with `workspaceId` when the row
 * belongs to a workspace.
 */
export async function enqueue(tx: Tx, event: string, resource: string, row: unknown): Promise<void> {
  const at = new Date().toISOString();
  const workspaceId = (row as { workspaceId?: unknown } | null)?.workspaceId;
  for (const w of WEBHOOKS) {
    if (!w.events.includes(event)) continue;
    const id = randomUUID();
    await tx.insert(outbox).values({ id, webhook: w.name, event, payload: JSON.stringify({ id, event, webhook: w.name, resource, row, at, ...(typeof workspaceId === "string" ? { workspaceId } : {}) }) });
  }
}

/** The body's signature with WEBHOOK_SECRET, as sent in x-webhook-signature: `sha256=<hex HMAC>`. */
export const sign = (body: string, secret: string): string => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

export type DeliverOptions = {
  /** The time to deliver as of (tests pass one). */
  now?: Date;
  /** How many due deliveries one call sends at most. */
  limit?: number;
  /** How long to wait for a receiver, per delivery. */
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
};

/**
 * Sends every due pending delivery, oldest first: POST to the URL in the webhook's environment variable, with
 * x-webhook-id, x-webhook-event and, when WEBHOOK_SECRET is set, x-webhook-signature. A 2xx answer marks it delivered.
 * Anything else (another status, a redirect, a timeout, no URL set) counts an attempt and waits backoffMs; after
 * MAX_ATTEMPTS it is failed. Answers how many were delivered and how many attempts failed.
 */
export async function deliverWebhooks(db: Db, options: DeliverOptions = {}): Promise<{ delivered: number; failed: number }> {
  const now = options.now ?? new Date();
  const env = options.env ?? process.env;
  const due = await db
    .select()
    .from(outbox)
    .where(and(eq(outbox.status, "pending"), lte(outbox.nextAttemptAt, now)))
    .orderBy(asc(outbox.createdAt), asc(outbox.id))
    .limit(options.limit ?? 50);
  let delivered = 0;
  let failed = 0;
  for (const d of due) {
    const hook = WEBHOOKS.find((w) => w.name === d.webhook);
    const url = hook ? env[hook.urlEnv] : undefined;
    let error: string | null = null;
    if (!hook) error = `no webhook named ${d.webhook} any more`;
    else if (!url) error = `${hook.urlEnv} is not set`;
    else {
      const headers: Record<string, string> = { "content-type": "application/json", "x-webhook-id": d.id, "x-webhook-event": d.event };
      const secret = env.WEBHOOK_SECRET;
      if (secret) headers["x-webhook-signature"] = sign(d.payload, secret);
      try {
        const res = await fetch(url, { method: "POST", headers, body: d.payload, redirect: "manual", signal: AbortSignal.timeout(options.timeoutMs ?? 10_000) });
        await res.body?.cancel();
        if (res.status < 200 || res.status > 299) error = `the receiver answered ${res.status}`;
      } catch (e) {
        error = `could not reach the receiver: ${(e as Error).message}`;
      }
    }
    if (error === null) {
      await db.update(outbox).set({ status: "delivered", attempts: d.attempts + 1, deliveredAt: now, lastError: null }).where(eq(outbox.id, d.id));
      delivered++;
    } else {
      const attempts = d.attempts + 1;
      await db
        .update(outbox)
        .set({ attempts, lastError: error, status: attempts >= MAX_ATTEMPTS ? "failed" : "pending", nextAttemptAt: new Date(now.getTime() + backoffMs(attempts)) })
        .where(eq(outbox.id, d.id));
      failed++;
    }
  }
  return { delivered, failed };
}
