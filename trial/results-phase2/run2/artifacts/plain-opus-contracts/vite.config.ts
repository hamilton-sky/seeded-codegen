import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { getThemeBootstrapScript } from "panel-frame-ui";
import { paletteBootstrapScript } from "./src/web/palette.ts";

function themeBootstrap(): Plugin {
  return {
    name: "theme-bootstrap",
    transformIndexHtml() {
      return [
        {
          tag: "script",
          children: getThemeBootstrapScript({ type: "localStorage", key: "panel-frame-theme" }, { initialTheme: "light" }),
          injectTo: "head-prepend",
        },
        { tag: "script", children: paletteBootstrapScript(), injectTo: "head" },
      ];
    },
  };
}

export default defineConfig({
  root: "src/web",
  base: "/ui/",
  plugins: [react(), themeBootstrap()],
  build: { outDir: "../../dist/web", emptyOutDir: true },
});
