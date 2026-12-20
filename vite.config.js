import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const port = Number(env.VITE_PORT || 5173);
  const allowedHosts = (env.VITE_ALLOWED_HOSTS || "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  let apiOrigin = "";
  if (mode === "mobile") {
    const url = new URL(env.VITE_MOBILE_API_ORIGIN || "https://boardly.proclivis.in");
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      throw new Error("VITE_MOBILE_API_ORIGIN must be an HTTPS origin, without a path or credentials.");
    }
    apiOrigin = url.origin;
  }

  return {
    plugins: [react()],
    define: { __BOARDLY_API_ORIGIN__: JSON.stringify(apiOrigin) },
    server: {
      host: "0.0.0.0",
      port,
      strictPort: true,
      allowedHosts,
      proxy: {
        "/api": {
          target: env.VITE_API_PROXY_TARGET || "http://localhost:3001",
          changeOrigin: true,
        },
      },
    },
    preview: { host: "0.0.0.0", port },
  };
});
