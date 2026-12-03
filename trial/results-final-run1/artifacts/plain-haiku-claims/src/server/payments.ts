export type PaymentEvent = {
  type: "claim.approved" | "claim.paid";
  claimId: string;
  policyId: string;
  claimedTotal: number;
};

/**
 * Tells the payments system about an approved or paid claim. The event is always logged;
 * it is also POSTed to PAYMENTS_URL when that is set. Never throws.
 */
export async function notifyPayments(event: PaymentEvent): Promise<void> {
  console.log(`[payments] ${JSON.stringify(event)}`);
  const url = process.env.PAYMENTS_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(event),
    });
  } catch (err) {
    console.error("[payments] could not reach the payments system", err);
  }
}
