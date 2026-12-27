import { defineConfig } from "vitest/config";
export default defineConfig({
  test: { include: ["packages/**/*.test.mts", "tests/**/*.test.mts"] },
});
