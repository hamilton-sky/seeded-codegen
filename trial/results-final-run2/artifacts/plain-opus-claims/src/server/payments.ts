import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { paymentNotices } from "../db/schema.ts";
import type { Claim } from "../shared/claims.ts";

export type PaymentEvent = { type: "claim.approved" | "claim.paid"; claim: Claim };
export type PaymentsNotifier = (event: PaymentEvent) => Promise<void>;

/**
 * Tells the payments system that a claim was approved or paid.
 * Every notice is kept in the payment_notices outbox; when PAYMENTS_WEBHOOK_URL is set it is
 * also POSTed there as JSON (fire and forget, failures are logged).
 */
export function createPaymentsNotifier(db: Db, webhookUrl?: string): PaymentsNotifier {
  return async (event) => {
    const payload = JSON.stringify({ event: event.type, at: new Date().toISOString(), claim: event.claim });
    await db.insert(paymentNotices).values({
      id: randomUUID(),
      claimId: event.claim.id,
      event: event.type,
      amount: event.claim.claimedTotal,
      payload,
    });
    if (webhookUrl) {
      fetch(webhookUrl, { method: "POST", headers: { "content-type": "application/json" }, body: payload })
        .then((res) => {
          if (!res.ok) console.warn(`Payments system answered ${res.status} for ${event.type} ${event.claim.id}`);
        })
        .catch((err: unknown) => console.error("Payments system unreachable:", err));
    }
  };
}
