import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  fullyParallel: true, // each test has its own server and database
  workers: 3,
  expect: { timeout: 5_000 },
  use: { actionTimeout: 5_000, channel: "msedge", timezoneId: "America/New_York", screenshot: "only-on-failure" },
});
