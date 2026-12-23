import { serve, type ServerType } from "@hono/node-server";
import { test as base, expect, type Page } from "@playwright/test";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/server/app.ts";
import { openDb } from "../src/server/db.ts";

const PHONE = { width: 390, height: 844 };
const PC = { width: 1440, height: 900 };
const NOON = "2026-01-15T17:00:00Z";
const TEN_PM = "2026-01-16T03:00:00Z";

// Every test gets its own server, empty in-memory database, and clock.
type World = { url: string; at: (time: string) => Promise<void> };
const test = base.extend<{ world: World }>({
  world: async ({ page }, use) => {
    let now = new Date(NOON);
    const db = openDb(":memory:");
    const app = createApp({ db, timeZone: "America/New_York", now: () => now });
    let server!: ServerType;
    await new Promise<void>((ready) => { server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, () => ready()); });
    const at = async (time: string) => { now = new Date(time); await page.clock.setFixedTime(now); };
    await at(NOON);
    await use({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, at });
    await page.close();
    if ("closeAllConnections" in server) server.closeAllConnections();
    await new Promise((done) => server.close(done));
    db.close();
  },
});

async function planToday(page: Page) {
  await page.getByRole("button", { name: "Robot arm" }).click();
  await page.getByLabel("First step you can finish").fill("Solder five practice joints");
  await page.getByLabel("Five-minute version").fill("Heat the iron");
  await page.getByRole("button", { name: "Set this step" }).click();
  await expect(page.getByRole("heading", { name: "Solder five practice joints" })).toBeVisible();
}
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test("phone: plan, start, record, then tomorrow is offered but not filled in", async ({ page, world }) => {
  await page.setViewportSize(PHONE);
  await page.goto(world.url);
  await page.screenshot({ path: "test-results/shots/phone-empty.png", fullPage: true });
  await planToday(page);
  await page.screenshot({ path: "test-results/shots/phone-ready.png" });
  await page.getByRole("button", { name: "Start 25 minutes" }).click();
  await expect(page.getByRole("timer")).toHaveText("25:00");
  await page.screenshot({ path: "test-results/shots/phone-timer.png" });
  await page.getByRole("button", { name: "Record what happened" }).click();
  await page.getByRole("radio", { name: "Done", exact: true }).check();
  await page.getByRole("radio", { name: "Yes", exact: true }).check();
  await page.getByLabel("What did you make or learn?").fill("Two cold joints. More heat on the pad.");
  await page.getByLabel("Smallest next step").fill("Redo the cold joints");
  await page.screenshot({ path: "test-results/shots/phone-checkin.png", fullPage: true });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Done today" })).toBeVisible();
  await expect(page.getByText("1 of 4 days this week")).toBeVisible();
  await page.screenshot({ path: "test-results/shots/phone-done.png" });
  await page.getByRole("button", { name: "Tomorrow's step" }).click();
  await expect(page.getByLabel("First step you can finish")).toHaveValue("");
  await page.getByRole("button", { name: "Use your last next step" }).click();
  await page.getByRole("button", { name: "Set this step" }).click();
  await page.getByRole("button", { name: "Tomorrow's step" }).click();
  await expect(page.getByText("Redo the cold joints")).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
});

test("phone: 10 p.m. after a missed day records it honestly and still allows five minutes", async ({ page, world }) => {
  await page.setViewportSize(PHONE);
  await page.goto(world.url);
  await planToday(page);
  await world.at(TEN_PM);
  await page.reload();
  await expect(page.getByRole("heading", { name: "There's still time for five minutes" })).toBeVisible();
  await page.screenshot({ path: "test-results/shots/phone-10pm.png" });
  await page.getByRole("button", { name: "Record what happened" }).click();
  await page.getByRole("radio", { name: "Didn't start", exact: true }).check();
  await expect(page.getByText("Did this come before scrolling?")).toHaveCount(0);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: /^Recorded/ })).toBeVisible();
  await page.getByRole("button", { name: "Start five minutes" }).click();
  await expect(page.getByRole("timer")).toHaveText("5:00");
});

test("phone: a save whose response is lost keeps the text and saves once", async ({ page, world }) => {
  await page.setViewportSize(PHONE);
  await page.goto(world.url);
  await planToday(page);
  await page.getByRole("button", { name: "Record what happened" }).click();
  await page.getByRole("radio", { name: "Partly", exact: true }).check();
  await page.getByRole("radio", { name: "No", exact: true }).check();
  await page.getByLabel("What did you make or learn?").fill("Got the iron hot");
  // The server receives and commits the check-in, but the phone never hears back.
  await page.route("**/api/check-ins", async (route) => { await route.fetch(); await route.abort(); }, { times: 1 });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Not saved yet.")).toBeVisible();
  await page.screenshot({ path: "test-results/shots/phone-unsaved.png", fullPage: true });
  await page.reload();
  await expect(page.getByLabel("What did you make or learn?")).toHaveValue("Got the iron hot");
  await page.getByRole("button", { name: "Save again" }).click();
  await expect(page.getByRole("heading", { name: "You made a start" })).toBeVisible();
  const state = await (await page.request.get(`${world.url}/api/state`)).json();
  expect(state.days[0].checkIns).toHaveLength(1);
});

test("phone: offline shows the last synced step", async ({ page, world, context }) => {
  await page.setViewportSize(PHONE);
  await page.goto(world.url);
  await planToday(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("Can't reach your PC.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Solder five practice joints" })).toBeVisible();
  await page.screenshot({ path: "test-results/shots/phone-offline.png" });
  await page.getByRole("button", { name: "Start 25 minutes" }).click();
  await expect(page.getByText("Do the step anyway")).toBeVisible();
});

test("PC: shows the detail and works from the keyboard", async ({ page, world }) => {
  await page.setViewportSize(PC);
  await page.goto(world.url);
  await page.screenshot({ path: "test-results/shots/pc-empty.png", fullPage: true });
  await planToday(page);
  await page.getByRole("button", { name: "Record what happened" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "What happened?" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await page.getByLabel("What did you make or learn?").fill("Two cold joints. More heat on the pad.");
  await page.getByLabel("Smallest next step").fill("Redo the cold joints");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "1 of 4 days" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Two cold joints" })).toBeVisible();
  await page.getByRole("button", { name: "Park Robot arm" }).click();
  await expect(page.getByText("Robot arm (parked)")).toBeVisible();
  await page.screenshot({ path: "test-results/shots/pc-done.png", fullPage: true });
  expect(await noSideScroll(page)).toBe(true);
});
