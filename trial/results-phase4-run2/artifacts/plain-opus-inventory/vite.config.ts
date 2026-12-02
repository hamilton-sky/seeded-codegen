import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { getThemeBootstrapScript } from "panel-frame-ui";

const themeScript = getThemeBootstrapScript({ type: "localStorage", key: "panel-frame-theme" });

export default defineConfig({
  root: "src/web",
  base: "/ui/",
  plugins: [
    react(),
    {
      name: "theme-bootstrap",
      transformIndexHtml() {
        return [{ tag: "script", children: themeScript, injectTo: "head-prepend" }];
      },
    },
  ],
  build: {
    outDir: "../../dist/web",
    emptyOutDir: true,
  },
});
