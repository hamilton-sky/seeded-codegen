import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { getThemeBootstrapScript } from "panel-frame-ui";

/** Puts the theme bootstrap inline in <head>, so the stored theme applies before first paint. */
function themeBootstrap(): Plugin {
  const script = getThemeBootstrapScript({ type: "localStorage", key: "panel-frame-theme" });
  return {
    name: "theme-bootstrap",
    transformIndexHtml: {
      order: "pre",
      handler: (html) => html.replace("<!-- theme-bootstrap -->", `<script>${script}</script>`),
    },
  };
}

export default defineConfig({
  root: fileURLToPath(new URL("./src/web", import.meta.url)),
  base: "/ui/",
  plugins: [react(), themeBootstrap()],
  build: {
    outDir: fileURLToPath(new URL("./dist/web", import.meta.url)),
    emptyOutDir: true,
  },
});
