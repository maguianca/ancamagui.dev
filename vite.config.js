import { defineConfig } from "vite";
import { resolve } from "node:path";

const page = (p) => resolve(import.meta.dirname, p);

export default defineConfig({
  server: { port: 5173 },
  build: {
    rollupOptions: {
      input: {
        home: page("index.html"),
        projects: page("projects/index.html"),
        research: page("research/index.html"),
        about: page("about/index.html"),
        contact: page("contact/index.html"),
      },
    },
  },
});
