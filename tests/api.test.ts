import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/server/app.ts";
import { backup } from "../src/server/backup.ts";
import { openDb, type Db } from "../src/server/db.ts";
import type { State } from "../src/shared/types.ts";

const TODAY = "2026-01-15";
const TOMORROW = "2026-01-16";
let db: Db, clock: Date, app: ReturnType<typeof createApp>;
const projectId = randomUUID();

const send = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const res = await app.request(`http://localhost${path}`, {
    method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as State & { error: string } };
};
const plan = (over = {}) => ({ id: randomUUID(), projectId, step: "Solder five practice joints", minutes: 25, tinyStep: "Heat the iron", baseVersion: 0, ...over });
const checkIn = (planId: string, over = {}) => ({ id: randomUUID(), planId, result: "done", beforeScroll: true, note: "Two cold joints", nextStep: "Redo them", ...over });

beforeEach(async () => {
  db = openDb(":memory:");
  clock = new Date("2026-01-15T17:00:00Z");
  app = createApp({ db, timeZone: "America/New_York", now: () => clock });
  await send("POST", "/api/projects", { id: projectId, name: "Robot arm" });
});

describe("check-ins", () => {
  it("saves once when the phone retries after losing the response", async () => {
    const p = plan(); await send("PUT", `/api/plans/${TODAY}`, p);
    const c = checkIn(p.id);
    expect((await send("POST", "/api/check-ins", c)).status).toBe(200);
    const retry = await send("POST", "/api/check-ins", c);
    expect(retry.status).toBe(200);
    expect(retry.body.days[0]!.checkIns).toHaveLength(1);
  });
  it("refuses to reuse an id for different text", async () => {
    const p = plan(); await send("PUT", `/api/plans/${TODAY}`, p);
    const c = checkIn(p.id); await send("POST", "/api/check-ins", c);
    expect((await send("POST", "/api/check-ins", { ...c, note: "changed" })).status).toBe(409);
  });
  it("keeps a missed result in history after a five-minute recovery", async () => {
    const p = plan(); await send("PUT", `/api/plans/${TODAY}`, p);
    await send("POST", "/api/check-ins", checkIn(p.id, { result: "not_started", beforeScroll: null }));
    await send("POST", "/api/sessions", { id: randomUUID(), planId: p.id, kind: "tiny" });
    const { body } = await send("POST", "/api/check-ins", checkIn(p.id, { beforeScroll: false }));
    expect(body.days[0]!.checkIns.map((c) => c.result)).toEqual(["not_started", "done"]);
    expect(body.days[0]!.sessions[0]!.closedAt).not.toBeNull();
  });
  it("rejects a future day and a contradictory answer", async () => {
    const p = plan(); await send("PUT", `/api/plans/${TOMORROW}`, p);
    expect((await send("POST", "/api/check-ins", checkIn(p.id))).status).toBe(422);
    expect((await send("POST", "/api/check-ins", checkIn(p.id, { beforeScroll: null }))).status).toBe(422);
  });
});

describe("plans", () => {
  it("never rolls an unfinished plan into the next day", async () => {
    await send("PUT", `/api/plans/${TODAY}`, plan());
    clock = new Date("2026-01-16T17:00:00Z");
    const { body } = await send("GET", "/api/state");
    expect(body.days).toHaveLength(1);
    expect(body.days[0]!.plan.day).toBe(TODAY);
    expect(body.days[0]!.checkIns).toEqual([]);
  });
  it("catches an edit made from an out-of-date screen", async () => {
    const p = plan(); await send("PUT", `/api/plans/${TODAY}`, p);
    expect((await send("PUT", `/api/plans/${TODAY}`, { ...p, step: "From the PC", baseVersion: 1 })).status).toBe(200);
    const stale = await send("PUT", `/api/plans/${TODAY}`, { ...p, step: "From the phone", baseVersion: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toContain("From the PC");
  });
  it("won't rewrite a plan once it was started, and only plans today or tomorrow", async () => {
    const p = plan(); await send("PUT", `/api/plans/${TODAY}`, p);
    await send("POST", "/api/sessions", { id: randomUUID(), planId: p.id, kind: "full" });
    expect((await send("PUT", `/api/plans/${TODAY}`, { ...p, step: "Easier", baseVersion: 1 })).status).toBe(422);
    expect((await send("PUT", "/api/plans/2026-01-20", plan())).status).toBe(422);
  });
  it("opens one session when Start is pressed on two devices", async () => {
    const p = plan(); await send("PUT", `/api/plans/${TODAY}`, p);
    await send("POST", "/api/sessions", { id: randomUUID(), planId: p.id, kind: "full" });
    const { body } = await send("POST", "/api/sessions", { id: randomUUID(), planId: p.id, kind: "full" });
    expect(body.days[0]!.sessions).toHaveLength(1);
  });
});

describe("trust", () => {
  it("refuses unknown hosts and writes from other sites", async () => {
    expect((await app.request("http://evil.example/api/state")).status).toBe(403);
    expect((await send("POST", "/api/projects", { id: randomUUID(), name: "x" }, { origin: "https://evil.example" })).status).toBe(403);
  });
  it("makes a backup that opens with the same data", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pos-"));
    try {
      const file = await backup(db, join(dir, "live.db"));
      const copy = openDb(file);
      expect(copy.prepare("SELECT name FROM projects").all()).toEqual([{ name: "Robot arm" }]);
      copy.close();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
