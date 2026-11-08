import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "tests/acceptance/p03/backup.test.ts",
      "tests/acceptance/p03/crypto.test.ts",
    ],
  },
});
