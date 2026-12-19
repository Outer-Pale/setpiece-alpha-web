import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { CSP } from "./csp.ts";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };
// The session helper; the dev server forwards /auth and /api to it.
const helper = process.env.HELPER_URL ?? "http://localhost:4000";
const toHelper = {
  target: helper,
  changeOrigin: true,
  // The helper checks Origin on state-changing calls, so present its own.
  headers: { origin: new URL(helper).origin },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  define: {
    // Build stamp (AF-07). COMMIT comes from the environment: the Docker build has no .git.
    __BUILD_VERSION__: JSON.stringify(version),
    __BUILD_COMMIT__: JSON.stringify(process.env.COMMIT ?? "dev"),
  },
  server: { proxy: { "/auth": toHelper, "/api": toHelper } },
  preview: { headers: { "Content-Security-Policy": CSP } },
  test: { include: ["test/**/*.test.{ts,tsx}"] },
});
