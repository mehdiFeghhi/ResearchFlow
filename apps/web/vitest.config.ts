import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Match the Next.js automatic JSX runtime so server components can be
  // rendered in tests without a module-level React import.
  esbuild: { jsx: "automatic" },
  resolve: {
    // Mirrors tsconfig's paths so tests can import modules that rely on "@/lib/*"
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) }
  },
  test: {
    environment: "node",
    include: [
      "app/**/*.test.{ts,tsx}",
      "lib/**/*.test.{ts,tsx}",
      "components/**/*.test.{ts,tsx}"
    ]
  }
});
