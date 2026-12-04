// The finish gate as the CLI (`codegen gate`) and the trial runner call it: finishGate(appDir, opts) never throws; it
// resolves to {ok, exit?, lines?, report?}. ok is true when nothing failed; otherwise exit is 6 (failures, report set) or
// 2 (the gate could not run, lines says why).
import { runGate, type GateOptions } from "./gate";
import { reportLines, type FinishReport } from "./report";
import { GateSetupError } from "./run-workflows";
import { AppStartError } from "./start-app";

export type { Failure, FailureKind, FailureOwner, FinishReport } from "./report";
export { countByOwner, reportLines, specOwned } from "./report";
export { agentMessage, type AgentMessage } from "./feedback";
export type { GateOptions } from "./gate";

export interface FinishResult {
  ok: boolean;
  exit?: 2 | 6;
  lines?: string[];
  report?: FinishReport;
}

export async function finishGate(appDir: string, opts: GateOptions = {}): Promise<FinishResult> {
  try {
    const report = await runGate(appDir, opts);
    const lines = reportLines(report);
    return report.ok ? { ok: true, lines, report } : { ok: false, exit: 6, lines, report };
  } catch (e) {
    if (e instanceof GateSetupError || e instanceof AppStartError) return { ok: false, exit: 2, lines: [`finish gate could not run: ${e.message}`] };
    throw e;
  }
}
