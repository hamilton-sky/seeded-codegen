import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { getPaletteBootstrapScript, getThemeBootstrapScript } from "panel-frame-ui";
import { paletteOptions, themePersistence } from "./src/web/theme-options.ts";

/** Puts the theme and palette bootstrap scripts inline in <head>, so the stored theme applies before first paint. */
function themeBootstrap(): Plugin {
  return {
    name: "theme-bootstrap",
    transformIndexHtml() {
      return [
        { tag: "script", children: getThemeBootstrapScript(themePersistence), injectTo: "head-prepend" },
        { tag: "script", children: getPaletteBootstrapScript(paletteOptions), injectTo: "head" },
      ];
    },
  };
}

export default defineConfig({
  root: "src/web",
  base: "/ui/",
  plugins: [react(), themeBootstrap()],
  build: {
    outDir: "../../dist/web",
    emptyOutDir: true,
  },
});
