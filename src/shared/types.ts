import { z } from "zod";

// One definition of every request. The server validates with it; the browser gets its types from it.
const id = z.uuid();
const line = (max: number) => z.string().trim().max(max);

export const NewProject = z.strictObject({ id, name: line(80).min(1) });
export const ProjectChange = z.strictObject({ status: z.enum(["active", "parked"]) });
export const SavePlan = z.strictObject({
  id,
  projectId: id,
  step: line(200).min(1),
  minutes: z.number().int().min(5).max(25),
  tinyStep: line(200),
  /** Version the editor was looking at; 0 means "no plan existed". */
  baseVersion: z.number().int().min(0),
});
export const StartSession = z.strictObject({ id, planId: id, kind: z.enum(["full", "tiny"]) });
export const NewCheckIn = z.strictObject({
  id,
  planId: id,
  result: z.enum(["done", "partial", "not_started"]),
  /** Did the work come before scrolling? null when it does not apply. */
  beforeScroll: z.boolean().nullable(),
  note: line(2000),
  nextStep: line(200),
}).refine((c) => (c.result === "not_started") === (c.beforeScroll === null), {
  message: "Answer whether this came before scrolling, unless you didn't start.",
});

export type Project = { id: string; name: string; status: "active" | "parked" };
export type Plan = Omit<z.infer<typeof SavePlan>, "baseVersion"> & { day: string; version: number };
export type Session = z.infer<typeof StartSession> & { startedAt: string; closedAt: string | null };
export type CheckIn = z.infer<typeof NewCheckIn> & { recordedAt: string };
export type Day = { plan: Plan; sessions: Session[]; checkIns: CheckIn[] };
export type State = { timeZone: string; syncedAt: string; projects: Project[]; days: Day[] };
