import { useId, useState, type FormEvent } from "react";
import type { CheckIn, Plan } from "../shared/types.ts";
import { Refused } from "./api.ts";
import { readJson, useDraft, type Ready } from "./useApp.ts";

const RESULTS = [["done", "Done"], ["partial", "Partly"], ["not_started", "Didn't start"]] as const;

type CheckInDraft = {
  id: string; attempted: boolean; result: CheckIn["result"] | null;
  beforeScroll: boolean | null; note: string; nextStep: string;
};
const checkInKey = (planId: string) => `pos.draft.checkin.${planId}`;
export const hasUnsavedCheckIn = (planId: string) => readJson<CheckInDraft>(checkInKey(planId))?.attempted === true;

function Choice<T extends string>({ legend, options, value, onChange }: {
  legend: string; options: readonly (readonly [T, string])[]; value: T | null; onChange: (v: T) => void;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className="choice">
        {options.map(([v, label]) => (
          <label key={v}>
            <input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function CheckInForm({ app, plan, onClose }: { app: Ready; plan: Plan; onClose: () => void }) {
  const { draft, update, clear } = useDraft<CheckInDraft>(checkInKey(plan.id), () => ({
    id: crypto.randomUUID(), attempted: false, result: null, beforeScroll: null, note: "", nextStep: "",
  }));
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState("");

  // Same text keeps the same id, so a retry can't duplicate it. Changed text is a new entry.
  const edit = (change: Partial<CheckInDraft>) =>
    update(draft.attempted ? { ...change, id: crypto.randomUUID(), attempted: false } : change);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft.result) return setRefusal("Choose what happened first.");
    if (draft.result !== "not_started" && draft.beforeScroll === null) return setRefusal("Answer whether this came before scrolling.");
    setSaving(true); setRefusal("");
    update({ attempted: true });
    try {
      await app.send("POST", "/api/check-ins", {
        id: draft.id, planId: plan.id, result: draft.result,
        beforeScroll: draft.result === "not_started" ? null : draft.beforeScroll,
        note: draft.note.trim(), nextStep: draft.nextStep.trim(),
      });
      clear();
      onClose();
    } catch (err) {
      if (err instanceof Refused) { setRefusal(err.message); update({ attempted: false }); }
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="form">
      <p className="context">{plan.step}</p>
      <Choice legend="Result" options={RESULTS} value={draft.result} onChange={(result) => edit({ result })} />
      {draft.result && draft.result !== "not_started" && (
        <Choice legend="Did this come before scrolling?" options={[["yes", "Yes"], ["no", "No"]]}
          value={draft.beforeScroll === null ? null : draft.beforeScroll ? "yes" : "no"}
          onChange={(v) => edit({ beforeScroll: v === "yes" })} />
      )}
      <label>{draft.result === "not_started" ? "What got in the way?" : "What did you make or learn?"}
        <textarea rows={3} maxLength={2000} value={draft.note} onChange={(e) => edit({ note: e.target.value })} />
      </label>
      <label>Smallest next step
        <input maxLength={200} value={draft.nextStep} onChange={(e) => edit({ nextStep: e.target.value })} />
      </label>
      {draft.attempted && !saving && (
        <p className="notice" role="alert"><strong>Not saved yet.</strong> Your words are kept on this device. Save again when your PC is reachable.</p>
      )}
      {refusal && <p className="notice" role="alert">{refusal}</p>}
      <div className="actions">
        <button className="primary" disabled={saving}>{saving ? "Saving…" : draft.attempted ? "Save again" : "Save"}</button>
        <button type="button" className="quiet" onClick={onClose}>Back</button>
      </div>
    </form>
  );
}

const NEW = "new";
const IDEAS = ["Automatic curtains", "Automatic whiteboard wiper", "Robot arm"];
type PlanDraft = {
  id: string; projectId: string; newId: string; newName: string;
  step: string; minutes: number; tinyStep: string; baseVersion: number;
};

export function PlanForm({ app, day, plan, onClose }: { app: Ready; day: string; plan?: Plan; onClose?: () => void }) {
  const active = app.state.projects.filter((p) => p.status === "active" || p.id === plan?.projectId);
  const last = app.state.days.find((d) => d.plan.day < day && d.checkIns.length > 0);
  const suggestion = last?.checkIns.at(-1)?.nextStep;

  const { draft, update, clear } = useDraft<PlanDraft>(`pos.draft.plan.${day}`, () => ({
    id: crypto.randomUUID(), newId: crypto.randomUUID(), newName: "",
    projectId: plan?.projectId ?? last?.plan.projectId ?? active[0]?.id ?? NEW,
    step: plan?.step ?? "", minutes: plan?.minutes ?? 25, tinyStep: plan?.tinyStep ?? "", baseVersion: plan?.version ?? 0,
  }));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const projectId = active.some((p) => p.id === draft.projectId) ? draft.projectId : NEW;

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true); setProblem("");
    try {
      if (projectId === NEW) await app.send("POST", "/api/projects", { id: draft.newId, name: draft.newName.trim() });
      await app.send("PUT", `/api/plans/${day}`, {
        id: draft.id, projectId: projectId === NEW ? draft.newId : projectId,
        step: draft.step.trim(), minutes: draft.minutes, tinyStep: draft.tinyStep.trim(), baseVersion: draft.baseVersion,
      });
      clear();
      onClose?.();
    } catch (err) {
      if (err instanceof Refused) {
        setProblem(err.message);
        if (err.status === 409) {
          const fresh = await app.send("GET", "/api/state").catch(() => null);
          const version = fresh?.days.find((d) => d.plan.day === day)?.plan.version;
          if (version) update({ baseVersion: version });
        }
      } else setProblem("Not saved yet. Your words are kept on this device. Save again when your PC is reachable.");
    }
    setSaving(false);
  }

  return (
    <form onSubmit={save} className="form">
      {active.length > 0 && (
        <label>Project
          <select value={projectId} onChange={(e) => update({ projectId: e.target.value })}>
            {active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value={NEW}>New project…</option>
          </select>
        </label>
      )}
      {projectId === NEW && (
        <div>
          <label>{active.length ? "New project name" : "What do you want to build?"}
            <input required maxLength={80} value={draft.newName}
              onChange={(e) => update({ newName: e.target.value, newId: crypto.randomUUID() })} />
          </label>
          {active.length === 0 && (
            <div className="ideas">
              {IDEAS.map((name) => <button type="button" key={name} onClick={() => update({ newName: name, newId: crypto.randomUUID() })}>{name}</button>)}
            </div>
          )}
        </div>
      )}
      <div>
        <label>First step you can finish in one sitting
          <input required maxLength={200} value={draft.step} placeholder="Solder five practice joints" onChange={(e) => update({ step: e.target.value })} />
        </label>
        {suggestion && draft.step !== suggestion && (
          <div className="ideas"><button type="button" onClick={() => update({ step: suggestion })}>Use your last next step: {suggestion}</button></div>
        )}
      </div>
      <Choice legend="Time" options={[["10", "10 min"], ["15", "15 min"], ["25", "25 min"]]} value={String(draft.minutes)} onChange={(v) => update({ minutes: Number(v) })} />
      <label><span>Five-minute version for a bad day <span className="optional">(optional)</span></span>
        <input maxLength={200} value={draft.tinyStep} placeholder="Heat the iron and tin the tip" onChange={(e) => update({ tinyStep: e.target.value })} />
      </label>
      {problem && <p className="notice" role="alert">{problem}</p>}
      <div className="actions">
        <button className="primary" disabled={saving}>{saving ? "Saving…" : "Set this step"}</button>
        {onClose && <button type="button" className="quiet" onClick={onClose}>Back</button>}
      </div>
    </form>
  );
}
