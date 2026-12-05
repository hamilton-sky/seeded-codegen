import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { getThemeBootstrapScript } from "panel-frame-ui";

/** Puts panel-frame-ui's theme bootstrap inline in <head>, so the stored theme applies before first paint. */
function themeBootstrap(): Plugin {
  const script = getThemeBootstrapScript(
    { type: "localStorage", key: "panel-frame-theme" },
    { initialTheme: "dark" },
  );
  return {
    name: "theme-bootstrap",
    transformIndexHtml(html) {
      return html.replace("<!--theme-bootstrap-->", `<script>${script}</script>`);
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
    chunkSizeWarningLimit: 1000,
  },
});
