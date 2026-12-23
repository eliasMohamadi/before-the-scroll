import { useEffect, useRef, useState } from "react";
import { addDays, dayKey, dayStatus, isEvening } from "../shared/day.ts";
import type { Plan, Session } from "../shared/types.ts";
import { Refused } from "./api.ts";
import { CheckInForm, hasUnsavedCheckIn, PlanForm } from "./forms.tsx";
import type { Ready } from "./useApp.ts";

type View = "home" | "check-in" | "edit" | "tomorrow" | "yesterday";

function Timer({ session, minutes }: { session: Session; minutes: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  // Counted from the saved start time, so locking the phone doesn't stop it.
  const left = Math.ceil(minutes * 60 - (now - Date.parse(session.startedAt)) / 1000);
  if (left <= 0) return <p className="timer over">Time's up</p>;
  return <p className="timer" role="timer">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</p>;
}

export function Tomorrow({ app, onDone }: { app: Ready; onDone?: () => void }) {
  const [editing, setEditing] = useState(false);
  const day = addDays(dayKey(app.now, app.state.timeZone), 1);
  const plan = app.state.days.find((d) => d.plan.day === day)?.plan;
  if (editing || (!plan && onDone)) {
    return <PlanForm key={day} app={app} day={day} plan={plan} onClose={onDone ?? (() => setEditing(false))} />;
  }
  if (!plan) return <div className="set"><p className="empty">Nothing set yet.</p><button onClick={() => setEditing(true)}>Set tomorrow's step</button></div>;
  return (
    <div className="set">
      <p className="project">{projectName(app, plan)}</p>
      <p className="set-step">{plan.step}</p>
      <div className="actions">
        <button className="quiet" onClick={() => setEditing(true)}>Change tomorrow</button>
        {onDone && <button className="quiet" onClick={onDone}>Back</button>}
      </div>
    </div>
  );
}

export const projectName = (app: Ready, plan: Plan) => app.state.projects.find((p) => p.id === plan.projectId)?.name ?? "";

export function Today({ app, showTomorrow }: { app: Ready; showTomorrow: boolean }) {
  const key = dayKey(app.now, app.state.timeZone);
  const today = app.state.days.find((d) => d.plan.day === key);
  const yesterday = app.state.days.find((d) => d.plan.day === addDays(key, -1));
  const [view, setView] = useState<View>(() => (today && hasUnsavedCheckIn(today.plan.id) ? "check-in" : "home"));
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  useEffect(() => { // move keyboard and screen reader focus along with the screen
    if (firstRender.current) firstRender.current = false;
    else heading.current?.focus();
  }, [view]);
  const go = (next: View) => { setProblem(""); setView(next); };
  const H = ({ children }: { children: string }) => <h1 ref={heading} tabIndex={-1}>{children}</h1>;
  const home = () => go("home");

  async function start(kind: Session["kind"]) {
    if (!today) return;
    setStarting(true); setProblem("");
    try {
      await app.send("POST", "/api/sessions", { id: crypto.randomUUID(), planId: today.plan.id, kind });
    } catch (e) {
      setProblem(e instanceof Refused ? e.message : "The timer couldn't start because your PC isn't reachable. Do the step anyway and record it later.");
    }
    setStarting(false);
  }

  if (view === "check-in" && today) return <><H>What happened?</H><CheckInForm app={app} plan={today.plan} onClose={home} /></>;
  if (view === "yesterday" && yesterday) return <><H>What happened yesterday?</H><CheckInForm app={app} plan={yesterday.plan} onClose={home} /></>;
  if (view === "edit" && today) return <><H>Change today's step</H><PlanForm app={app} day={key} plan={today.plan} onClose={home} /></>;
  if (view === "tomorrow") return <><H>Set up tomorrow</H><Tomorrow app={app} onDone={home} /></>;

  const status = dayStatus(today);
  const evening = isEvening(app.now, app.state.timeZone);
  const session = today?.sessions.find((s) => !s.closedAt);
  const tomorrowButton = showTomorrow && <button className="quiet" onClick={() => go("tomorrow")}>Tomorrow's step</button>;
  const yesterdayNote = yesterday && dayStatus(yesterday) === "no_record" && (
    <button className="quiet" onClick={() => go("yesterday")}>Yesterday has no record. Add one</button>
  );

  if (!today) {
    return (
      <>
        <H>{evening ? "One small step still counts" : "Choose today's one step"}</H>
        {evening && <p className="lead">Nothing was planned today. Pick something small now, or go straight to tomorrow.</p>}
        {evening && <div className="actions">{tomorrowButton}</div>}
        <PlanForm key={key} app={app} day={key} />
        {yesterdayNote}
      </>
    );
  }

  const { plan } = today;
  const tiny = plan.tinyStep || `Five minutes of: ${plan.step}`;
  const step = <p className="project">{projectName(app, plan)}</p>;
  const error = problem && <p className="notice" role="alert">{problem}</p>;

  if (session) {
    return (
      <>
        {step}
        <H>{session.kind === "tiny" ? tiny : plan.step}</H>
        <Timer session={session} minutes={session.kind === "tiny" ? 5 : plan.minutes} />
        <p className="lead">Get up and put the phone down. The timer keeps running.</p>
        <div className="actions"><button className="primary" onClick={() => go("check-in")}>Record what happened</button></div>
      </>
    );
  }

  if (status === "done") {
    const last = today.checkIns.at(-1)!;
    return (
      <>
        {step}
        <H>Done today</H>
        <p className="set-step">{plan.step}</p>
        {last.note && <p className="evidence">{last.note}</p>}
        <div className="actions">
          {tomorrowButton}
          <button className="quiet" onClick={() => go("check-in")}>Correct this record</button>
        </div>
      </>
    );
  }

  const recorded = status !== "no_record";
  if (recorded || evening) {
    return (
      <>
        {step}
        <H>{status === "partial" ? "You made a start" : status === "not_started" ? "Recorded. Five minutes is still open" : "There's still time for five minutes"}</H>
        <p className="lead">{tiny}</p>
        {error}
        <div className="actions">
          <button className="primary" disabled={starting} onClick={() => start("tiny")}>Start five minutes</button>
          {!recorded && <button onClick={() => go("check-in")}>Record what happened</button>}
          {tomorrowButton}
          {recorded && <button className="quiet" onClick={() => go("check-in")}>Correct this record</button>}
        </div>
      </>
    );
  }

  return (
    <>
      {step}
      <H>{plan.step}</H>
      {error}
      <div className="actions">
        <button className="primary" disabled={starting} onClick={() => start("full")}>Start {plan.minutes} minutes</button>
        <button disabled={starting} onClick={() => start("tiny")}>Just five minutes</button>
      </div>
      <div className="minor">
        <button className="quiet" onClick={() => go("check-in")}>Record what happened</button>
        {today.sessions.length === 0 && <button className="quiet" onClick={() => go("edit")}>Change step</button>}
        {yesterdayNote}
      </div>
    </>
  );
}
