import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const ENV_PREFIX = ["VITE_", "NEXT_PUBLIC_"];

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, rootDir, ENV_PREFIX);

  return {
    base: env.VITE_BASE_PATH || "/",
    envPrefix: ENV_PREFIX,
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(rootDir, "src"),
      },
    },
  };
});
