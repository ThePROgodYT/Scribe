import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
  test: {
    environment: "jsdom", include: ["tests/**/*.test.{ts,tsx}"], setupFiles: ["tests/setup.ts"],
    // One jsdom worker costs several hundred MB and a second of start-up. By default vitest starts about one per logical core (18 here, on 16 GB with
    // other programs open), the machine swaps, and tests that wait on real time (waitFor's 1 s, the 5 s test limit) fail at random in different files.
    // Capping the workers removes the contention; no timeout is raised. `--maxWorkers=N` on the command line still overrides it.
    maxWorkers: 6,
  },
})
