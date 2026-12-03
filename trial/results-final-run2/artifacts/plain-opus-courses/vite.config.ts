import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
// The bootstrap helper only, so the config does not load React or the components.
// @ts-expect-error: plain ESM file from the package's dist folder
import { getThemeBootstrapScript } from "./node_modules/panel-frame-ui/dist/theme-bootstrap.js";

function themeBootstrap(): Plugin {
  return {
    name: "theme-bootstrap",
    transformIndexHtml(html: string) {
      const script = (getThemeBootstrapScript as (p: object) => string)({
        type: "localStorage",
        key: "panel-frame-theme",
      });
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
  },
});
