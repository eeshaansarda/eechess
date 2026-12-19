import { defineConfig } from "vitest/config";
import path from "path";

// Separate from vite.config.ts: unit tests need no React or Tailwind plugins.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  test: { include: ["src/**/*.test.ts"] },
});
