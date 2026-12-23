import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import type { z } from "zod";
import { NewCheckIn, NewProject, ProjectChange, SavePlan, StartSession } from "../shared/types.ts";
import type { Db } from "./db.ts";
import { createStore, RuleError } from "./store.ts";

type Options = { db: Db; timeZone: string; now?: () => Date; allowedHosts?: string[] };

export function createApp({ db, timeZone, now = () => new Date(), allowedHosts = [] }: Options) {
  const store = createStore(db, timeZone, now);
  const hosts = new Set(["localhost", "127.0.0.1", ...allowedHosts]);
  const app = new Hono();

  app.use(secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'self'"], objectSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"] },
    strictTransportSecurity: false,
  }));

  // There is no login: reaching the app is the permission. These two checks stop other
  // websites, open in the same browser, from reading or writing through it.
  app.use(async (c, next) => {
    const url = new URL(c.req.url);
    if (!hosts.has(url.hostname)) return c.json({ error: "This address isn't allowed. Add it to PERSONAL_OS_HOSTS." }, 403);
    const origin = c.req.header("origin");
    if (c.req.method !== "GET" && origin && new URL(origin).host !== url.host) return c.json({ error: "Request came from another site." }, 403);
    await next();
  });
  app.use("/api/*", bodyLimit({ maxSize: 32 * 1024 }));
  app.use("/api/*", async (c, next) => { await next(); c.header("Cache-Control", "no-store"); });

  async function read<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
    if (!c.req.header("content-type")?.startsWith("application/json")) throw new RuleError(422, "Expected JSON.");
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new RuleError(422, parsed.error.issues[0]?.message ?? "Something in that form isn't valid.");
    return parsed.data;
  }

  // Every write answers with the full, fresh state, so the screen never guesses.
  app.get("/api/health", (c) => c.json({ app: "personal-os" }));
  app.get("/api/state", (c) => c.json(store.state()));
  app.post("/api/projects", async (c) => { store.addProject(await read(c, NewProject)); return c.json(store.state()); });
  app.patch("/api/projects/:id", async (c) => { store.changeProject(c.req.param("id"), await read(c, ProjectChange)); return c.json(store.state()); });
  app.put("/api/plans/:day", async (c) => { store.savePlan(c.req.param("day"), await read(c, SavePlan)); return c.json(store.state()); });
  app.post("/api/sessions", async (c) => { store.startSession(await read(c, StartSession)); return c.json(store.state()); });
  app.post("/api/check-ins", async (c) => { store.addCheckIn(await read(c, NewCheckIn)); return c.json(store.state()); });
  app.get("/api/export", (c) => {
    c.header("Content-Disposition", `attachment; filename="personal-os-${now().toISOString().slice(0, 10)}.json"`);
    return c.json(store.state(-1)); // SQLite reads LIMIT -1 as "everything"
  });
  app.all("/api/*", (c) => c.json({ error: "Not found." }, 404));

  app.use("/*", async (c, next) => {
    await next();
    c.header("Cache-Control", c.req.path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
  });
  app.use("/*", serveStatic({ root: "./dist" }));

  app.onError((err, c) => {
    if (err instanceof RuleError) return c.json({ error: err.message }, err.status);
    console.error(`${c.req.method} ${c.req.path} failed:`, err.message); // never the request body
    return c.json({ error: "Personal OS hit an error and did not save that." }, 500);
  });
  return app;
}
