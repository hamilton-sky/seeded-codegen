/**
 * Tells the HR system about applications and hires. When HR_WEBHOOK_URL is set, each event is
 * POSTed there as JSON (fire and forget: a slow or failing HR system never blocks hiring).
 * Every event is also kept in `hrEvents` and logged.
 */
export type HrEvent = {
  type: "application.created" | "application.hired";
  at: string;
  data: Record<string, unknown>;
};

export const hrEvents: HrEvent[] = [];

export function notifyHr(type: HrEvent["type"], data: Record<string, unknown>): void {
  const event: HrEvent = { type, at: new Date().toISOString(), data };
  hrEvents.push(event);
  if (hrEvents.length > 1000) hrEvents.shift();
  const url = process.env.HR_WEBHOOK_URL;
  if (!url) {
    if (process.env.NODE_ENV !== "test") console.log(`[hr] ${type} ${JSON.stringify(data)}`);
    return;
  }
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(event),
    signal: AbortSignal.timeout(5000),
  }).catch((err: unknown) => {
    console.error(`[hr] could not deliver ${type}:`, err);
  });
}
