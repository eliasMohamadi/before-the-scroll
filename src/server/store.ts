import { isDeepStrictEqual } from "node:util";
import type { z } from "zod";
import { addDays, dayKey } from "../shared/day.ts";
import type {
  CheckIn, Day, NewCheckIn, NewProject, Plan, Project, ProjectChange, SavePlan, Session, StartSession, State,
} from "../shared/types.ts";
import type { Db } from "./db.ts";

/** A rule was broken. The message is written for the person using the app. */
export class RuleError extends Error {
  constructor(readonly status: 404 | 409 | 422, message: string) { super(message); }
}

const PLAN = `id, day, project_id AS projectId, step, minutes, tiny_step AS tinyStep, version`;
const SESSION = `id, plan_id AS planId, kind, started_at AS startedAt, closed_at AS closedAt`;
const CHECK_IN = `id, plan_id AS planId, result, before_scroll AS beforeScroll, note, next_step AS nextStep, recorded_at AS recordedAt`;

type CheckInRow = Omit<CheckIn, "beforeScroll"> & { beforeScroll: number | null };
const toCheckIn = (r: CheckInRow): CheckIn => ({ ...r, beforeScroll: r.beforeScroll === null ? null : r.beforeScroll === 1 });

export function createStore(db: Db, timeZone: string, now: () => Date) {
  const planById = (id: string) => {
    const plan = db.prepare(`SELECT ${PLAN} FROM plans WHERE id = ?`).get(id) as Plan | undefined;
    if (!plan) throw new RuleError(404, "That plan no longer exists.");
    return plan;
  };

  function days(limit: number): Day[] {
    const plans = db.prepare(`SELECT ${PLAN} FROM plans ORDER BY day DESC LIMIT ?`).all(limit) as Plan[];
    const sessions = db.prepare(`SELECT ${SESSION} FROM sessions WHERE plan_id = ? ORDER BY started_at`);
    const checkIns = db.prepare(`SELECT ${CHECK_IN} FROM check_ins WHERE plan_id = ? ORDER BY seq`);
    return plans.map((plan) => ({
      plan,
      sessions: sessions.all(plan.id) as Session[],
      checkIns: (checkIns.all(plan.id) as CheckInRow[]).map(toCheckIn),
    }));
  }

  function state(limit = 90): State {
    const projects = db.prepare(`SELECT id, name, status FROM projects ORDER BY created_at`).all() as Project[];
    return { timeZone, syncedAt: now().toISOString(), projects, days: days(limit) };
  }

  function addProject(p: z.infer<typeof NewProject>) {
    const old = db.prepare(`SELECT name FROM projects WHERE id = ?`).get(p.id) as { name: string } | undefined;
    if (old?.name === p.name) return; // a retry
    if (old) throw new RuleError(409, "That project was already saved with a different name.");
    db.prepare(`INSERT INTO projects (id, name, created_at) VALUES (?, ?, ?)`).run(p.id, p.name, now().toISOString());
  }

  function changeProject(id: string, change: z.infer<typeof ProjectChange>) {
    const { changes } = db.prepare(`UPDATE projects SET status = ? WHERE id = ?`).run(change.status, id);
    if (!changes) throw new RuleError(404, "That project no longer exists.");
  }

  function savePlan(day: string, p: z.infer<typeof SavePlan>) {
    const today = dayKey(now(), timeZone);
    if (day !== today && day !== addDays(today, 1)) throw new RuleError(422, "You can only plan today or tomorrow.");
    if (!db.prepare(`SELECT 1 FROM projects WHERE id = ?`).get(p.projectId)) throw new RuleError(422, "Choose a project first.");

    const old = db.prepare(`SELECT ${PLAN} FROM plans WHERE day = ?`).get(day) as Plan | undefined;
    if (!old) {
      db.prepare(`INSERT INTO plans (id, day, project_id, step, minutes, tiny_step, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(p.id, day, p.projectId, p.step, p.minutes, p.tinyStep, now().toISOString());
      return;
    }
    const same = old.projectId === p.projectId && old.step === p.step && old.minutes === p.minutes && old.tinyStep === p.tinyStep;
    if (same) return; // a retry, or nothing to change
    if (old.version !== p.baseVersion) throw new RuleError(409, `Another device already set this day to “${old.step}”. Save again to replace it.`);
    const used = db.prepare(`SELECT 1 FROM sessions WHERE plan_id = ? UNION SELECT 1 FROM check_ins WHERE plan_id = ?`).get(old.id, old.id);
    if (used) throw new RuleError(422, "You already started this plan, so it stays as it was. Record what happened instead.");
    db.prepare(`UPDATE plans SET project_id = ?, step = ?, minutes = ?, tiny_step = ?, version = version + 1, updated_at = ? WHERE id = ?`)
      .run(p.projectId, p.step, p.minutes, p.tinyStep, now().toISOString(), old.id);
  }

  function startSession(s: z.infer<typeof StartSession>) {
    if (planById(s.planId).day !== dayKey(now(), timeZone)) throw new RuleError(422, "Only today's plan can be started.");
    // Already open covers both a retry and the same button pressed on two devices.
    if (db.prepare(`SELECT 1 FROM sessions WHERE id = ? OR (plan_id = ? AND closed_at IS NULL)`).get(s.id, s.planId)) return;
    db.prepare(`INSERT INTO sessions (id, plan_id, kind, started_at) VALUES (?, ?, ?, ?)`).run(s.id, s.planId, s.kind, now().toISOString());
  }

  function addCheckIn(c: z.infer<typeof NewCheckIn>) {
    const row = db.prepare(`SELECT ${CHECK_IN} FROM check_ins WHERE id = ?`).get(c.id) as CheckInRow | undefined;
    if (row) {
      const { recordedAt: _, ...saved } = toCheckIn(row);
      if (isDeepStrictEqual({ ...saved }, { ...c })) return; // a retry after a lost response
      throw new RuleError(409, "This check-in was already saved with different text.");
    }
    if (planById(c.planId).day > dayKey(now(), timeZone)) throw new RuleError(422, "That day hasn't started yet.");
    const at = now().toISOString();
    db.prepare(`INSERT INTO check_ins (id, plan_id, result, before_scroll, note, next_step, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(c.id, c.planId, c.result, c.beforeScroll === null ? null : Number(c.beforeScroll), c.note, c.nextStep, at);
    db.prepare(`UPDATE sessions SET closed_at = ? WHERE plan_id = ? AND closed_at IS NULL`).run(at, c.planId);
  }

  // IMMEDIATE takes the write lock before reading, so each rule check and its write are one unit.
  const atomic = <A extends unknown[]>(fn: (...args: A) => void) => {
    const run = db.transaction(fn);
    return (...args: A) => run.immediate(...args);
  };
  return {
    state,
    addProject: atomic(addProject),
    changeProject: atomic(changeProject),
    savePlan: atomic(savePlan),
    startSession: atomic(startSession),
    addCheckIn: atomic(addCheckIn),
  };
}
