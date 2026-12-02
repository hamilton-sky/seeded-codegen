// The vendored panel-frame-ui tarball (vendor/panel-frame-ui/, rebuilt by its pack.mjs from commit 2bf131c): its
// name, its pinned sha256, and the check the CLI runs before it copies it into an app.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const PFU_TARBALL_NAME = "panel-frame-ui-0.2.5-2bf131c.tgz";

/** sha256 of the tarball `node vendor/panel-frame-ui/pack.mjs` builds; `pack.mjs --check` compares with it. */
export const PFU_SHA256 = "f982400a02e0a75e8df61c3de4705f4f82aa0685fc8f32105a483c101e90212c";

/** The repo's tarball: vendor/panel-frame-ui/ beside dist/ and src/. */
export const REPO_PFU_TARBALL = join(__dirname, "..", "..", "vendor", "panel-frame-ui", PFU_TARBALL_NAME);

/**
 * Reads the tarball at `path` (the env var PFU_TARBALL when set, else the repo's) and returns its bytes, or a
 * message when it cannot be read or its sha256 is not the pinned one.
 */
export function readPfuTarball(path: string): { bytes: Buffer } | { error: string } {
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (e) {
    return { error: `The panel-frame-ui tarball ${path} cannot be read: ${(e as Error).message}` };
  }
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== PFU_SHA256) return { error: `The panel-frame-ui tarball ${path} has sha256 ${actual}; expected ${PFU_SHA256}.` };
  return { bytes };
}
