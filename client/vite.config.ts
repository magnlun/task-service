import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// Proxy to the Django server, so no CORS setup is needed in development
export default defineConfig({
  plugins: [tailwindcss()],
  server: {
    proxy: {
      "/api": "http://localhost:8000",
      "/ws": { target: "ws://localhost:8000", ws: true },
    },
  },
  build: {
    sourcemap: true,
  },
});
