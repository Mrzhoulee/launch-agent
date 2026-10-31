import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    env: {
      DATABASE_URL: ":memory:",
      DEMO_MODE: "true",
      ANTHROPIC_API_KEY: "",
      ENCRYPTION_KEY: "0".repeat(64),
    },
  },
});
