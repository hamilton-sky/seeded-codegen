// The backend target registry: the CLI's --backend choices and usage line, the layout check's and regeneration's
// rules all come from TARGETS. Adding a backend is its folder (src/backend/<lang>/ with a target.ts) and one line here.
import { PYTHON_TARGET } from "./python/target";
import type { BackendTarget } from "./target";
import { TYPESCRIPT_TARGET } from "./typescript-target";

export { PYTHON_TARGET, TYPESCRIPT_TARGET };

export const TARGETS: readonly BackendTarget[] = [TYPESCRIPT_TARGET, PYTHON_TARGET];

/** The target a build uses when --backend is not given. */
export const DEFAULT_TARGET: BackendTarget = TYPESCRIPT_TARGET;

/** The registered target with this --backend id, if any. */
export function targetById(id: string, targets: readonly BackendTarget[] = TARGETS): BackendTarget | undefined {
  return targets.find((t) => t.id === id);
}
