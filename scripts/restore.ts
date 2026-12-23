import Database from "better-sqlite3";
import { copyFileSync, existsSync, rmSync } from "node:fs";
import { backup } from "../src/server/backup.ts";
import { dbFile, port } from "../src/server/config.ts";
import { openDb } from "../src/server/db.ts";

const stop = (message: string): never => { console.error(message); process.exit(1); };
const source = process.argv[2] ?? stop("Usage: npm run restore -- data/backups/2026-01-31.db");
if (!existsSync(source)) stop(`No file at ${source}`);
if (await fetch(`http://127.0.0.1:${port}/api/health`).then(() => true, () => false)) stop("Stop Personal OS first, then restore.");

const check = new Database(source, { readonly: true });
if (check.pragma("integrity_check", { simple: true }) !== "ok") stop("That backup is damaged. Nothing was changed.");
const tables = check.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name IN ('plans','check_ins')").get() as { n: number };
if (tables.n !== 2) stop("That file isn't a Personal OS backup. Nothing was changed.");
check.close();

if (existsSync(dbFile)) {
  const current = openDb(dbFile);
  console.log("Current data kept at", await backup(current, dbFile, `before-restore-${Date.now()}`));
  current.close();
}
for (const suffix of ["-wal", "-shm"]) rmSync(dbFile + suffix, { force: true });
copyFileSync(source, dbFile);
openDb(dbFile).close();
console.log("Restored", source);
