export type PaymentEvent = {
  event: "claim.approved" | "claim.paid";
  claimId: string;
  policyId: string;
  claimantId: string;
  claimedTotal: number;
  at: string;
};

export type PaymentsNotifier = (event: PaymentEvent) => void;

/**
 * Tells the payments system about approved and paid claims. When PAYMENTS_WEBHOOK_URL is set the
 * event is POSTed there as JSON; it is always logged. A failure to deliver never fails the request.
 */
export function createPaymentsNotifier(url = process.env.PAYMENTS_WEBHOOK_URL): PaymentsNotifier {
  return (event) => {
    console.log(`[payments] ${event.event} claim=${event.claimId} total=${event.claimedTotal}`);
    if (!url) return;
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(5000),
    }).catch((err: unknown) => {
      console.error(`[payments] could not notify ${url}:`, err instanceof Error ? err.message : err);
    });
  };
}
