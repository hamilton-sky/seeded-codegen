export type PaymentEvent = {
  event: 'claim.approved' | 'claim.paid';
  claimId: string;
  status: string;
  claimedTotal: number;
  occurredAt: string;
};

export interface Payments {
  notify(event: PaymentEvent): Promise<void>;
}

/** Posts events to PAYMENTS_URL when it is set; otherwise logs them. */
export function createPayments(env: Record<string, string | undefined>): Payments {
  const url = env.PAYMENTS_URL;
  return {
    async notify(event) {
      if (!url) {
        console.log(`[payments] ${JSON.stringify(event)}`);
        return;
      }
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(event),
        });
        if (!res.ok) console.error(`[payments] ${res.status} answering ${event.event} for ${event.claimId}`);
      } catch (err) {
        console.error(`[payments] could not reach the payments system for ${event.event}`, err);
      }
    },
  };
}
