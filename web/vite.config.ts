import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The bridge backend runs on :8790. To avoid CORS in development the dev server
// proxies the `/bridge` path prefix to it; the app calls the bridge through this
// proxy path by default (see idkit-config.ts `bridgeBaseUrl`). Set VITE_BRIDGE_URL
// to a full origin to bypass the proxy and call the bridge directly.
const BRIDGE_TARGET = process.env.VITE_BRIDGE_PROXY_TARGET ?? "http://localhost:8790";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/bridge": {
        target: BRIDGE_TARGET,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/bridge/, ""),
      },
    },
  },
});
