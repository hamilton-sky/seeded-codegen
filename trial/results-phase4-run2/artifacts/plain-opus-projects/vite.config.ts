import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { getThemeBootstrapScript } from "panel-frame-ui";

/** Puts panel-frame-ui's theme bootstrap script inline in index.html's <head>. */
function themeBootstrap(): Plugin {
  return {
    name: "theme-bootstrap",
    transformIndexHtml() {
      return [
        {
          tag: "script",
          children: getThemeBootstrapScript({ type: "localStorage", key: "panel-frame-theme" }),
          injectTo: "head-prepend",
        },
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
