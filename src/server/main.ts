import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { backup } from "./backup.ts";
import { dbFile, port, timeZone } from "./config.ts";
import { openDb } from "./db.ts";

const db = openDb(dbFile);
const allowedHosts = (process.env.PERSONAL_OS_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
const app = createApp({ db, timeZone, allowedHosts });

const runBackup = () => backup(db, dbFile).catch((e: Error) => console.error("Backup failed:", e.message));
await runBackup();
setInterval(runBackup, 6 * 60 * 60 * 1000).unref();

// 127.0.0.1 only: nothing on your Wi-Fi can reach this. Tailscale forwards to it privately.
const server = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, () => console.log(`Personal OS: http://localhost:${port}`));
server.on("error", (e: Error) => { console.error("Could not start:", e.message); process.exit(1); });
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => { db.close(); process.exit(0); });
