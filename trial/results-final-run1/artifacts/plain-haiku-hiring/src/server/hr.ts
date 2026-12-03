// Tells the HR system about applications and hires. Posts JSON to HR_WEBHOOK_URL when it is set;
// either way the event is logged. Delivery failures are logged and never fail the request.
export interface HrEvent {
  event: "application.created" | "application.hired";
  applicationId: string;
  openingId: string;
  candidateId: string;
  at: string;
}

export type Notifier = (event: HrEvent) => void;

export function createNotifier(url: string | undefined): Notifier {
  return (event) => {
    console.log(`[hr] ${event.event} ${event.applicationId}`);
    if (!url) return;
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(event),
    }).catch((error: unknown) => {
      console.error("[hr] webhook failed", error);
    });
  };
}
