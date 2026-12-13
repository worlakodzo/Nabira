import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["src/**/*.test.ts"],
    // integration tests talk to the local Amplify stack; run them with `npm run test:integration`
    exclude: ["src/**/*.int.test.ts", "node_modules/**"],
  },
});
