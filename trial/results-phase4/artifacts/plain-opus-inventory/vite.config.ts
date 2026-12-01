import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { getThemeBootstrapScript } from "panel-frame-ui";
import { themePersistence } from "./src/web/theme.ts";

/** Puts panel-frame-ui's theme bootstrap script inline in index.html's head, so the stored theme applies before the first paint. */
function themeBootstrap(): Plugin {
  return {
    name: "theme-bootstrap",
    transformIndexHtml(html) {
      return html.replace(
        "<!-- theme-bootstrap -->",
        `<script>${getThemeBootstrapScript(themePersistence)}</script>`,
      );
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
