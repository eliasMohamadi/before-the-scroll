import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Db } from "./db.ts";

const KEEP = 14;
export const backupDir = (dbFile: string) => join(dirname(dbFile), "backups");

/** Safe while the app is running: SQLite copies a consistent snapshot. */
export async function backup(db: Db, dbFile: string, name = new Date().toISOString().slice(0, 10)): Promise<string> {
  const dir = backupDir(dbFile);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${name}.db`);
  await db.backup(file);
  // Only dated daily files are pruned; "before-restore" copies stay until you remove them.
  const daily = readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d\.db$/.test(f)).sort();
  for (const old of daily.slice(0, -KEEP)) rmSync(join(dir, old));
  return file;
}
