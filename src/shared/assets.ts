// The repo-root asset folders the renderers copy from (backend-runtime/, python-runtime/, web-runtime/, web-ui/,
// vendor/, src/web/stepper-site/). They sit beside dist/ and src/; this file is compiled to dist/shared/, two levels
// below the root, so the path math is done once, here.
import { join } from "node:path";

const REPO_ROOT = join(__dirname, "..", "..");

/** A path under the repo root: `repoAsset("web-runtime")`, `repoAsset("vendor", "panel-frame-ui", name)`. */
export const repoAsset = (...parts: string[]): string => join(REPO_ROOT, ...parts);
