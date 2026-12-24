import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Two pages: / is the website, /app/ is the app. The Zama SDK encrypts in a Web
// Worker (WASM), so a Content-Security-Policy would need worker-src 'self' blob:.
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const buildId = (env.VITE_BUILD_ID || env.VERCEL_GIT_COMMIT_SHA || env.GITHUB_SHA || "local").slice(0, 12);

export default defineConfig({
  plugins: [react()],
  define: { __BUILD_ID__: JSON.stringify(buildId) },
  build: { rollupOptions: { input: { site: "index.html", app: "app/index.html" } } },
});
