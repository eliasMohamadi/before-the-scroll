import { backup } from "../src/server/backup.ts";
import { dbFile } from "../src/server/config.ts";
import { openDb } from "../src/server/db.ts";

const db = openDb(dbFile);
console.log("Backed up to", await backup(db, dbFile));
db.close();
