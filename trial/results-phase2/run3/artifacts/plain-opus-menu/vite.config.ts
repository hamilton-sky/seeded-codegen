import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  root: "src/web",
  base: "/ui/",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "../../dist/web",
    emptyOutDir: true,
  },
  server: {
    proxy: {
      "/ingredients": "http://127.0.0.1:3000",
      "/dishes": "http://127.0.0.1:3000",
      "/dish-lines": "http://127.0.0.1:3000",
    },
  },
});
