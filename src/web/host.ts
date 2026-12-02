// How a backend hosts the UI (solid-refactor spec.md § Story 5). The web layer renders the UI's own files from the
// model and the UI options (render.ts renderUi) and declares, here, what it needs from a backend; each backend target
// provides a WebHost (dependency inversion: src/web/ defines the contract, src/backend/ implements it).
import type { ApiModel } from "../model/api-model";

/** The UI's own package needs, which a host merges into its app's package.json (packages.ts uiPackages). */
export type UiPackages = {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  scripts: Record<string, string>;
};

export interface WebHost {
  /**
   * The files the host adds to, or replaces in, its backend's files for a --ui app: how the app serves the UI, builds
   * it and tests that. `ui.files` are renderUi's files (the host reads them, never changes them); `ui.name` is the
   * --ui name.
   */
  compose(model: ApiModel, ui: { name: string; files: ReadonlyMap<string, string>; packages: UiPackages }): Map<string, string>;
}
