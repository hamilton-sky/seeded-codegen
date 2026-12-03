export type HrEvent =
  | { type: "application.created"; applicationId: string; openingId: string; candidateId: string; at: string }
  | { type: "candidate.hired"; applicationId: string; openingId: string; candidateId: string; at: string };

export type HrNotifier = (event: HrEvent) => void;

/**
 * Tells the HR system about an event. When HR_WEBHOOK_URL is set the event is POSTed there as JSON;
 * otherwise it is logged. Never blocks or fails the request that caused it.
 */
export function createHrNotifier(url = process.env.HR_WEBHOOK_URL): HrNotifier {
  return (event) => {
    if (!url) {
      console.log(`[hr] ${JSON.stringify(event)}`);
      return;
    }
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(5000),
    }).catch((err: unknown) => {
      console.error(`[hr] could not deliver ${event.type}:`, err instanceof Error ? err.message : err);
    });
  };
}
