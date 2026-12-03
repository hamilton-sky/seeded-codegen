// uiPackages(ui): the packages and scripts the UI itself needs, whatever backend hosts it: React, TanStack Query,
// Zustand, Vite and the kit's packages, and the `build` script. A host merges them into its app's package.json. Kept
// apart from render.ts so a backend's host can import it without importing the renderer.
import { KITS, uiOptions, type UiOptions } from "./kits";
import type { UiPackages } from "./host";

export function uiPackages(ui?: Partial<UiOptions>): UiPackages {
  const kit = KITS[uiOptions(ui).kit];
  return {
    dependencies: {
      ...kit.dependencies,
      // Server state (runtime/cache.ts, queries.tsx) and per-page UI state (runtime/store.ts), in every kit.
      "@tanstack/react-query": "5.108.4",
      react: "19.3.1",
      "react-dom": "19.3.1",
      zustand: "5.1.0",
    },
    devDependencies: {
      ...kit.devDependencies,
      "@types/react": "19.3.3",
      "@types/react-dom": "19.3.0",
      "@vitejs/plugin-react": "6.3.0",
      vite: "8.4.0",
    },
    scripts: { build: "vite build" },
  };
}
