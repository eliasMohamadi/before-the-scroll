import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type Db = Database.Database;

// Append only. Never edit a migration that has run; add a new one to the end.
const migrations = [
  `
  CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','parked')),
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE TABLE plans (
    id TEXT PRIMARY KEY,
    day TEXT NOT NULL UNIQUE,                 -- one plan per day
    project_id TEXT NOT NULL REFERENCES projects(id),
    step TEXT NOT NULL CHECK (length(step) > 0),
    minutes INTEGER NOT NULL CHECK (minutes BETWEEN 5 AND 25),
    tiny_step TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  ) STRICT;
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    plan_id TEXT NOT NULL REFERENCES plans(id),
    kind TEXT NOT NULL CHECK (kind IN ('full','tiny')),
    started_at TEXT NOT NULL,
    closed_at TEXT                            -- when it was checked in, not proof of time worked
  ) STRICT;
  CREATE UNIQUE INDEX one_open_session ON sessions(plan_id) WHERE closed_at IS NULL;
  CREATE INDEX sessions_by_plan ON sessions(plan_id);
  CREATE TABLE check_ins (                    -- history: rows are added, never changed
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,                  -- made by the browser, so a retry can't duplicate it
    plan_id TEXT NOT NULL REFERENCES plans(id),
    result TEXT NOT NULL CHECK (result IN ('done','partial','not_started')),
    before_scroll INTEGER CHECK (before_scroll IN (0,1)),
    note TEXT NOT NULL,
    next_step TEXT NOT NULL,
    recorded_at TEXT NOT NULL,
    CHECK ((result = 'not_started') = (before_scroll IS NULL))
  ) STRICT;
  CREATE INDEX check_ins_by_plan ON check_ins(plan_id);
  `,
];

export function openDb(file: string): Db {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = FULL"); // a confirmed save survives a power cut
  db.pragma("foreign_keys = ON");
  const at = db.pragma("user_version", { simple: true }) as number;
  if (at > migrations.length) throw new Error("This database was made by a newer version of Personal OS.");
  migrations.slice(at).forEach((sql, i) =>
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${at + i + 1}`);
    })(),
  );
  return db;
}
